import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { etapasDoContrato, exigirEquipe, turmasVisiveisFicha } from "@/lib/ficha-matricula-acesso";
import { anoLetivoPadrao, anoLetivoSchema, etapaDaFicha, resumoDocumentos, type TipoDocumento } from "@/lib/ficha-matricula";
import { exigirArea } from "@/lib/visibilidade-server";

/** Lista de alunos com o resumo de documentos entregues no ano letivo (padrão: ano corrente). */
export async function GET(request: NextRequest) {
  try {
    const session = await exigirEquipe();
    await exigirArea(session, "FICHAS");
    const anoParam = request.nextUrl.searchParams.get("ano");
    const anoLetivo = anoParam ? anoLetivoSchema.parse(anoParam) : anoLetivoPadrao(null);

    const turmas = await turmasVisiveisFicha(session);
    const [alunos, documentos, etapas] = await Promise.all([
      prisma.student.findMany({
        where: {
          schoolId: session.schoolId,
          deletedAt: null,
          ...(turmas ? { classId: { in: turmas } } : {}),
        },
        select: { id: true, name: true, class: { select: { id: true, name: true } } },
        orderBy: { name: "asc" },
      }),
      prisma.matriculaDocumento.findMany({
        where: { schoolId: session.schoolId, anoLetivo },
        select: { studentId: true, tipo: true, recebido: true },
      }),
      etapasDoContrato(session.schoolId, anoLetivo),
    ]);

    const porAluno = new Map<string, { tipo: TipoDocumento; recebido: boolean }[]>();
    for (const d of documentos) porAluno.set(d.studentId, [...(porAluno.get(d.studentId) ?? []), d]);

    return NextResponse.json({
      anoLetivo,
      alunos: alunos.map((a) => {
        const etapa = etapaDaFicha(a.class?.name, etapas.get(a.id));
        return { ...a, etapa, documentos: resumoDocumentos(porAluno.get(a.id) ?? [], etapa) };
      }),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
