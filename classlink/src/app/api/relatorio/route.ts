import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { requireSession } from "@/lib/session";
import { exigirArea } from "@/lib/visibilidade-server";
import { papelEquipeRelatorio } from "@/lib/relatorio-acesso";
import { anoAtualNaEscola, semestreAtualNaEscola, turmaDaEducacaoInfantil } from "@/lib/relatorio-infantil";

const SEM_CACHE = { "Cache-Control": "private, no-store" };

/**
 * Entrada da tela "Relatório individual":
 * - família: os filhos vinculados da Educação Infantil (os do Fundamental I usam o Boletim);
 * - direção e coordenação: os alunos ativos da Educação Infantil, com a turma, as professoras da
 *   turma (para preencher o cabeçalho) e a situação do relatório no semestre (?ano=&semestre=);
 * - professora: o mesmo, só dos alunos das turmas em que leciona.
 * Nenhum texto de relatório sai daqui.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    if (session.role === "GUARDIAN") {
      await exigirArea(session, "RELATORIO");
      const links = await prisma.guardianStudent.findMany({
        where: { guardianId: session.sub, student: { schoolId: session.schoolId, deletedAt: null } },
        select: { student: { select: { id: true, name: true, class: { select: { name: true } } } } },
        orderBy: { student: { name: "asc" } },
      });
      const alunos = links
        .filter((l) => turmaDaEducacaoInfantil(l.student.class?.name))
        .map((l) => ({ id: l.student.id, name: l.student.name, turma: l.student.class?.name ?? null }));
      return NextResponse.json({ papel: "FAMILIA", alunos }, { headers: SEM_CACHE });
    }

    const papel = await papelEquipeRelatorio(session);
    const anoPedido = Number(request.nextUrl.searchParams.get("ano"));
    const semestrePedido = Number(request.nextUrl.searchParams.get("semestre"));
    const ano = Number.isInteger(anoPedido) && anoPedido > 2000 ? anoPedido : anoAtualNaEscola();
    const semestre = semestrePedido === 1 || semestrePedido === 2 ? semestrePedido : semestreAtualNaEscola();

    const todos = await prisma.student.findMany({
      where: {
        schoolId: session.schoolId,
        deletedAt: null,
        ...(papel === "PROFESSORA" ? { class: { teachers: { some: { teacherId: session.sub } } } } : {}),
      },
      select: {
        id: true,
        name: true,
        class: { select: { name: true, teachers: { select: { teacher: { select: { name: true, deletedAt: true } } } } } },
        relatoriosInfantis: { where: { ano, semestre }, select: { liberadoEm: true } },
      },
      orderBy: { name: "asc" },
    });
    const alunos = todos
      .filter((a) => turmaDaEducacaoInfantil(a.class?.name))
      .map((a) => {
        const r = a.relatoriosInfantis[0];
        return {
          id: a.id,
          name: a.name,
          turma: a.class?.name ?? null,
          professoras: (a.class?.teachers ?? []).filter((t) => !t.teacher.deletedAt).map((t) => t.teacher.name),
          situacao: !r ? "SEM_RELATORIO" : r.liberadoEm ? "LIBERADO" : "RASCUNHO",
        };
      });
    return NextResponse.json({ papel, ano, semestre, alunos }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
