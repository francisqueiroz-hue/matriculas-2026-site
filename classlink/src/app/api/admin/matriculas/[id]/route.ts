import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireDirecao, requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { atualizarSolicitacaoSchema } from "@/lib/solicitacoes-matricula";
import {
  CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
  mensagemPendenciaRenovacao,
  pendenciasRenovacao,
} from "@/lib/renovacao-pendencia-server";

/** Atualiza o status do atendimento e/ou as anotações internas de uma solicitação. */
export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/matriculas/[id]">) {
  try {
    const session = await requireRole("ADMIN");
    const { id } = await ctx.params;
    const body = atualizarSolicitacaoSchema.parse(await request.json());

    const existente = await prisma.solicitacaoMatricula.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existente) return NextResponse.json({ error: "Solicitação não encontrada" }, { status: 404 });

    // Trava de renovação: rematrícula de responsável conhecido não vira "Matriculado"
    // com contrato do ano anterior não quitado. Solicitação pública (sem responsável
    // vinculado) não identifica o aluno: a trava vale nos demais pontos (contrato,
    // troca de turma), não por nome/telefone aqui.
    if (body.status === "MATRICULADO" && existente.tipo === "REMATRICULA" && existente.responsavelId) {
      const vinculos = await prisma.guardianStudent.findMany({
        where: { guardianId: existente.responsavelId, student: { schoolId: session.schoolId, deletedAt: null } },
        select: { student: { select: { id: true, name: true, class: { select: { year: true } } } } },
      });
      const aRenovar = vinculos.map((v) => v.student).filter((a) => a.class.year < existente.anoLetivo);
      const pendencias = await pendenciasRenovacao(
        prisma,
        session.schoolId,
        aRenovar.map((a) => ({ studentId: a.id, anoDestino: existente.anoLetivo })),
      );
      const bloqueados = aRenovar.filter((a) => pendencias.has(a.id));
      if (bloqueados.length > 0) {
        return NextResponse.json(
          {
            error: mensagemPendenciaRenovacao(bloqueados.map((a) => a.name).join(", "), existente.anoLetivo),
            codigo: CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO,
          },
          { status: 409 },
        );
      }
    }

    // 1º retorno: só quando sai de "Nova". Solicitações já atendidas antes desta medição ficam
    // sem o momento (fora da mediana), em vez de receber uma data inventada.
    const primeiroContato =
      existente.status === "NOVA" && body.status && body.status !== "NOVA" && !existente.primeiroContatoEm
        ? { primeiroContatoEm: new Date() }
        : {};
    const solicitacao = await prisma.solicitacaoMatricula.update({ where: { id }, data: { ...body, ...primeiroContato } });
    return NextResponse.json({ solicitacao });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Exclui definitivamente a solicitação (ex.: pedido de exclusão de dados pela família — LGPD). */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/admin/matriculas/[id]">) {
  try {
    // Exclusão física da solicitação: só a direção.
    const session = await requireDirecao();
    const { id } = await ctx.params;

    const existente = await prisma.solicitacaoMatricula.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existente) return NextResponse.json({ error: "Solicitação não encontrada" }, { status: 404 });

    await prisma.solicitacaoMatricula.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
