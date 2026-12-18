import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { exigirPodeVerAluno } from "@/lib/turmas-acesso";
import { handleApiError } from "@/lib/http";
import { calcResumoFrequencia, abaixoDoMinimoLegal, mesReferenciaParaIntervalo, mesAtualReferencia } from "@/lib/attendance";
import { exigirArea } from "@/lib/visibilidade-server";
import { turmaVigente } from "@/lib/turma-no-ano";
import { anoLetivoCorrente } from "@/lib/ano-letivo";

/**
 * Histórico e resumo de frequência de um aluno num mês (padrão: mês corrente). Para a família,
 * só meses do ano letivo da turma VIGENTE do aluno (a do ano corrente): quem já foi passado para
 * a turma de 2027 continua vendo 2026 até 31/12/2026 e, a partir de 2027, só 2027 (mês de outro
 * ano responde vazio, no mesmo formato). A equipe vê qualquer mês.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/attendance/[studentId]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "FREQUENCIA");
    const { studentId } = await ctx.params;
    const mes = request.nextUrl.searchParams.get("mes") ?? mesAtualReferencia();
    const { inicio, fim } = mesReferenciaParaIntervalo(mes);

    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, name: true, classId: true, class: { select: { id: true, name: true, year: true } } },
    });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    await exigirPodeVerAluno(session, studentId, "à frequência");

    // Attendance.date é só-data à meia-noite UTC, como o intervalo do mês: basta comparar o ano.
    const anoDaFamilia = session.role === "GUARDIAN" ? Math.max((await turmaVigente(student)).year, anoLetivoCorrente()) : null;
    const anoFechadoParaFamilia = anoDaFamilia !== null && inicio.getUTCFullYear() !== anoDaFamilia;
    const registros = anoFechadoParaFamilia
      ? []
      : await prisma.attendance.findMany({
          where: { studentId, date: { gte: inicio, lt: fim } },
          orderBy: { date: "asc" },
          select: { date: true, status: true },
        });

    const resumo = calcResumoFrequencia(registros.map((r) => r.status));

    return NextResponse.json({
      student,
      mes,
      registros,
      resumo,
      abaixoDoMinimo: abaixoDoMinimoLegal(resumo.percentual),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
