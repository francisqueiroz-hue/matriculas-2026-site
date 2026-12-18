import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ehGestaoDaSessao, requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { notifyUsers } from "@/lib/push";
import { exigirArea } from "@/lib/visibilidade-server";
import { anoLetivoCorrente } from "@/lib/ano-letivo";
import { getPublicoAlvo } from "@/lib/comunicados";

/** Reenvia a notificação push de um comunicado para um responsável específico que ainda não respondeu. */
export async function POST(_request: Request, ctx: RouteContext<"/api/comunicados/[id]/reenviar/[guardianId]">) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    // Reenviar dispara push para a família: só gestão (direção, secretaria e
    // coordenação); professor e auxiliar recebem 403.
    if (!(await ehGestaoDaSessao(session))) {
      return NextResponse.json(
        { error: "Somente a direção, a secretaria e a coordenação reenviam notificações de comunicados." },
        { status: 403 },
      );
    }
    await exigirArea(session, "COMUNICADOS");
    const { id: comunicadoId, guardianId } = await ctx.params;

    const comunicado = await prisma.comunicado.findFirst({ where: { id: comunicadoId, schoolId: session.schoolId } });
    if (!comunicado) return NextResponse.json({ error: "Comunicado não encontrado" }, { status: 404 });
    // Comunicado de ano encerrado está arquivado para a família: não se cobra resposta dele.
    if (comunicado.anoLetivo < anoLetivoCorrente()) {
      return NextResponse.json(
        { error: `Este comunicado é de ${comunicado.anoLetivo} e já está arquivado para as famílias.` },
        { status: 409 },
      );
    }
    if (comunicado.audience === "CLASS" && comunicado.anoLetivo > anoLetivoCorrente()) {
      return NextResponse.json({ error: "Este comunicado é da turma do ano seguinte e só aparece para a família na virada do ano." }, { status: 409 });
    }

    const guardian = await prisma.user.findFirst({
      where: { id: guardianId, schoolId: session.schoolId, role: "GUARDIAN" },
    });
    if (!guardian) return NextResponse.json({ error: "Responsável não encontrado" }, { status: 404 });
    const publico = await getPublicoAlvo(comunicadoId);
    if (!publico.some((p) => p.guardianId === guardianId)) {
      return NextResponse.json({ error: "Este responsável não faz parte do público deste comunicado." }, { status: 404 });
    }

    await notifyUsers([guardianId], {
      title: `Lembrete: ${comunicado.titulo}`,
      body: "Você ainda não respondeu a este comunicado. Toque para responder.",
      url: `/dashboard/comunicados/${comunicadoId}`,
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
