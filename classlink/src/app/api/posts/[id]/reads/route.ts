import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { filtroDeVisibilidade, turmasVisiveisNoMural } from "@/lib/visibilidade-posts";
import { exigirArea } from "@/lib/visibilidade-server";
import { publicoDoItem } from "@/lib/publico-ano";

/** Lista de quem já visualizou o aviso ("visto por"), visível para staff/admin. */
export async function GET(_request: Request, ctx: RouteContext<"/api/posts/[id]/reads">) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    await exigirArea(session, "MURAL");
    const { id: postId } = await ctx.params;

    // Professor só vê quem leu os avisos das suas turmas (e da escola toda).
    const turmas = await turmasVisiveisNoMural(session);
    const post = await prisma.post.findFirst({ where: { id: postId, schoolId: session.schoolId, ...filtroDeVisibilidade(turmas) } });
    if (!post) return NextResponse.json({ error: "Aviso não encontrado" }, { status: 404 });

    const reads = await prisma.postRead.findMany({
      where: { postId },
      include: { user: { select: { id: true, name: true, role: true } } },
      orderBy: { readAt: "asc" },
    });

    // Quem deveria ter visto e ainda não abriu: público do ano letivo do aviso (aviso de
    // 2026 consultado em 2027 não cobra família nova nem quem não renovou).
    const publico = await publicoDoItem({
      schoolId: session.schoolId,
      audience: post.audience,
      anoLetivo: post.anoLetivo,
      classId: post.classId,
    });
    const destinatarios = [...new Map(publico.map((l) => [l.guardian.id, { id: l.guardian.id, name: l.guardian.name }])).values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    const leram = new Set(reads.map((r) => r.user.id));
    const pendentes = destinatarios.filter((d) => !leram.has(d.id));

    return NextResponse.json({ reads, pendentes });
  } catch (error) {
    return handleApiError(error);
  }
}
