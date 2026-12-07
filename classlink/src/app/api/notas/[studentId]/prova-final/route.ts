import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import "@/lib/zod-sem-eval";
import { prisma } from "@/lib/prisma";
import { requireLancarNotas } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ErroDeUsuario } from "@/lib/erros";
import { montarBoletim } from "@/lib/boletim";
import { exigirArea } from "@/lib/visibilidade-server";
import { exigirAlunosDoFundamental } from "@/lib/relatorio-infantil";

const corpoSchema = z.object({ disciplinaId: z.string().min(1).max(50), aprovado: z.boolean() });

/**
 * Resultado da prova final: a direção ou a coordenação lança "Aprovado" numa disciplina em que a
 * média final ficou abaixo de 6 (aprovado: true), ou desfaz o lançamento (aprovado: false).
 * Grava quem lançou e quando. As notas não mudam.
 */
export async function PUT(request: NextRequest, ctx: RouteContext<"/api/notas/[studentId]/prova-final">) {
  try {
    const session = await requireLancarNotas();
    await exigirArea(session, "NOTAS");
    const { studentId } = await ctx.params;
    const { disciplinaId, aprovado } = corpoSchema.parse(await request.json());

    const student = await prisma.student.findFirst({
      where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
      select: { id: true, class: { select: { name: true, year: true } } },
    });
    if (!student) throw new ErroDeUsuario("Aluno não encontrado.", 404);
    exigirAlunosDoFundamental([student]);

    // O resultado é do ano da turma atual do aluno: desfazer/lançar em 2027 não mexe em 2026.
    const anoLetivo = student.class.year;
    if (!aprovado) {
      await prisma.resultadoProvaFinal.deleteMany({ where: { studentId, disciplinaId, anoLetivo } });
    } else {
      const linha = (await montarBoletim(session.schoolId, studentId, anoLetivo)).find((l) => l.disciplinaId === disciplinaId);
      if (!linha) throw new ErroDeUsuario("Disciplina não encontrada.", 404);
      if (linha.situacao !== "PROVA_FINAL" && !linha.aprovadoProvaFinal) {
        throw new ErroDeUsuario("Só dá para lançar o resultado da prova final quando a média final fica abaixo de 6.");
      }
      await prisma.resultadoProvaFinal.upsert({
        where: { studentId_disciplinaId_anoLetivo: { studentId, disciplinaId, anoLetivo } },
        create: { studentId, disciplinaId, anoLetivo, lancadoPorId: session.sub },
        update: { lancadoPorId: session.sub },
      });
    }
    return NextResponse.json({ boletim: await montarBoletim(session.schoolId, studentId, anoLetivo) });
  } catch (error) {
    return handleApiError(error);
  }
}
