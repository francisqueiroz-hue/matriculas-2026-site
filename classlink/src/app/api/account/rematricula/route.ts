import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ANO_LETIVO_MATRICULAS } from "@/lib/solicitacoes-matricula";
import {
  CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
  mensagemPendenciaRenovacao,
  pendenciasRenovacao,
} from "@/lib/renovacao-pendencia-server";

/**
 * Responsável logado confirma a rematrícula pelo aviso do painel. Registra uma
 * solicitação com os filhos vinculados (idempotente: uma por responsável e ano letivo).
 * Trava de renovação: filho com contrato do ano anterior não quitado bloqueia a
 * confirmação (a solicitação é uma só por responsável, então bloqueia o envio inteiro).
 */
export async function POST() {
  try {
    const session = await requireRole("GUARDIAN");

    const responsavel = await prisma.user.findUnique({
      where: { id: session.sub },
      select: {
        name: true,
        phone: true,
        schoolId: true,
        studentLinks: {
          where: { student: { deletedAt: null } },
          select: { student: { select: { id: true, name: true, class: { select: { name: true, year: true } } } } },
          orderBy: { student: { name: "asc" } },
        },
      },
    });
    if (!responsavel) return NextResponse.json({ error: "Responsável não encontrado" }, { status: 404 });

    const alunos = responsavel.studentLinks.map((l) => l.student);
    // Só renova quem ainda está em turma de ano anterior ao da campanha; quem já está
    // na turma do ano não entra na trava por este envio.
    const aRenovar = alunos.filter((a) => a.class.year < ANO_LETIVO_MATRICULAS);
    const pendencias = await pendenciasRenovacao(
      prisma,
      responsavel.schoolId,
      aRenovar.map((a) => ({ studentId: a.id, anoDestino: ANO_LETIVO_MATRICULAS })),
    );
    const bloqueados = aRenovar.filter((a) => pendencias.has(a.id));
    if (bloqueados.length > 0) {
      return NextResponse.json(
        {
          error: mensagemPendenciaRenovacao(bloqueados.map((a) => a.name).join(", "), ANO_LETIVO_MATRICULAS),
          codigo: CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
        },
        { status: 409 },
      );
    }

    const existente = await prisma.solicitacaoMatricula.findFirst({
      where: { responsavelId: session.sub, tipo: "REMATRICULA", anoLetivo: ANO_LETIVO_MATRICULAS },
      select: { id: true },
    });
    if (existente) return NextResponse.json({ ok: true, id: existente.id, jaRegistrada: true });

    const solicitacao = await prisma.solicitacaoMatricula.create({
      data: {
        schoolId: responsavel.schoolId,
        tipo: "REMATRICULA",
        origem: "CLASSLINK",
        anoLetivo: ANO_LETIVO_MATRICULAS,
        responsavelId: session.sub,
        responsavelNome: responsavel.name,
        telefone: (responsavel.phone ?? "").replace(/\D/g, ""),
        alunoNome: alunos.map((a) => a.name).join(", ") || "(sem aluno vinculado)",
        serie: alunos.length > 0 ? `Turma atual: ${alunos.map((a) => a.class?.name ?? "—").join(", ")}` : null,
        consentimentoEm: new Date(),
      },
      select: { id: true },
    });

    return NextResponse.json({ ok: true, id: solicitacao.id, jaRegistrada: false }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
