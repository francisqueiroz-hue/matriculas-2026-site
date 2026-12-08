import { NextRequest, NextResponse } from "next/server";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { listarAlunosDaTurma } from "@/lib/alunos-da-turma-server";

/** Alunos matriculados na turma, para a aba Turmas (clique na turma). Só equipe. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/admin/classes/[id]/alunos">) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    const { id } = await ctx.params;
    const resultado = await listarAlunosDaTurma(session, id);
    return NextResponse.json(resultado);
  } catch (error) {
    return handleApiError(error);
  }
}
