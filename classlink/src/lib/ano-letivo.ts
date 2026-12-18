import { ErroDeUsuario } from "@/lib/erros";
import { anoAtualNaEscola } from "@/lib/relatorio-infantil";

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
 * Anos do seletor de arquivo da escola: do seguinte (preparo) até 2026, sem inventar
 * 2025/2024 arquivados vazios (Francis, 18/12/2026). Em dez/2026: [2027, 2026].
 */
export function anosDoSeletorArquivo(agora = new Date()): number[] {
  const atual = Math.max(anoLetivoCorrente(agora), PRIMEIRO_ANO_LETIVO);
  return Array.from({ length: atual + 1 - PRIMEIRO_ANO_LETIVO + 1 }, (_, i) => atual + 1 - i);
}

/** Anos vindos de dados (turmas/alunos) para seletor: só reais, de 2026 em diante. */
export function filtrarAnosReais(anos: Iterable<number>): number[] {
  return [...new Set([...anos].filter((a) => Number.isInteger(a) && a >= PRIMEIRO_ANO_LETIVO))].sort((a, b) => b - a);
}

/** Anos que a família pode ver: o corrente e o seguinte já preparado (rematrícula/volta às aulas). */
export function anosVisiveisFamilia(agora = new Date()): number[] {
  const ano = anoLetivoCorrente(agora);
  return [ano, ano + 1];
}

/**
 * Ano letivo de um conteúdo novo. Turma/aluno mandam (ano da turma); escola toda usa o ano
 * pedido ou o corrente. Ano passado não se publica: ele já está arquivado para a família.
 */
export function resolverAnoConteudo(pedido: number | undefined, anoDaTurma: number | null | undefined, agora = new Date()): number {
  const ano = anoDaTurma ?? pedido ?? anoLetivoCorrente(agora);
  if (ano < anoLetivoCorrente(agora)) {
    throw new ErroDeUsuario(`O ano letivo de ${ano} já está arquivado para as famílias. Publique no ano corrente ou no seguinte.`, 409);
  }
  if (ano > anoLetivoCorrente(agora) + 1) {
    throw new ErroDeUsuario("Só dá para preparar conteúdo do ano corrente ou do ano seguinte.", 400);
  }
  return ano;
}
