import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, requireLancarNotas } from "@/lib/session";
import { exigirLecionaNaTurma, exigirPodeVerAluno } from "@/lib/turmas-acesso";
import { handleApiError } from "@/lib/http";
import { setNotaSchema } from "@/lib/validators";
import { montarBoletim } from "@/lib/boletim";
import { exigirArea } from "@/lib/visibilidade-server";
import { exigirAlunosDoFundamental } from "@/lib/relatorio-infantil";
import { turmaDoAlunoNoContexto, turmaVigente } from "@/lib/turma-no-ano";
import { anoLetivoCorrente } from "@/lib/ano-letivo";

export async function GET(request: NextRequest, ctx: RouteContext<"/api/notas/[studentId]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "NOTAS");
    const { studentId } = await ctx.params;

    const aluno = await prisma.student.findFirst({
      where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, name: true, classId: true, class: { select: { id: true, name: true, year: true } } },
    });
    if (!aluno) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    // ?turma=<id>: a equipe vê o boletim do aluno naquela turma (ex.: 1º ano de 2026 de quem já
    // passou para 2027). A família vê sempre o ano da turma VIGENTE (a do ano corrente: 2026 até
    // 31/12/2026, mesmo para quem já foi passado para 2027; depois, só 2027).
    const turmaPedida = session.role === "GUARDIAN" ? null : request.nextUrl.searchParams.get("turma");
    const turma = session.role === "GUARDIAN" ? await turmaVigente(aluno) : await turmaDoAlunoNoContexto(session.schoolId, aluno, turmaPedida);
    if (session.role === "GUARDIAN" && turma.year < anoLetivoCorrente()) {
      return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    }
    exigirAlunosDoFundamental([{ class: turma }]);

    if (turmaPedida && turma.id !== aluno.classId) await exigirLecionaNaTurma(session, turma.id, "Você não tem acesso ao boletim deste aluno.");
    else await exigirPodeVerAluno(session, studentId, "ao boletim");

    const boletim = await montarBoletim(session.schoolId, studentId, turma.year);
    const student = { id: aluno.id, name: aluno.name, class: turma };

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
      select: { id: true, classId: true, class: { select: { id: true, name: true, year: true } } },
    });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });
    // ?turma=<id>: lança no ano daquela turma (ex.: 2026 de quem já passou para 2027).
    const turma = await turmaDoAlunoNoContexto(session.schoolId, student, request.nextUrl.searchParams.get("turma"));
    exigirAlunosDoFundamental([{ class: turma }]);

    const disciplina = await prisma.disciplina.findFirst({ where: { id: disciplinaId, schoolId: session.schoolId } });
    if (!disciplina) return NextResponse.json({ error: "Disciplina não encontrada" }, { status: 404 });

    // A nota é do ano da turma (a atual, ou a pedida em ?turma): lançar na turma de 2027 não
    // sobrescreve 2026, e lançar no 1º ano de 2026 não vai para 2027.
    const anoLetivo = turma.year;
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
