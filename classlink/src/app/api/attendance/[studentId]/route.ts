import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { exigirPodeVerAluno } from "@/lib/turmas-acesso";
import { handleApiError } from "@/lib/http";
import { calcResumoFrequencia, abaixoDoMinimoLegal, mesReferenciaParaIntervalo, mesAtualReferencia } from "@/lib/attendance";
import { exigirArea } from "@/lib/visibilidade-server";

/**
 * Histórico e resumo de frequência de um aluno num mês (padrão: mês corrente). Para a família,
 * só meses do ano letivo da turma atual do aluno: ao passar para a turma de 2027, a frequência
 * de 2026 fecha (mês de outro ano responde vazio, no mesmo formato). A equipe vê qualquer mês.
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
      select: { id: true, name: true, class: { select: { id: true, name: true, year: true } } },
    });
    if (!student) return NextResponse.json({ error: "Aluno não encontrado" }, { status: 404 });

    await exigirPodeVerAluno(session, studentId, "à frequência");

    // Attendance.date é só-data à meia-noite UTC, como o intervalo do mês: basta comparar o ano.
    const anoFechadoParaFamilia = session.role === "GUARDIAN" && inicio.getUTCFullYear() !== student.class?.year;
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
