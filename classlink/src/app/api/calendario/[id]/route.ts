import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { dataCalendarioParaDate, salvarEventoCalendarioSchema } from "@/lib/calendario-2027";
import { eventoParaTela, exigirEditaCalendario } from "@/lib/calendario-server";
import { exigirArea } from "@/lib/visibilidade-server";

const SEM_CACHE = { "Cache-Control": "no-store" };

/** Data do calendário da própria escola (nunca de outra). */
async function eventoDaEscola(id: string, schoolId: string) {
  return prisma.calendarioEvento.findFirst({ where: { id, schoolId } });
}

/** Edita uma data do calendário. Só direção e coordenação. */
export async function PUT(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    await exigirArea(session, "CALENDARIO");
    await exigirEditaCalendario(session.sub);
    const { id } = await ctx.params;
    const existente = await eventoDaEscola(id, session.schoolId);
    if (!existente) return NextResponse.json({ error: "Data não encontrada" }, { status: 404 });
    const body = salvarEventoCalendarioSchema.parse(await request.json());
    const atualizado = await prisma.calendarioEvento.update({
      where: { id },
      data: {
        inicio: dataCalendarioParaDate(body.inicio),
        fim: dataCalendarioParaDate(body.fim),
        descricao: body.descricao,
        tipo: body.tipo,
        contaLetivo: body.contaLetivo,
      },
    });
    return NextResponse.json({ evento: eventoParaTela(atualizado) }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}

/** Exclui uma data do calendário. Só direção e coordenação. */
export async function DELETE(_request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession();
    await exigirArea(session, "CALENDARIO");
    await exigirEditaCalendario(session.sub);
    const { id } = await ctx.params;
    const existente = await eventoDaEscola(id, session.schoolId);
    if (!existente) return NextResponse.json({ error: "Data não encontrada" }, { status: 404 });
    await prisma.calendarioEvento.delete({ where: { id } });
    return NextResponse.json({ ok: true }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
