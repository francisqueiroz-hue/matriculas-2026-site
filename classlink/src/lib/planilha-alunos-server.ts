import { prisma } from "@/lib/prisma";
import { ErroDeUsuario } from "@/lib/erros";
import { ehCoordenacaoNoBanco, exigirLecionaNaTurma } from "@/lib/turmas-acesso";
import { turmasDoAlunoNaLista, whereAlunosDasTurmas } from "@/lib/turma-no-ano";
import { montarPlanilha, type PlanilhaAlunos, type TurmaDaPlanilha } from "@/lib/planilha-alunos";
import type { AccessTokenPayload } from "@/lib/auth";

/**
 * Dados da Planilha de Alunos: turmas do ano com os alunos matriculados (nome, turno
 * e data de nascimento; aluno excluído não entra). Só equipe — direção e coordenação
 * veem o ano inteiro; professor, só as turmas em que leciona (mesma regra da lista
 * de turmas). Com `turmaId`, imprime só aquela turma, sem a página de datas de corte.
 *
 * A lista de cada turma é a do ano dela: quem já passou para a turma de 2027 continua
 * na planilha da turma de 2026 dele (registro AlunoTurmaAno); quem não tem registro
 * daquele ano entra pela turma atual do cadastro (Francis, 08/12/2026).
 */
type Sessao = Pick<AccessTokenPayload, "sub" | "role" | "schoolId">;

export async function buscarPlanilha(
  sessao: Sessao,
  pedido: { ano: number } | { turmaId: string },
): Promise<PlanilhaAlunos> {
  let ano: number;
  let turmaId: string | undefined;

  if ("turmaId" in pedido) {
    const turma = await prisma.class.findFirst({
      where: { id: pedido.turmaId, schoolId: sessao.schoolId },
      select: { id: true, year: true },
    });
    if (!turma) throw new ErroDeUsuario("Turma não encontrada.", 404);
    await exigirLecionaNaTurma(sessao, turma.id);
    ano = turma.year;
    turmaId = turma.id;
  } else {
    ano = pedido.ano;
  }

  const soAsDele = sessao.role === "STAFF" && !(await ehCoordenacaoNoBanco(sessao.sub));
  const turmas = await prisma.class.findMany({
    where: {
      schoolId: sessao.schoolId,
      year: ano,
      ...(soAsDele ? { teachers: { some: { teacherId: sessao.sub } } } : {}),
    },
    select: { id: true, name: true, year: true },
    orderBy: { name: "asc" },
  });

  const alunos = turmas.length
    ? await prisma.student.findMany({
        where: {
          schoolId: sessao.schoolId,
          deletedAt: null,
          ...whereAlunosDasTurmas(turmas.map((t) => t.id)),
        },
        select: {
          name: true,
          birthDate: true,
          turno: true,
          classId: true,
          turmasPorAno: { select: { classId: true, anoLetivo: true } },
        },
        orderBy: { name: "asc" },
      })
    : [];

  const dados: TurmaDaPlanilha[] = turmas.map((t) => ({ id: t.id, name: t.name, year: t.year, alunos: [] }));
  const porTurma = new Map(dados.map((t) => [t.id, t]));
  for (const aluno of alunos) {
    for (const id of turmasDoAlunoNaLista(aluno, turmas)) {
      porTurma.get(id)?.alunos.push({ name: aluno.name, birthDate: aluno.birthDate, turno: aluno.turno });
    }
  }
  return montarPlanilha(ano, dados, turmaId);
}
