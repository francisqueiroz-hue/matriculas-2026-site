import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireLancarNotas } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { MENSAGEM_DISCIPLINA_COM_NOTAS } from "@/lib/protecao-exclusao";


/**
 * Remove uma disciplina sem notas (Francis, 18/12/2026). No banco, apagar a disciplina apaga em
 * cascata as notas e as provas finais dela, de todos os alunos e anos: com qualquer nota ou prova
 * final lançada, a exclusão é recusada (409), para a direção e para a coordenação.
 */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/admin/disciplinas/[id]">) {
  try {
    // Excluir disciplina sem notas: direção ou coordenação (Francis, 18/12/2026).
    // Secretaria e professor não excluem; com notas/provas, 409 para todos abaixo.
    const session = await requireLancarNotas();
    const { id } = await ctx.params;

    const existing = await prisma.disciplina.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Disciplina não encontrada" }, { status: 404 });

    const [notas, provasFinais] = await Promise.all([
      prisma.nota.count({ where: { disciplinaId: id } }),
      prisma.resultadoProvaFinal.count({ where: { disciplinaId: id } }),
    ]);
    if (notas > 0 || provasFinais > 0) {
      return NextResponse.json(
        { error: MENSAGEM_DISCIPLINA_COM_NOTAS, codigo: "DISCIPLINA_COM_NOTAS", notas, provasFinais },
        { status: 409 },
      );
    }

    await prisma.disciplina.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
