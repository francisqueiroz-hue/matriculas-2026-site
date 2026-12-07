import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Trava de renovação (Francis, 07/12/2026): aluno que não quitar o contrato do ano
 * anterior não renova para o ano seguinte.
 *
 * "Quitado", no modelo atual, é a soma das duas obrigações registradas de cada ano
 * anterior ao ano de destino:
 * - se há contrato naquele ano, o contrato mais recente precisa estar COMPLETO
 *   (assinatura/conferência concluídas; AGUARDANDO_*, EM_CONFERENCIA e DEVOLVIDO
 *   ainda são pendência);
 * - não pode restar boleto daquele ano em aberto (PENDENTE, VENCIDO ou ERRO).
 * Boleto PAGO/CANCELADO está quitado. Ano anterior sem contrato e sem boleto não
 * bloqueia (aluno novo, ou ano que nunca passou pelo app). Anos anteriores a
 * "ano anterior" também contam: uma pendência antiga não some só porque o aluno
 * avançou de turma.
 */

export const CODIGO_CONTRATO_ANTERIOR_NAO_QUITADO = "CONTRATO_ANTERIOR_NAO_QUITADO";

export const STATUS_BOLETO_ABERTO = ["PENDENTE", "VENCIDO", "ERRO"] as const;

export interface ContratoAnterior {
  studentId: string;
  anoLetivo: number;
  status: string;
  createdAt: Date;
}

export interface BoletoAnterior {
  studentId: string;
  mesReferencia: string;
  status: string;
}

export interface PendenciaRenovacao {
  studentId: string;
  anoDestino: number;
  /** Anos anteriores com contrato não completo e/ou boleto em aberto. */
  anosPendentes: number[];
  contratoNaoCompleto: boolean;
  boletosAbertos: number;
}

export type ClientePendenciaRenovacao = PrismaClient | Prisma.TransactionClient;

/** Avalia a quitação dos anos anteriores a `anoDestino` a partir dos registros já lidos. */
export function avaliarPendenciaRenovacao(
  studentId: string,
  anoDestino: number,
  contratos: ContratoAnterior[],
  boletos: BoletoAnterior[],
): PendenciaRenovacao | null {
  if (!Number.isInteger(anoDestino)) return null;

  const anosPendentes = new Set<number>();

  // Mais de um contrato no mesmo ano: vale o mais recente (o anterior pode ter sido
  // substituído/devolvido e refeito). Empate de createdAt: o último da lista vence,
  // por isso a ordenação é estável e a leitura sobrescreve.
  const ultimoContratoPorAno = new Map<number, ContratoAnterior>();
  for (const contrato of contratos
    .filter((c) => c.studentId === studentId && c.anoLetivo < anoDestino)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    ultimoContratoPorAno.set(contrato.anoLetivo, contrato);
  }
  let contratoNaoCompleto = false;
  for (const [ano, contrato] of ultimoContratoPorAno) {
    if (contrato.status !== "COMPLETO") {
      contratoNaoCompleto = true;
      anosPendentes.add(ano);
    }
  }

  let boletosAbertos = 0;
  for (const boleto of boletos) {
    if (boleto.studentId !== studentId) continue;
    const ano = Number(boleto.mesReferencia.slice(0, 4));
    if (!Number.isInteger(ano) || ano >= anoDestino) continue;
    if (!(STATUS_BOLETO_ABERTO as readonly string[]).includes(boleto.status)) continue;
    boletosAbertos += 1;
    anosPendentes.add(ano);
  }

  if (anosPendentes.size === 0) return null;
  return {
    studentId,
    anoDestino,
    anosPendentes: [...anosPendentes].sort((a, b) => a - b),
    contratoNaoCompleto,
    boletosAbertos,
  };
}

/**
 * Pendências de renovação de vários alunos de uma vez (ano de destino pode variar por
 * aluno). Só entram no mapa os alunos bloqueados.
 */
export async function pendenciasRenovacao(
  cliente: ClientePendenciaRenovacao,
  schoolId: string,
  alunos: { studentId: string; anoDestino: number }[],
): Promise<Map<string, PendenciaRenovacao>> {
  const validos = alunos.filter((a) => Number.isInteger(a.anoDestino));
  const resultado = new Map<string, PendenciaRenovacao>();
  if (validos.length === 0) return resultado;

  const ids = [...new Set(validos.map((a) => a.studentId))];
  const maiorAnoDestino = Math.max(...validos.map((a) => a.anoDestino));
  const [contratos, boletos] = await Promise.all([
    cliente.contrato.findMany({
      where: { schoolId, studentId: { in: ids }, anoLetivo: { lt: maiorAnoDestino } },
      select: { studentId: true, anoLetivo: true, status: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    }),
    cliente.boleto.findMany({
      where: {
        schoolId,
        studentId: { in: ids },
        mesReferencia: { lt: `${maiorAnoDestino}-01` },
        status: { in: [...STATUS_BOLETO_ABERTO] },
      },
      select: { studentId: true, mesReferencia: true, status: true },
    }),
  ]);

  for (const aluno of validos) {
    const pendencia = avaliarPendenciaRenovacao(aluno.studentId, aluno.anoDestino, contratos, boletos);
    if (pendencia) resultado.set(aluno.studentId, pendencia);
  }
  return resultado;
}

/** Pendência de um aluno para renovar para `anoDestino`; null quando está quitado. */
export async function pendenciaRenovacaoAluno(
  cliente: ClientePendenciaRenovacao,
  schoolId: string,
  studentId: string,
  anoDestino: number,
): Promise<PendenciaRenovacao | null> {
  const pendencias = await pendenciasRenovacao(cliente, schoolId, [{ studentId, anoDestino }]);
  return pendencias.get(studentId) ?? null;
}

/** Mensagem única da trava, para família e equipe lerem a mesma regra. */
export function mensagemPendenciaRenovacao(nomeAluno: string | null | undefined, anoDestino: number): string {
  const quem = nomeAluno?.trim() ? ` de ${nomeAluno.trim()}` : "";
  return `A renovação${quem} para ${anoDestino} está bloqueada: é preciso quitar o contrato do ano anterior com a secretaria antes de renovar.`;
}
