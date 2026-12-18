import { NextRequest, NextResponse, after } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ehGestaoDaSessao, exigirPodePublicar, perfilDaSessao, requireRole, requireSession } from "@/lib/session";
import { eventoProgramado, filtroVisibilidadeAgenda } from "@/lib/agenda";
import { MENSAGEM_SO_GESTAO_ESCOLA } from "@/lib/equipe";
import { handleApiError } from "@/lib/http";
import { createEventSchema } from "@/lib/validators";
import { notifyUsers } from "@/lib/push";
import { exigirTurmaPublicavel } from "@/lib/turmas-acesso";
import { alunosDaFamilia, inicioDoAnoLetivo, turmasQueAcompanha } from "@/lib/escopo-acesso";
import { anoLetivoCorrente } from "@/lib/ano-letivo";
import { responsaveisDoItem } from "@/lib/publico-ano";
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
      const vinculos = (await alunosDaFamilia(session.sub)).filter((v) => v.vigenteNoAno);
      if (vinculos.length === 0) return NextResponse.json({ events: [] });
      const inicioAno = inicioDoAnoLetivo(Math.max(anoLetivoCorrente(), Math.min(...vinculos.map((v) => v.anoAcesso))));
      or = [
        { classId: null, startsAt: { gte: inicioAno } },
        { classId: { in: [...new Set(vinculos.map((v) => v.classId))] }, startsAt: { gte: inicioAno } },
      ];
    } else {
      const visibleClassIds = await turmasQueAcompanha(session);
      or = visibleClassIds === null ? undefined : [{ classId: null }, { classId: { in: visibleClassIds } }];
    }

    // Visualização programada: família/professor não recebe evento com visibleFrom no
    // futuro (nem pedindo o período dele); gestão vê tudo, com selo de programado.
    const perfil = await perfilDaSessao(session);
    const events = await prisma.event.findMany({
      where: {
        schoolId: session.schoolId,
        ...(from || to
          ? { startsAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
          : {}),
        AND: [{ OR: or }, filtroVisibilidadeAgenda(perfil)],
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
        visibleFrom: body.visibleFrom ? new Date(body.visibleFrom) : null,
        classId: body.classId ?? null,
        schoolId: session.schoolId,
        authorId: session.sub,
      },
      include: { class: { select: { id: true, name: true } } },
    });

    // Evento programado não avisa a família agora: ela só vai vê-lo na data de
    // visualização (não há aviso automático nessa data; a gestão avisa se quiser).
    if (eventoProgramado(event)) return NextResponse.json({ event }, { status: 201 });

    const anoEvento = new Date(body.startsAt).getFullYear();
    const recipientIds = await responsaveisDoItem({
      schoolId: session.schoolId,
      audience: body.classId ? "CLASS" : "SCHOOL",
      classId: body.classId ?? null,
      anoLetivo: anoEvento,
    });
    // after: na Vercel, trabalho solto com "void" pode ser cortado ao responder.
    after(() =>
      notifyUsers(
        recipientIds,
        { title: `Novo evento: ${event.title}`, body: event.description?.slice(0, 120) ?? "", url: "/dashboard/agenda" },
      ).catch((err) => console.error("push notify failed", err)),
    );

    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
