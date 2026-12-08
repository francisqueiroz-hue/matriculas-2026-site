import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ErroDeUsuario } from "@/lib/erros";
import { anoAtualNaEscola } from "@/lib/relatorio-infantil";

/**
 * Turma do aluno em cada ano letivo (tabela AlunoTurmaAno, Francis 08/12/2026).
 *
 * O cadastro do aluno guarda só a turma ATUAL. Quem passa para a turma de 2027 antes de fechar
 * 2026 continua sendo aluno do 1º ano de 2026 para Notas, prova final e boletim de 2026: estas
 * funções respondem "quem estudou nesta turma" e "em que turma este aluno estava naquele ano".
 */

export type TurmaResumo = { id: string; name: string; year: number };

type Tx = Prisma.TransactionClient;

/**
 * Grava a troca de turma no registro por ano (dentro da mesma transação da troca no cadastro):
 * - a turma de onde o aluno sai fica como a turma dele naquele ano;
 * - a turma nova vira a turma do ano dela (no mesmo ano, substitui a anterior);
 * - voltar para um ano anterior desfaz os anos seguintes (a matrícula nova não vale mais).
 */
export async function registrarTrocaDeTurma(tx: Tx, studentId: string, de: TurmaResumo, para: TurmaResumo): Promise<void> {
  if (de.id === para.id) return;
  if (de.year !== para.year) {
    await tx.alunoTurmaAno.upsert({
      where: { studentId_anoLetivo: { studentId, anoLetivo: de.year } },
      create: { studentId, classId: de.id, anoLetivo: de.year },
      update: { classId: de.id },
    });
  }
  await tx.alunoTurmaAno.deleteMany({ where: { studentId, anoLetivo: { gt: para.year } } });
  await tx.alunoTurmaAno.upsert({
    where: { studentId_anoLetivo: { studentId, anoLetivo: para.year } },
    create: { studentId, classId: para.id, anoLetivo: para.year },
    update: { classId: para.id },
  });
}

/** Registra a turma de um aluno recém-cadastrado no ano dela. */
export async function registrarTurmaInicial(tx: Tx, studentId: string, turma: TurmaResumo): Promise<void> {
  await tx.alunoTurmaAno.upsert({
    where: { studentId_anoLetivo: { studentId, anoLetivo: turma.year } },
    create: { studentId, classId: turma.id, anoLetivo: turma.year },
    update: { classId: turma.id },
  });
}

/**
 * Condição Prisma "o aluno estudou nesta turma": está nela hoje, ou o registro do ano da turma
 * aponta para ela (passou para outra turma de ano seguinte depois).
 */
export function whereAlunoDaTurma(classId: string): Prisma.StudentWhereInput {
  return { OR: [{ classId }, { turmasPorAno: { some: { classId } } }] };
}

/**
 * Condição "o aluno é desta turma no ano dela" (aba Turmas e Planilha de Alunos,
 * Francis 08/12/2026): o registro do ano manda — quem já passou para a turma de 2027
 * continua na lista da turma de 2026 dele. Quem não tem registro daquele ano entra
 * pela turma atual do cadastro (não perder ninguém). Sem duplicar: é uma linha só
 * de Student. Aluno excluído (deletedAt) quem chama filtra.
 */
export function whereAlunoDaTurmaNoAno(classId: string, ano: number): Prisma.StudentWhereInput {
  return {
    OR: [
      { turmasPorAno: { some: { classId, anoLetivo: ano } } },
      { classId, turmasPorAno: { none: { anoLetivo: ano } } },
    ],
  };
}

/**
 * Busca ampla dos alunos de várias turmas (contador da lista de turmas e Planilha):
 * traz quem está hoje numa delas ou tem registro apontando para uma delas; a
 * separação fina por ano é `turmasDoAlunoNaLista`.
 */
export function whereAlunosDasTurmas(classIds: string[]): Prisma.StudentWhereInput {
  return { OR: [{ classId: { in: classIds } }, { turmasPorAno: { some: { classId: { in: classIds } } } }] };
}

