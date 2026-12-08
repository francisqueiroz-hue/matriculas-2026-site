import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { exigirArea } from "@/lib/visibilidade-server";
import { exigirAlunosDoFundamental } from "@/lib/relatorio-infantil";
import { exigirLecionaNaTurma } from "@/lib/turmas-acesso";
import { whereAlunoDaTurma } from "@/lib/turma-no-ano";

/**
 * Alunos que estudaram na turma, para a tela de Notas: os que estão nela hoje e os que já
 * passaram para a turma do ano seguinte (as notas daquele ano continuam desta turma).
 * `turmaAtual` vem preenchida só para quem já mudou, para a tela avisar.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/notas/turma/[classId]/alunos">) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    await exigirArea(session, "NOTAS");
    const { classId } = await ctx.params;

    const turma = await prisma.class.findFirst({ where: { id: classId, schoolId: session.schoolId }, select: { name: true, year: true } });
    if (!turma) throw new ErroDeUsuario("Turma não encontrada.", 404);
    exigirAlunosDoFundamental([{ class: turma }]);
    await exigirLecionaNaTurma(session, classId);

    const alunos = await prisma.student.findMany({
      where: { schoolId: session.schoolId, deletedAt: null, ...whereAlunoDaTurma(classId) },
      select: { id: true, name: true, classId: true, class: { select: { name: true, year: true } } },
      orderBy: { name: "asc" },
    });
    return NextResponse.json({
      students: alunos.map((a) => ({
        id: a.id,
        name: a.name,
        turmaAtual: a.classId === classId ? null : `${a.class.name}${a.class.name.includes(String(a.class.year)) ? "" : ` (${a.class.year})`}`,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
