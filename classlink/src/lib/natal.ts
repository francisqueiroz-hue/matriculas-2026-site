/**
 * Decoração de Natal das logos (gorro sobre a logo).
 *
 * Fica ativa só em dezembro, pela data de Brasília (America/Sao_Paulo), e some
 * sozinha em 1º de janeiro, sem novo deploy: a data é lida no aparelho de quem
 * abre a página, a cada carregamento. Os arquivos das logos não são alterados,
 * e os PDFs (boletim, histórico, contrato) continuam sem o gorro.
 */
export const FUSO_ESCOLA = "America/Sao_Paulo";

/** Mês (1–12) da data informada no fuso da escola. */
export function mesNoFusoDaEscola(data: Date = new Date()): number {
  const mes = new Intl.DateTimeFormat("en-US", { timeZone: FUSO_ESCOLA, month: "numeric" }).format(data);
  return Number(mes);
}

/** `true` de 01/12 00:00 a 31/12 23:59:59 no horário de Brasília. */
export function ehEpocaDeNatal(data: Date = new Date()): boolean {
  return mesNoFusoDaEscola(data) === 12;
}
