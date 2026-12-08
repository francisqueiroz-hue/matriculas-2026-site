import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { createClassSchema } from "@/lib/validators";
import { ehCoordenacaoNoBanco } from "@/lib/turmas-acesso";
import { turmasDoAlunoNaLista, whereAlunosDasTurmas } from "@/lib/turma-no-ano";

export async function GET() {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    // Professores e auxiliares listam só as turmas em que lecionam; direção, secretaria e
    // coordenação, todas.
    const soAsDele = session.role === "STAFF" && !(await ehCoordenacaoNoBanco(session.sub));
    const turmas = await prisma.class.findMany({
      where: { schoolId: session.schoolId, ...(soAsDele ? { teachers: { some: { teacherId: session.sub } } } : {}) },
      orderBy: [{ year: "desc" }, { name: "asc" }],
    });
    // Contador da lista de turmas na mesma regra do painel de alunos: a turma do ano
    // conta também quem já passou para a turma do ano seguinte (registro AlunoTurmaAno),
    // sem aluno excluído — contador e lista batem (Francis, 08/12/2026).
    const alunos = turmas.length
      ? await prisma.student.findMany({
          where: {
            schoolId: session.schoolId,
            deletedAt: null,
            ...whereAlunosDasTurmas(turmas.map((t) => t.id)),
          },
          select: { classId: true, turmasPorAno: { select: { classId: true, anoLetivo: true } } },
        })
      : [];
    const contagem = new Map<string, number>();
    for (const aluno of alunos) {
      for (const id of turmasDoAlunoNaLista(aluno, turmas)) {
        contagem.set(id, (contagem.get(id) ?? 0) + 1);
      }
    }
    const classes = turmas.map((t) => ({ ...t, _count: { students: contagem.get(t.id) ?? 0 } }));
    return NextResponse.json({ classes });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireRole("ADMIN");
    const body = createClassSchema.parse(await request.json());

    const created = await prisma.class.create({
      data: { ...body, schoolId: session.schoolId },
    });
    return NextResponse.json({ class: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
