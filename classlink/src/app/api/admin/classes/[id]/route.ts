import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirDirecaoOuCoordenacao, requireDirecao, requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { MENSAGEM_TURMA_COM_ALUNOS } from "@/lib/protecao-exclusao";
import { updateClassSchema } from "@/lib/validators";


export async function PATCH(request: NextRequest, ctx: RouteContext<"/api/admin/classes/[id]">) {
  try {
    // Editar turma (nome/ano) muda progressão e histórico: direção ou coordenação, não secretaria.
    const session = await requireSession();
    await exigirDirecaoOuCoordenacao(session, "Somente a direção e a coordenação editam turmas. Peça à direção.");
    const { id } = await ctx.params;
    const body = updateClassSchema.parse(await request.json());

    const existing = await prisma.class.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });

    // Reaproveitar a linha da turma trocando o ano faria o conteúdo arquivado reaparecer.
    if (body.year !== undefined && body.year !== existing.year) {
      const [alunos, historico, posts, comunicados, enquetes, eventos, cardapios] = await Promise.all([
        prisma.student.count({ where: { classId: id } }),
        prisma.alunoTurmaAno.count({ where: { classId: id } }),
        prisma.post.count({ where: { classId: id } }),
        prisma.comunicado.count({ where: { classId: id } }),
        prisma.enquete.count({ where: { classId: id } }),
        prisma.event.count({ where: { classId: id } }),
        prisma.cardapio.count({ where: { classId: id } }),
      ]);
      if (alunos + historico + posts + comunicados + enquetes + eventos + cardapios > 0) {
        return NextResponse.json(
          { error: "Não dá para trocar o ano de uma turma com alunos ou conteúdo: o ano anterior ficaria visível de novo. Crie uma turma nova para o ano seguinte." },
          { status: 409 },
        );
      }
    }

    const updated = await prisma.class.update({ where: { id }, data: body });
    return NextResponse.json({ class: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

/**
 * Excluir turma (Francis, 18/12/2026): só a direção, e só turma vazia. No banco, apagar a turma
 * apaga em cascata os alunos dela (inclusive os excluídos, que seguem ligados à turma) e, com
 * eles, boletos, contratos, notas e frequência; e também o registro "turma do aluno no ano"
 * de quem já passou para outra turma. Por isso a turma com qualquer aluno, atual ou de anos
 * anteriores, é recusada: primeiro mova os alunos.
 */
export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/admin/classes/[id]">) {
  try {
    const session = await requireDirecao();
    const { id } = await ctx.params;

    const existing = await prisma.class.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!existing) return NextResponse.json({ error: "Turma não encontrada" }, { status: 404 });

    const [alunos, historico] = await Promise.all([
      prisma.student.count({ where: { classId: id } }),
      prisma.alunoTurmaAno.count({ where: { classId: id } }),
    ]);
    if (alunos > 0 || historico > 0) {
      return NextResponse.json(
        { error: MENSAGEM_TURMA_COM_ALUNOS, codigo: "TURMA_COM_ALUNOS", alunos, historico },
        { status: 409 },
      );
    }

    await prisma.class.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
