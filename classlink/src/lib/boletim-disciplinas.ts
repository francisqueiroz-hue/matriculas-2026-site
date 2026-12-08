/**
 * Disciplinas do boletim avulso alinhadas às do app (Francis, 08/12/2026): o avulso sai igual ao
 * boletim dos alunos matriculados, com os mesmos nomes e a mesma ordem de disciplinas (as
 * cadastradas em Notas, em ordem alfabética).
 *
 * Arquivos salvos antes disso usam outros nomes ("Língua Portuguesa" no lugar de "L. Portuguesa",
 * "Orientação Educ." no lugar de "Orient. Educ"). As notas desses arquivos não mudam: só a linha
 * passa a usar o nome do app e a ficar na posição do app.
 */

/** "Ed. Física" → ["ed", "fisica"]: sem acento, sem pontuação, minúsculas. */
export function palavrasDaDisciplina(nome: string): string[] {
  return nome
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((p) => p && p !== "de" && p !== "da" && p !== "do" && p !== "e");
}

/** Mesmo nome, ou cada palavra é abreviação da outra ("l" ~ "lingua", "orient" ~ "orientacao"). */
export function mesmaDisciplina(a: string, b: string): boolean {
  const pa = palavrasDaDisciplina(a);
  const pb = palavrasDaDisciplina(b);
  if (!pa.length || pa.length !== pb.length) return false;
  return pa.every((x, i) => x.startsWith(pb[i]) || pb[i].startsWith(x));
}

/**
 * Para cada disciplina do avulso, o índice da disciplina do app que ela é (ou null). Primeiro o
 * nome igual; depois a abreviação, só quando não houver dúvida (uma de cada lado).
 */
export function casarDisciplinas(doAvulso: string[], doApp: string[]): (number | null)[] {
  const chave = (n: string) => palavrasDaDisciplina(n).join(" ");
  const resultado: (number | null)[] = doAvulso.map(() => null);
  const usadas = new Set<number>();
  doAvulso.forEach((nome, i) => {
    const j = doApp.findIndex((app, k) => !usadas.has(k) && chave(app) === chave(nome) && chave(nome) !== "");
    if (j >= 0) {
      resultado[i] = j;
      usadas.add(j);
    }
  });
  doAvulso.forEach((nome, i) => {
    if (resultado[i] !== null) return;
    const candidatas = doApp.map((app, k) => k).filter((k) => !usadas.has(k) && mesmaDisciplina(nome, doApp[k]));
    if (candidatas.length !== 1) return;
    const outras = doAvulso.filter((n, x) => x !== i && resultado[x] === null && mesmaDisciplina(n, doApp[candidatas[0]]));
    if (outras.length) return;
    resultado[i] = candidatas[0];
    usadas.add(candidatas[0]);
  });
  return resultado;
}

export type Alinhamento = {
  /** Nomes na ordem do app; disciplinas que não existem no app vêm no fim, com o nome de antes. */
  disciplinas: string[];
  /** origem[k] = posição antiga da disciplina k (null = disciplina do app que o avulso não tinha). */
  origem: (number | null)[];
  /** Disciplinas do avulso que não existem no app (ficam no fim). */
  extras: string[];
  /** Disciplinas do app que o avulso não tinha (entram em branco). */
  incluidas: string[];
  /** Disciplinas que trocaram de nome: [antes, depois]. */
  renomeadas: [string, string][];
  /** Algo mudou (nome, ordem ou quantidade). */
  mudou: boolean;
};

/** Ordem e nomes do app para a lista de disciplinas do avulso. Sem disciplinas no app, nada muda. */
export function alinharDisciplinas(doAvulso: string[], doApp: string[]): Alinhamento {
  if (!doApp.length) {
    return { disciplinas: [...doAvulso], origem: doAvulso.map((_, i) => i), extras: [], incluidas: [], renomeadas: [], mudou: false };
  }
  const casamento = casarDisciplinas(doAvulso, doApp);
  const origem: (number | null)[] = doApp.map((_, k) => {
    const i = casamento.indexOf(k);
    return i >= 0 ? i : null;
  });
  const extrasIdx = doAvulso.map((_, i) => i).filter((i) => casamento[i] === null);
  const disciplinas = [...doApp, ...extrasIdx.map((i) => doAvulso[i])];
  const origemTotal = [...origem, ...extrasIdx];
  const renomeadas: [string, string][] = [];
  casamento.forEach((k, i) => {
    if (k !== null && doAvulso[i].trim() !== doApp[k]) renomeadas.push([doAvulso[i], doApp[k]]);
  });
  const mudou = disciplinas.length !== doAvulso.length || origemTotal.some((o, k) => o !== k) || renomeadas.length > 0;
  return {
    disciplinas,
    origem: origemTotal,
    extras: extrasIdx.map((i) => doAvulso[i]),
    incluidas: doApp.filter((_, k) => origem[k] === null),
    renomeadas,
    mudou,
  };
}

/** Reordena uma lista (notas de um aluno, "aprovado na prova final"...) pela nova ordem. */
export function reordenar<T>(lista: T[] | undefined, origem: (number | null)[], vazio: () => T): T[] {
  return origem.map((o) => (o === null || !lista || lista[o] === undefined ? vazio() : lista[o]));
}
