import { NextResponse } from "next/server";
import type { BoletoStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { alunosDaFamilia } from "@/lib/escopo-acesso";
import { exigirArea } from "@/lib/visibilidade-server";
import { responsavelVeItem, semDadosDaRegra } from "@/lib/responsavel-financeiro";
import { completarDadosDoInter } from "@/lib/inter-completar";
import { escolaEhDemonstracao } from "@/lib/escola-demonstracao";

/** Boleto ainda não pago nem cancelado (ERRO = falha de emissão no Inter, segue em aberto). */
const STATUS_BOLETO_ABERTO: BoletoStatus[] = ["PENDENTE", "VENCIDO", "ERRO"];

/**
 * "Meus boletos" — boletos dos alunos vinculados ao responsável logado, fechando o ano
 * anterior ao da turma atual de cada filho (Francis, 07/12/2026): boleto de ano anterior
 * pago/cancelado some; o que ainda está em aberto continua visível e pagável, para a dívida
 * não ficar impagável pelo app. Ano futuro (rematrícula) não fecha. Filtro por aluno: irmãos
 * em anos diferentes não vazam um para o outro. A competência é `mesReferencia` ("AAAA-MM"),
 * não o vencimento.
 */
export async function GET() {
  try {
    const session = await requireRole("GUARDIAN");
    await exigirArea(session, "FINANCEIRO");

    const filhos = await alunosDaFamilia(session.sub);

    const boletos = await prisma.boleto.findMany({
      where: {
        // Cancelado pela escola (ex.: lançado em duplicidade) não aparece para a família.
        status: { not: "CANCELADO" },
        ...(filhos.length === 0
          ? { studentId: { in: [] } }
          : {
              OR: filhos.map((f) => ({
                studentId: f.studentId,
                OR: [
                  { mesReferencia: { gte: `${f.anoTurma}-01` } },
                  // Ano anterior ainda em aberto (não pago nem cancelado): continua pagável.
                  { mesReferencia: { lt: `${f.anoTurma}-01` }, status: { in: STATUS_BOLETO_ABERTO } },
                ],
              })),
            }),
      },
      include: { student: { select: { id: true, name: true } } },
      orderBy: [{ mesReferencia: "desc" }],
    });

    // Boleto da regra do responsável financeiro: só o destinatário vê. Anteriores: todos, como era.
    const visiveis = boletos.filter((b) => responsavelVeItem(b, true, session.sub));

    // Emitido há pouco no Inter e ainda sem Pix/linha digitável: busca no banco agora.
    const mudancas = (await escolaEhDemonstracao(session.schoolId)) ? new Map() : await completarDadosDoInter(visiveis);

    return NextResponse.json({
      boletos: visiveis.map((b) => semDadosDaRegra({ ...b, ...(mudancas.get(b.id) ?? {}) })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
