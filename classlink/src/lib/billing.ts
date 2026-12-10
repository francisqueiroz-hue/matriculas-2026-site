/**
 * Vencimento das mensalidades: padrão dia 05 de cada mês (regra geral, decisão da direção).
 * Aluno novo pode ter outro dia escolhido pela direção (Student.diaVencimento, 1–28); contratos
 * já configurados/assinados mantêm o dia 05 (Francis, 10/12/2026).
 */
export const DIA_VENCIMENTO_PADRAO = 5;

/** Dia de vencimento do aluno: o escolhido pela direção (1–28) ou o padrão da escola (05). */
export function diaVencimentoDoAluno(diaDoAluno: number | null | undefined, diaPadraoEscola?: number | null): number {
  const valido = (d: number | null | undefined): d is number => Number.isInteger(d) && (d as number) >= 1 && (d as number) <= 28;
  if (valido(diaDoAluno)) return diaDoAluno;
  if (valido(diaPadraoEscola)) return diaPadraoEscola;
  return DIA_VENCIMENTO_PADRAO;
}

/**
 * Primeiro boleto de quem entra no decorrer do mês: proporcional aos dias corridos restantes
 * do mês de entrada, incluindo o dia de entrada (ex.: entra 15/03 → 17/31 da mensalidade),
 * vencendo no próprio dia de entrada. Nos meses seguintes, mensalidade cheia nesse dia.
 * Arredonda para centavos.
 */
export function valorProporcionalPrimeiroMes(mensalidade: number, diaEntrada: number, mesReferencia: string): number {
  const ano = Number(mesReferencia.slice(0, 4));
  const mes = Number(mesReferencia.slice(5, 7));
  const diasDoMes = new Date(ano, mes, 0).getDate();
  const entrada = Math.min(Math.max(diaEntrada, 1), diasDoMes);
  const diasRestantes = diasDoMes - entrada + 1;
  return Math.round(((mensalidade * diasRestantes) / diasDoMes) * 100) / 100;
}

/**
 * Valor do boleto do mês: cheio, exceto no primeiro mês proporcional configurado pela direção
 * (Student.primeiroMesProporcional, "AAAA-MM"), em que vale o proporcional do dia de entrada
 * (= dia de vencimento escolhido).
 */
export function valorDoBoletoDoMes(input: {
  valorCheio: number;
  diaVencimento: number;
  primeiroMesProporcional: string | null | undefined;
  mesReferencia: string;
}): number {
  if (input.primeiroMesProporcional !== input.mesReferencia) return input.valorCheio;
  return valorProporcionalPrimeiroMes(input.valorCheio, input.diaVencimento, input.mesReferencia);
}

const FUSO_ESCOLA = "America/Sao_Paulo";

/**
 * "Agora", com os componentes de data/hora já no fuso horário do Brasil. Necessário porque
 * o servidor (Vercel) roda em UTC — perto da meia-noite em Brasília (21h–00h, que já é
 * 00h–03h UTC do dia seguinte), um `new Date()` puro reportaria o dia/mês errado via
 * `getDate()`/`getMonth()`. Usado como "hoje" na geração de boletos (dia do mês para
 * disparar a emissão, e mês de referência do boleto).
 */
export function agoraNoFusoDaEscola(): Date {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO_ESCOLA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date());

  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value);
  return new Date(valor("year"), valor("month") - 1, valor("day"), valor("hour"), valor("minute"), valor("second"));
}

