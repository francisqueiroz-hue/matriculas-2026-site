import { ErroDeUsuario } from "@/lib/erros";
import { anoAtualNaEscola, ultimoAnoLiberado, ULTIMO_ANO_LETIVO } from "@/lib/relatorio-infantil";

export { ultimoAnoLiberado, ULTIMO_ANO_LETIVO };

/**
 * Arquivo por ano letivo (Francis, 18/12/2026): comunicados, mural, mensagens e demais
 * acessos de 2026 arquivam para a família na virada; 2027 nasce limpo. A escola continua
 * consultando o histórico — arquivar nunca apaga.
 *
 * O ano do conteúdo é explícito (`anoLetivo` em Post/Comunicado/Enquete): item da escola
 * toda de 2027 pode ser preparado em dezembro de 2026 sem sumir em 01/01, e item de 2026
 * não reaparece em 2027. Turma/aluno: o ano é o da turma gravada no item.
 */
export function anoLetivoCorrente(agora = new Date()): number {
  return anoAtualNaEscola(agora);
}

/** Primeiro ano com dados reais no ClassLink; antes disso não existe arquivo para consultar. */
export const PRIMEIRO_ANO_LETIVO = 2026;

/**
 * Anos do seletor de arquivo da escola: do último liberado até 2026, sem inventar
 * 2025/2024 arquivados vazios (Francis, 18/12/2026) e sem 2028 (Francis, 01/01/2027).
 * Em dez/2026 e em jan/2027: [2027, 2026].
 */
export function anosDoSeletorArquivo(agora = new Date()): number[] {
  const topo = Math.max(ultimoAnoLiberado(agora), PRIMEIRO_ANO_LETIVO);
  return Array.from({ length: topo - PRIMEIRO_ANO_LETIVO + 1 }, (_, i) => topo - i);
}

/** Anos vindos de dados (turmas/alunos) para seletor: só reais, de 2026 até o último liberado. */
export function filtrarAnosReais(anos: Iterable<number>, agora = new Date()): number[] {
  const teto = ultimoAnoLiberado(agora);
  return [...new Set([...anos].filter((a) => Number.isInteger(a) && a >= PRIMEIRO_ANO_LETIVO && a <= teto))].sort(
    (a, b) => b - a,
  );
}

/**
 * Anos do seletor de conteúdo novo (mural/comunicado/enquete): o corrente e o seguinte já
 * liberado para preparo, mais anos de turma dentro desse intervalo, em ordem crescente.
 * Em jan/2027: só [2027] — 2028 não entra (Francis, 01/01/2027).
 */
export function anosDoSeletorConteudo(anosDeTurma: Iterable<number> = [], agora = new Date()): number[] {
  const atual = anoLetivoCorrente(agora);
  const teto = ultimoAnoLiberado(agora);
  return [...new Set([atual, teto, ...anosDeTurma])]
    .filter((a) => Number.isInteger(a) && a >= atual && a <= teto)
    .sort((a, b) => a - b);
}

/** Anos que a família pode ver: o corrente e o seguinte já liberado/preparado (rematrícula). */
export function anosVisiveisFamilia(agora = new Date()): number[] {
  const ano = anoLetivoCorrente(agora);
  const teto = ultimoAnoLiberado(agora);
  return ano >= teto ? [ano] : [ano, teto];
}

/**
 * Ano letivo de um conteúdo novo. Turma/aluno mandam (ano da turma); escola toda usa o ano
 * pedido ou o corrente. Ano passado não se publica: ele já está arquivado para a família.
 * Ano ainda não liberado (2028, Francis 01/01/2027) também não se publica/prepara.
 */
export function resolverAnoConteudo(pedido: number | undefined, anoDaTurma: number | null | undefined, agora = new Date()): number {
  const ano = anoDaTurma ?? pedido ?? anoLetivoCorrente(agora);
  if (ano < anoLetivoCorrente(agora)) {
    throw new ErroDeUsuario(`O ano letivo de ${ano} já está arquivado para as famílias. Publique no ano corrente ou no seguinte.`, 409);
  }
  if (ano > anoLetivoCorrente(agora) + 1) {
    throw new ErroDeUsuario("Só dá para preparar conteúdo do ano corrente ou do ano seguinte.", 400);
  }
  if (ano > ultimoAnoLiberado(agora)) {
    throw new ErroDeUsuario(`O ano letivo de ${ano} ainda não foi liberado no ClassLink.`, 400);
  }
  return ano;
}
