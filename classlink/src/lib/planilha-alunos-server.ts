import { prisma } from "@/lib/prisma";
import { ErroDeUsuario } from "@/lib/erros";
import { ehCoordenacaoNoBanco, exigirLecionaNaTurma } from "@/lib/turmas-acesso";
import { montarPlanilha, type PlanilhaAlunos, type TurmaDaPlanilha } from "@/lib/planilha-alunos";
import type { AccessTokenPayload } from "@/lib/auth";

/**
 * Dados da Planilha de Alunos: turmas do ano com os alunos matriculados (nome, turno
 * e data de nascimento; aluno excluído não entra). Só equipe — direção e coordenação
 * veem o ano inteiro; professor, só as turmas em que leciona (mesma regra da lista
 * de turmas). Com `turmaId`, imprime só aquela turma, sem a página de datas de corte.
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
    select: {
      id: true,
      name: true,
      year: true,
      students: {
        where: { deletedAt: null },
        select: { name: true, birthDate: true, turno: true },
        orderBy: { name: "asc" },
      },
    },
    orderBy: { name: "asc" },
  });

  const dados: TurmaDaPlanilha[] = turmas.map((t) => ({
    id: t.id,
    name: t.name,
    year: t.year,
    alunos: t.students,
  }));
  return montarPlanilha(ano, dados, turmaId);
}
