import { NextRequest, NextResponse, after } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ehGestaoDaSessao, exigirPodePublicar, requireRole, requireSession } from "@/lib/session";
import { MENSAGEM_SO_GESTAO_ESCOLA } from "@/lib/equipe";
import { handleApiError } from "@/lib/http";
import { createEventSchema } from "@/lib/validators";
import { notifyUsers } from "@/lib/push";
import { exigirTurmaPublicavel } from "@/lib/turmas-acesso";
import { alunosDaFamilia, inicioDoAnoLetivo, turmasQueAcompanha } from "@/lib/escopo-acesso";
import { exigirArea } from "@/lib/visibilidade-server";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    await exigirArea(session, "AGENDA");
    const from = request.nextUrl.searchParams.get("from");
    const to = request.nextUrl.searchParams.get("to");

    // Família: eventos das turmas atuais dos filhos + escola toda só do ano da turma mais
    // antiga em diante (fechamento do ano anterior — nem com ?from antigo); sem filho
    // ativo, nenhum evento. Equipe como antes (professor: suas turmas; direção: tudo).
    let or: Prisma.EventWhereInput[] | undefined;
    if (session.role === "GUARDIAN") {
      const vinculos = await alunosDaFamilia(session.sub);
      if (vinculos.length === 0) return NextResponse.json({ events: [] });
      const anoMaisAntigo = Math.min(...vinculos.map((v) => v.anoTurma));
      or = [
        { classId: null, startsAt: { gte: inicioDoAnoLetivo(anoMaisAntigo) } },
        { classId: { in: [...new Set(vinculos.map((v) => v.classId))] } },
      ];
    } else {
      const visibleClassIds = await turmasQueAcompanha(session);
      or = visibleClassIds === null ? undefined : [{ classId: null }, { classId: { in: visibleClassIds } }];
    }

    const events = await prisma.event.findMany({
      where: {
        schoolId: session.schoolId,
        ...(from || to
          ? { startsAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
          : {}),
        OR: or,
      },
      include: { class: { select: { id: true, name: true } }, author: { select: { id: true, name: true } } },
      orderBy: { startsAt: "asc" },
    });

    return NextResponse.json({ events });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireRole("ADMIN", "STAFF");
    await exigirArea(session, "AGENDA");
    await exigirPodePublicar(session);
    const body = createEventSchema.parse(await request.json());

    if (body.classId) {
      await exigirTurmaPublicavel(session, body.classId);
    } else if (!(await ehGestaoDaSessao(session))) {
      return NextResponse.json({ error: MENSAGEM_SO_GESTAO_ESCOLA }, { status: 403 });
    }

    const event = await prisma.event.create({
      data: {
        title: body.title,
        description: body.description,
        startsAt: new Date(body.startsAt),
        endsAt: body.endsAt ? new Date(body.endsAt) : null,
        classId: body.classId ?? null,
        schoolId: session.schoolId,
        authorId: session.sub,
      },
      include: { class: { select: { id: true, name: true } } },
    });

    const recipients = await prisma.user.findMany({
      where: {
        schoolId: session.schoolId,
        role: "GUARDIAN",
        active: true,
        ...(body.classId ? { studentLinks: { some: { student: { classId: body.classId, deletedAt: null } } } } : {}),
      },
      select: { id: true },
    });
    // after: na Vercel, trabalho solto com "void" pode ser cortado ao responder.
    after(() =>
      notifyUsers(
        recipients.map((r) => r.id),
        { title: `Novo evento: ${event.title}`, body: event.description?.slice(0, 120) ?? "", url: "/dashboard/agenda" },
      ).catch((err) => console.error("push notify failed", err)),
    );

    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
