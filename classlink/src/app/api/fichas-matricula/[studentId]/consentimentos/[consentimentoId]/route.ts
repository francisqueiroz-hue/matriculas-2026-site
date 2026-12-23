import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { exigirEquipe, exigirGestaoFicha } from "@/lib/ficha-matricula-acesso";
import { exigirArea } from "@/lib/visibilidade-server";
import { ENTIDADE_CONSENTIMENTO } from "@/lib/protecao-exclusao";

/** Revoga um consentimento: preenche revogadoEm e mantém o registro (nunca apaga). */
export async function DELETE(
  _request: Request,
  ctx: RouteContext<"/api/fichas-matricula/[studentId]/consentimentos/[consentimentoId]">,
) {
  try {
    const session = await exigirEquipe();
    exigirGestaoFicha(session);
    await exigirArea(session, "FICHAS");
    const { studentId, consentimentoId } = await ctx.params;
    const consentimento = await prisma.consentimentoLgpd.findFirst({
      where: { id: consentimentoId, studentId, schoolId: session.schoolId, revogadoEm: null },
      select: { finalidade: true, versaoTexto: true },
    });
    if (!consentimento) return NextResponse.json({ error: "Consentimento não encontrado ou já revogado" }, { status: 404 });
    const revogou = await prisma.$transaction(async (tx) => {
      const r = await tx.consentimentoLgpd.updateMany({
        where: { id: consentimentoId, studentId, schoolId: session.schoolId, revogadoEm: null },
        data: { revogadoEm: new Date() },
      });
      if (r.count === 0) return false;
      // Quem da escola revogou fica no histórico (prova de LGPD).
      await tx.alteracaoCadastro.create({
        data: {
          schoolId: session.schoolId,
          entidade: ENTIDADE_CONSENTIMENTO,
          entidadeId: studentId,
          campo: consentimento.finalidade,
          valorAnterior: `ativo (versão ${consentimento.versaoTexto})`,
          valorNovo: "revogado pela escola",
          porUserId: session.sub,
          porNome: session.name ?? "",
        },
      });
      return true;
    });
    if (!revogou) return NextResponse.json({ error: "Consentimento não encontrado ou já revogado" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
