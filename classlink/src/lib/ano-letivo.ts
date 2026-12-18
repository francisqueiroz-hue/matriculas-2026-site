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
