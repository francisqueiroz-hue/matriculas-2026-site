/** Conversas só são arquivadas após o encerramento do ano letivo (Francis, 18/12/2026).
 * Corte seguro: 1º de janeiro seguinte ao ano da última atividade — nunca apaga histórico. */
export function podeArquivarConversa(ultimaAtividade: Date, agora = new Date()): boolean {
  return agora.getTime() >= Date.UTC(ultimaAtividade.getUTCFullYear() + 1, 0, 1);
}
export function corteArquivamentoAutomatico(agora = new Date()): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), 0, 1));
}
