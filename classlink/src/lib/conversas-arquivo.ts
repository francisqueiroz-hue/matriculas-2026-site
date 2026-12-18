/** Arquivamento automático na virada do ano; manual pela direção quando necessário,
 * sem esperar o ano virar (Francis, 18/12/2026). Nunca apaga histórico. */
export function podeArquivarConversa(ultimaAtividade: Date, agora = new Date()): boolean {
  return agora.getTime() >= Date.UTC(ultimaAtividade.getUTCFullYear() + 1, 0, 1);
}
export function corteArquivamentoAutomatico(agora = new Date()): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), 0, 1));
}

export function anoLetivoAtual(agora = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(agora));
}
