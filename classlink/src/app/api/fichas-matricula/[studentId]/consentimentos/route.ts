import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { alunoDaEscola, exigirEquipe, exigirGestaoFicha, termoImagemContratoDoAluno } from "@/lib/ficha-matricula-acesso";
import { registrarConsentimentoSchema, resolverVersaoConsentimento } from "@/lib/ficha-matricula";
import { exigirArea } from "@/lib/visibilidade-server";
import { ENTIDADE_CONSENTIMENTO } from "@/lib/protecao-exclusao";

/**
 * Registra um consentimento (finalidade, versão do texto e quem consentiu). Se já houver
 * um ativo da mesma finalidade, ele é encerrado (revogadoEm) — vale o mais recente, e o
 * histórico fica guardado.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/fichas-matricula/[studentId]/consentimentos">) {
  try {
    const session = await exigirEquipe();
    exigirGestaoFicha(session);
    await exigirArea(session, "FICHAS");
    const { studentId } = await ctx.params;
    const entrada = registrarConsentimentoSchema.parse(await request.json());

    const aluno = await alunoDaEscola(studentId, session.schoolId);
    if (!aluno) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    // Versão vazia só passa para uso de imagem com o Anexo I já anexado ao contrato
    // assinado do ano; sem contrato qualificado (ou outra finalidade), a exigência fica.
    const termo =
      !entrada.versaoTexto && entrada.finalidade === "USO_DE_IMAGEM" && entrada.anoLetivo
        ? await termoImagemContratoDoAluno(session.schoolId, studentId, entrada.anoLetivo)
        : null;
    const versaoTexto = resolverVersaoConsentimento(entrada.finalidade, entrada.versaoTexto, termo);
    if (!versaoTexto) return NextResponse.json({ error: "Informe a versão do texto" }, { status: 400 });

    let consentidoPorNome = entrada.consentidoPorNome ?? "";
    if (entrada.consentidoPorId) {
      // Só um responsável vinculado a este aluno pode constar como quem consentiu.
      const vinculo = aluno.guardians.find((g) => g.guardian.id === entrada.consentidoPorId);
      if (!vinculo) return NextResponse.json({ error: "Responsável não vinculado a este aluno" }, { status: 400 });
      consentidoPorNome = vinculo.guardian.name;
    }

    const agora = new Date();
    const consentimento = await prisma.$transaction(async (tx) => {
      await tx.consentimentoLgpd.updateMany({
        where: { studentId, finalidade: entrada.finalidade, revogadoEm: null },
        data: { revogadoEm: agora },
      });
      // Quem da escola registrou (o consentimento guarda só quem consentiu): prova de LGPD.
      await tx.alteracaoCadastro.create({
        data: {
          schoolId: session.schoolId,
          entidade: ENTIDADE_CONSENTIMENTO,
          entidadeId: studentId,
          campo: entrada.finalidade,
          valorAnterior: null,
          valorNovo: `registrado (versão ${versaoTexto}; consentiu: ${consentidoPorNome || "não informado"})`,
          porUserId: session.sub,
          porNome: session.name ?? "",
        },
      });
      return tx.consentimentoLgpd.create({
        data: {
          schoolId: session.schoolId,
          studentId,
          finalidade: entrada.finalidade,
          versaoTexto,
          consentidoPorId: entrada.consentidoPorId ?? null,
          consentidoPorNome,
          consentidoEm: agora,
        },
      });
    });
    return NextResponse.json({ consentimento }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