/**
 * Em quais destas turmas o aluno entra na lista (mesma regra de
 * `whereAlunoDaTurmaNoAno`, para agrupar em memória): registro do ano da turma
 * apontando para ela, ou turma atual sem registro daquele ano. Pode ser mais de
 * uma quando a lista mistura anos (a de 2026 e a de 2027 do mesmo aluno).
 */
export function turmasDoAlunoNaLista(
  aluno: { classId: string; turmasPorAno: { classId: string; anoLetivo: number }[] },
  turmas: { id: string; year: number }[],
): string[] {
  const anosComRegistro = new Set(aluno.turmasPorAno.map((r) => r.anoLetivo));
  return turmas
    .filter(
      (t) =>
        aluno.turmasPorAno.some((r) => r.classId === t.id && r.anoLetivo === t.year) ||
        (aluno.classId === t.id && !anosComRegistro.has(t.year)),
    )
    .map((t) => t.id);
}

/**
 * Turma em que o aluno estava, quando a tela trabalha no contexto de uma turma (`classId`).
 * Sem turma (família, chamadas antigas): a turma atual. Com turma: ela precisa ser da escola e o
 * aluno precisa ter estudado nela; senão 404 (não dá para lançar nota de quem não era da turma).
 */
export async function turmaDoAlunoNoContexto(
  schoolId: string,
  aluno: { id: string; classId: string; class: TurmaResumo },
  classId: string | null | undefined,
): Promise<TurmaResumo> {
  if (!classId || classId === aluno.classId) return aluno.class;
  const vinculo = await prisma.alunoTurmaAno.findFirst({
    where: { studentId: aluno.id, classId, class: { schoolId } },
    select: { class: { select: { id: true, name: true, year: true } } },
  });
  if (!vinculo) throw new ErroDeUsuario("Este aluno não estudou nesta turma.", 404);
  return vinculo.class;
}

/**
 * Turma VIGENTE do aluno: a do ano letivo corrente (calendário de Brasília). Regra do Francis
 * (08/12/2026): a família vê só o ano atual; quem já foi passado para a turma de 2027 continua,
 * até 31/12/2026, na turma de 2026 para a família (mural, agenda, comunicados, frequência,
 * boletim, relatório, rotina, boletos) e, a partir de 1º/01/2027, só na de 2027. Os dados de
 * 2026 não passam para 2027: depois da virada ficam só com a escola.
 *
 * Só muda algo para quem está hoje em turma de ano FUTURO e tem turma registrada no ano corrente;
 * nos demais casos é a turma atual do cadastro.
 */
export async function turmasVigentes<T extends { id: string; classId: string; class: { name: string; year: number } | null }>(
  alunos: T[],
  ano: number = anoAtualNaEscola(),
): Promise<Map<string, TurmaResumo>> {
  const resultado = new Map<string, TurmaResumo>();
  const adiantados: string[] = [];
  for (const a of alunos) {
    if (!a.class) continue; // defensivo: sem turma, sem turma vigente
    resultado.set(a.id, { id: a.classId, name: a.class.name, year: a.class.year });
    if (a.class.year > ano) adiantados.push(a.id);
  }
  if (adiantados.length > 0) {
    const registros = await prisma.alunoTurmaAno.findMany({
      where: { studentId: { in: adiantados }, anoLetivo: ano },
      select: { studentId: true, class: { select: { id: true, name: true, year: true } } },
    });
    for (const r of registros) resultado.set(r.studentId, r.class);
  }
  return resultado;
}

/** Turma vigente de um aluno (ver `turmasVigentes`). */
export async function turmaVigente(aluno: { id: string; classId: string; class: { name: string; year: number } }): Promise<TurmaResumo> {
  return (await turmasVigentes([aluno])).get(aluno.id)!;
}

/** Ids das turmas em que o aluno estudou em anos anteriores (sem a atual). */
export async function turmasAnterioresDoAluno(studentId: string): Promise<string[]> {
  const registros = await prisma.alunoTurmaAno.findMany({ where: { studentId }, select: { classId: true } });
  return registros.map((r) => r.classId);
}
