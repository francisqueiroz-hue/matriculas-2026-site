import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, requireLancarNotas } from "@/lib/session";
import { exigirPodeVerAluno } from "@/lib/turmas-acesso";
import { handleApiError } from "@/lib/http";
import { setNotaSchema } from "@/lib/validators";
import { montarBoletim } from "@/lib/boletim";
import { exigirArea } from "@/lib/visibilidade-server";
import { exigirAlunosDoFundamental } from "@/lib/relatorio-infantil";

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/notas/[studentId]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "NOTAS");
    const { studentId } = await ctx.params;

    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, name: true, class: { select: { id: true, name: true, year: true } } },
    });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    exigirAlunosDoFundamental([student]);

    await exigirPodeVerAluno(session, studentId, "ao boletim");

    // Boletim do ano da turma atual do aluno, para a família e para a equipe: o ano anterior
    // fecha para a família e não se mistura com o novo no lançamento da equipe.
    const boletim = await montarBoletim(session.schoolId, studentId, student.class?.year);

    return NextResponse.json({ student, boletim });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Lança/edita uma nota (trabalho/teste/prova) de uma disciplina/trimestre. Apenas direção ou coordenação (a secretaria só vê). */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/notas/[studentId]">) {
  try {
    const session = await requireLancarNotas();
    await exigirArea(session, "NOTAS");
    const { studentId } = await ctx.params;
    const body = setNotaSchema.parse(await request.json());
    const disciplinaId = request.nextUrl.searchParams.get("disciplinaId");
    if (!disciplinaId) return NextResponse.json({ error: "disciplinaId obrigatório" }, { status: 400 });

    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, class: { select: { name: true, year: true } } },
    });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    exigirAlunosDoFundamental([student]);

    const disciplina = await prisma.disciplina.findFirst({ where: { id: disciplinaId, schoolId: session.schoolId } });
    if (!disciplina) return NextResponse.json({ error: "Disciplina não encontrada" }, { status: 404 });

    // A nota é do ano da turma atual do aluno: lançar na turma de 2027 não sobrescreve 2026.
    const anoLetivo = student.class.year;
    const nota = await prisma.nota.upsert({
      where: { studentId_disciplinaId_trimestre_anoLetivo: { studentId, disciplinaId, trimestre: body.trimestre, anoLetivo } },
      create: {
        studentId,
        disciplinaId,
        trimestre: body.trimestre,
        anoLetivo,
        trabalho: body.trabalho ?? null,
        teste: body.teste ?? null,
        prova: body.prova ?? null,
        lancadoPorId: session.sub,
      },
      update: {
        ...(body.trabalho !== undefined ? { trabalho: body.trabalho } : {}),
        ...(body.teste !== undefined ? { teste: body.teste } : {}),
        ...(body.prova !== undefined ? { prova: body.prova } : {}),
        lancadoPorId: session.sub,
      },
    });

    return NextResponse.json({ nota });
  } catch (error) {
    return handleApiError(error);
  }
}