/** Referência de mês no formato usado pelos boletos, ex: "2026-08". */
export function mesReferenciaAtual(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** Data de vencimento a partir de um dia do mês, avançando para o próximo mês se o dia já passou. */
export function calcularVencimento(diaVencimento: number, referencia = new Date()): Date {
  const ano = referencia.getFullYear();
  const mes = referencia.getMonth();
  const ultimoDiaDoMes = new Date(ano, mes + 1, 0).getDate();
  const dia = Math.min(diaVencimento, ultimoDiaDoMes);
  return new Date(ano, mes, dia, 12, 0, 0);
}

/** Boleto candidato ao ajuste automático de vencimento (campos mínimos do modelo Boleto). */
export interface BoletoParaAjusteVencimento {
  id: string;
  mesReferencia: string;
  vencimento: Date;
  status: string;
  codigoSolicitacao: string | null;
  nossoNumero: string | null;
  linhaDigitavel: string | null;
  pixCopiaCola: string | null;
  pagoEm: Date | null;
}

export interface AjusteVencimentosFuturos {
  /** Boletos que devem ter o vencimento recalculado para o novo dia, no mesmo mês de referência. */
  ajustes: { id: string; vencimento: Date }[];
  /**
   * Boletos futuros não emitidos em que o novo dia já passou no mês de referência: o
   * vencimento atual é mantido (nunca se gera vencimento no passado).
   */
  mantidosNovoDiaPassado: number;
  /**
   * Boletos futuros já emitidos no Banco Inter que ficaram com o dia antigo: o título no
   * banco tem a data antiga, então o ClassLink NÃO altera o vencimento (não há cancelamento
   * de cobrança implementado na integração). A direção trata manualmente (cancelar no Inter
   * e reemitir). Caso típico: família emitiu todos os boletos do ano de uma vez.
   */
  emitidosDiaAntigo: { id: string; mesReferencia: string; vencimento: Date }[];
}

const soData = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * Ajuste automático ao trocar o dia de vencimento do aluno (Francis, 10/12/2026): só boletos
 * com vencimento futuro, status PENDENTE e ainda NÃO emitidos no Banco Inter (nenhum campo de
 * emissão preenchido) têm o vencimento recalculado para o novo dia no mesmo mês de referência.
 * Emitidos, pagos, vencidos/passados, cancelados ou em erro não são tocados. Se o novo dia já
 * passou naquele mês, o vencimento atual fica como está e o boleto entra em
 * `mantidosNovoDiaPassado`. Novo dia igual ao vencimento atual não conta como ajuste.
 */
export function ajustarVencimentosFuturos(
  boletos: BoletoParaAjusteVencimento[],
  novoDia: number,
  hoje: Date,
): AjusteVencimentosFuturos {
  const ajustes: { id: string; vencimento: Date }[] = [];
  const emitidosDiaAntigo: { id: string; mesReferencia: string; vencimento: Date }[] = [];
  let mantidosNovoDiaPassado = 0;
  for (const b of boletos) {
    const naoEmitido = !b.codigoSolicitacao && !b.nossoNumero && !b.linhaDigitavel && !b.pixCopiaCola;
    if (b.status !== "PENDENTE" || b.pagoEm) continue;
    if (soData(b.vencimento) <= soData(hoje)) continue; // vencido ou vence hoje: não toca
    if (!naoEmitido) {
      // Já emitido no Inter: vencimento não se altera aqui; só reporta se ficou no dia antigo.
      if (b.vencimento.getDate() !== novoDia) {
        emitidosDiaAntigo.push({ id: b.id, mesReferencia: b.mesReferencia, vencimento: b.vencimento });
      }
      continue;
    }
    const ano = Number(b.mesReferencia.slice(0, 4));
    const mes = Number(b.mesReferencia.slice(5, 7)) - 1;
    if (!Number.isInteger(ano) || !(mes >= 0 && mes <= 11)) continue;
    const novoVencimento = calcularVencimento(novoDia, new Date(ano, mes, 1));
    if (soData(novoVencimento) === soData(b.vencimento)) continue;
    if (soData(novoVencimento) < soData(hoje)) {
      mantidosNovoDiaPassado++;
      continue;
    }
    ajustes.push({ id: b.id, vencimento: novoVencimento });
  }
  return { ajustes, mantidosNovoDiaPassado, emitidosDiaAntigo };
}

export function formatarDataISO(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Primeiro mês que o lançamento automático gera adiantado (decisão da direção, 27/11/2026):
 * dezembro/2026 é lançado pelo botão, como novembro; o 1º lançamento automático é em 28/12,
 * para janeiro/2027.
 */
export const PRIMEIRO_MES_LANCADO_ADIANTADO = "2027-01";

/**
 * Mês que o lançamento automático gera hoje. Até o dia do vencimento (05), o próprio mês; depois
 * dele, o mês seguinte (rodando no dia 28, lança o próximo mês com vencimento no dia 05, em vez
 * de um mês já vencido). Mês seguinte anterior a PRIMEIRO_MES_LANCADO_ADIANTADO: null (nada a
 * lançar automaticamente).
 */
export function mesDoLancamentoAutomatico(hoje: Date): string | null {
  if (hoje.getDate() <= DIA_VENCIMENTO_PADRAO) return mesReferenciaAtual(hoje);
  const seguinte = mesReferenciaAtual(new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1));
  return seguinte < PRIMEIRO_MES_LANCADO_ADIANTADO ? null : seguinte;
}
