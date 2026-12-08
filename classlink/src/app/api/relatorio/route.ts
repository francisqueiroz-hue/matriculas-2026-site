import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { requireSession } from "@/lib/session";
import { exigirArea } from "@/lib/visibilidade-server";
import { papelEquipeRelatorio } from "@/lib/relatorio-acesso";
import { anoAtualNaEscola, semestreAtualNaEscola, turmaDaEducacaoInfantil } from "@/lib/relatorio-infantil";
import { turmasVigentes } from "@/lib/turma-no-ano";

const SEM_CACHE = { "Cache-Control": "private, no-store" };

/**
 * Entrada da tela "Relatório individual":
 * - família: os filhos vinculados da Educação Infantil (os do Fundamental I usam o Boletim);
 * - direção e coordenação: os alunos ativos da Educação Infantil, com a turma, as professoras da
 *   turma (para preencher o cabeçalho) e a situação do relatório no semestre (?ano=&semestre=);
 * - professora: o mesmo, só dos alunos das turmas em que leciona.
 * A equipe recebe também `anosComRelatorio` (anos com relatório lançado no alcance dela): o
 * seletor mostra ano anterior só se houver relatório nele, para a escola consultar, completar,
 * editar e baixar (Francis, 08/12/2026). Nenhum texto de relatório sai daqui.
 */
export async function GET(request: NextRequest) {
  try {
    const session = await requireSession();
    if (session.role === "GUARDIAN") {
      await exigirArea(session, "RELATORIO");
      const links = await prisma.guardianStudent.findMany({
        where: { guardianId: session.sub, student: { schoolId: session.schoolId, deletedAt: null } },
        select: { student: { select: { id: true, name: true, classId: true, class: { select: { name: true, year: true } } } } },
        orderBy: { student: { name: "asc" } },
      });
      // Turma vigente (a do ano corrente): quem já foi passado para 2027 segue na de 2026 até 31/12.
      const vigentes = await turmasVigentes(links.map((l) => l.student));
      const alunos = links
        .map((l) => ({ id: l.student.id, name: l.student.name, turma: vigentes.get(l.student.id)?.name ?? null }))
        .filter((a) => turmaDaEducacaoInfantil(a.turma));
      return NextResponse.json({ papel: "FAMILIA", alunos }, { headers: SEM_CACHE });
    }

    const papel = await papelEquipeRelatorio(session);
    const anoPedido = Number(request.nextUrl.searchParams.get("ano"));
    const semestrePedido = Number(request.nextUrl.searchParams.get("semestre"));
    const ano = Number.isInteger(anoPedido) && anoPedido > 2000 ? anoPedido : anoAtualNaEscola();
    const semestre = semestrePedido === 1 || semestrePedido === 2 ? semestrePedido : semestreAtualNaEscola();

    // Turma de cada aluno NO ANO pedido (Francis, 08/12/2026): em 2026, quem já foi passado para a
    // turma de 2027 aparece com a turma e as professoras de 2026; em 2027, com as de 2027.
    const SELECT_TURMA = { id: true, name: true, teachers: { select: { teacherId: true, teacher: { select: { name: true, deletedAt: true } } } } } as const;
    const todos = await prisma.student.findMany({
      where: { schoolId: session.schoolId, deletedAt: null },
      select: {
        id: true,
        name: true,
        class: { select: { ...SELECT_TURMA, year: true } },
        turmasPorAno: { where: { anoLetivo: ano }, select: { class: { select: SELECT_TURMA } } },
        relatoriosInfantis: { where: { ano, semestre }, select: { liberadoEm: true } },
      },
      orderBy: { name: "asc" },
    });
    const alunos = todos
      .map((a) => ({ a, turma: a.turmasPorAno?.[0]?.class ?? a.class }))
      .filter(({ turma }) => turmaDaEducacaoInfantil(turma?.name))
      .filter(({ turma }) => papel !== "PROFESSORA" || (turma?.teachers ?? []).some((t) => t.teacherId === session.sub))
      .map(({ a, turma }) => {
        const r = a.relatoriosInfantis[0];
        return {
          id: a.id,
          name: a.name,
          turma: turma?.name ?? null,
          professoras: (turma?.teachers ?? []).filter((t) => !t.teacher.deletedAt).map((t) => t.teacher.name),
          situacao: !r ? "SEM_RELATORIO" : r.liberadoEm ? "LIBERADO" : "RASCUNHO",
        };
      });
    // Anos com relatório lançado (para o seletor: ano anterior só aparece se houver relatório
    // nele). Professora: só anos dos alunos das turmas em que leciona (atual ou anterior).
    const anosLancados = await prisma.relatorioInfantil.findMany({
      where: {
        schoolId: session.schoolId,
        ...(papel === "PROFESSORA"
          ? {
              student: {
                deletedAt: null,
                OR: [
                  { class: { teachers: { some: { teacherId: session.sub } } } },
                  { turmasPorAno: { some: { class: { teachers: { some: { teacherId: session.sub } } } } } },
                ],
              },
            }
          : {}),
      },
      distinct: ["ano"],
      select: { ano: true },
      orderBy: { ano: "asc" },
    });
    const anosComRelatorio = anosLancados.map((r) => r.ano);
    return NextResponse.json({ papel, ano, semestre, alunos, anosComRelatorio }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
