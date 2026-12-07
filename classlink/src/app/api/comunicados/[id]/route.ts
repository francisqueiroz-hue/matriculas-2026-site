import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ehGestaoDaSessao, requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { getPublicoAlvo } from "@/lib/comunicados";
import { registrarAbertura, separarAbertura } from "@/lib/comunicado-leitura";
import { SELECT_PESSOA, pessoaParaQuemVe } from "@/lib/nome-institucional";
import { exigirArea } from "@/lib/visibilidade-server";
import { visibilidadePorPublico } from "@/lib/escopo-acesso";

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/comunicados/[id]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "COMUNICADOS");
    const { id } = await ctx.params;

    // Família só abre comunicado visível para ela (mesmas condições da lista, com o
    // fechamento do ano anterior): fora do público é 404, como se não existisse.
    // Equipe segue vendo qualquer comunicado da escola, como antes.
    const { condicoes } =
      session.role === "GUARDIAN" ? await visibilidadePorPublico(session) : { condicoes: undefined };
    const comunicado = await prisma.comunicado.findFirst({
      where: { id, schoolId: session.schoolId, ...(condicoes ? { OR: condicoes } : {}) },
      include: {
        class: { select: { id: true, name: true } },
        aluno: { select: { id: true, name: true } },
        criadoPor: { select: SELECT_PESSOA },
      },
    });
    if (!comunicado) return NextResponse.json({ error: "Comunicado não encontrado" }, { status: 404 });

    if (session.role === "GUARDIAN") {
      const [alunosElegiveis, respostas] = await Promise.all([
        prisma.guardianStudent.findMany({
          where: {
            guardianId: session.sub,
            student: {
              deletedAt: null,
              ...(comunicado.audience === "CLASS" ? { classId: comunicado.classId ?? undefined } : {}),
              ...(comunicado.audience === "STUDENT" ? { id: comunicado.alunoId ?? undefined } : {}),
            },
          },
          select: { student: { select: { id: true, name: true } } },
        }),
        prisma.respostaComunicado.findMany({
          where: { comunicadoId: id, responsavelId: session.sub },
        }),
      ]);

      const respostaPorAluno = new Map(respostas.map((r) => [r.alunoId, r]));
      const alunos = alunosElegiveis.map((l) => ({
        aluno: l.student,
        resposta: respostaPorAluno.get(l.student.id) ?? null,
      }));

      // Abrir o comunicado é o que registra a leitura (horário do servidor, primeira abertura).
      // Só entra quem tem filho no público-alvo: sem filho elegível, não há leitura a registrar.
      const leituraEm = alunos.length > 0 ? await registrarAbertura(id, session.sub) : null;

      return NextResponse.json({
        comunicado: { ...comunicado, criadoPor: pessoaParaQuemVe(comunicado.criadoPor, session.role) },
        alunos,
        leituraEm,
      });
    }

    const publicoAlvo = await getPublicoAlvo(id);
    const respostas = await prisma.respostaComunicado.count({
      where: { comunicadoId: id, resposta: { not: "PENDENTE_EXPIRADO" } },
    });

    const leituras = await prisma.comunicadoLeitura.findMany({ where: { comunicadoId: id }, select: { userId: true, lidoEm: true } });
    const { abriram, naoAbriram } = separarAbertura(publicoAlvo, leituras);

    return NextResponse.json({
      comunicado,
      totalPublicoAlvo: publicoAlvo.length,
      totalRespostas: respostas,
      abertura: { abriram, naoAbriram },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(_request: NextRequest, ctx: RouteContext<"/api/comunicados/[id]">) {
  try {
    const session = await requireSession();
    await exigirArea(session, "COMUNICADOS");
    const { id } = await ctx.params;

    const comunicado = await prisma.comunicado.findFirst({ where: { id, schoolId: session.schoolId } });
    if (!comunicado) return NextResponse.json({ error: "Comunicado não encontrado" }, { status: 404 });
    if (comunicado.criadoPorId !== session.sub && !(await ehGestaoDaSessao(session))) {
      return NextResponse.json({ error: "Sem permissão para remover este comunicado" }, { status: 403 });
    }

    await prisma.comunicado.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleApiError(error);
  }
}
