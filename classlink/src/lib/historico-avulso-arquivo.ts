import { z } from "zod";
import {
  normalizarNome,
  historicoAvulsoBackupSchema,
  modeloHistoricoSchema,
  type HistoricoAvulso,
  type ModeloHistorico,
} from "@/lib/historico-escolar";

/**
 * Backup do histórico escolar avulso, mesmo padrão do boletim avulso: a escola baixa no
 * próprio computador o que digitou (modelo, identificação, notas, estudos e observações) e
 * abre de novo depois para visualizar, corrigir ou gerar o PDF outra vez, sem redigitar.
 * Tudo acontece no navegador: o arquivo não passa pelo servidor nem fica no banco. A tela
 * que salva e abre o backup é só da direção e da coordenação, como o histórico avulso.
 */

export const FORMATO_ARQUIVO_HISTORICO_AVULSO = "classlink-historico-avulso";
export const VERSAO_ARQUIVO_HISTORICO_AVULSO = 1;
/** Um arquivo destes tem poucos KB; acima disso não é um backup salvo por esta tela. */
export const TAMANHO_MAXIMO_ARQUIVO_HISTORICO = 2 * 1024 * 1024;

const arquivoSchema = z.object({
  formato: z.literal(FORMATO_ARQUIVO_HISTORICO_AVULSO),
  versao: z.number().int(),
  salvoEm: z.string().max(40).optional(),
  modelo: modeloHistoricoSchema,
  historico: historicoAvulsoBackupSchema,
});

export type BackupHistoricoAvulso = { modelo: ModeloHistorico; historico: HistoricoAvulso; salvoEm: string | null };

/** Conteúdo do arquivo .json de backup que a escola guarda no computador. */
export function backupHistoricoParaArquivo(modelo: ModeloHistorico, historico: HistoricoAvulso, agora: Date = new Date()): string {
  return JSON.stringify(
    { formato: FORMATO_ARQUIVO_HISTORICO_AVULSO, versao: VERSAO_ARQUIVO_HISTORICO_AVULSO, salvoEm: agora.toISOString(), modelo, historico },
    null,
    2,
  );
}

/** Nome sugerido: historico-avulso-maria-teste-2026-12-08.json */
export function nomeDoBackupHistorico(historico: HistoricoAvulso, agora: Date = new Date()): string {
  const aluno = normalizarNome(historico.aluno.nome).replace(/\s+/g, "-");
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
  return `historico-avulso${aluno ? `-${aluno}` : ""}-${dia}.json`;
}

export type LeituraBackupHistorico = { ok: true; backup: BackupHistoricoAvulso } | { ok: false; erro: string };

/** Lê o backup salvo e confere formato, versão e a mesma estrutura exigida para gerar o PDF. */
export function lerBackupHistorico(texto: string): LeituraBackupHistorico {
  if (texto.length > TAMANHO_MAXIMO_ARQUIVO_HISTORICO) return { ok: false, erro: "Arquivo grande demais para um backup de histórico avulso salvo por esta tela." };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, erro: "Este arquivo não é um backup de histórico avulso salvo pelo app (formato inválido)." };
  }
  if (!bruto || typeof bruto !== "object" || (bruto as { formato?: unknown }).formato !== FORMATO_ARQUIVO_HISTORICO_AVULSO) {
    return { ok: false, erro: "Este arquivo não é um backup de histórico avulso salvo pelo app." };
  }
  const versao = (bruto as { versao?: unknown }).versao;
  if (typeof versao === "number" && versao > VERSAO_ARQUIVO_HISTORICO_AVULSO) {
    return { ok: false, erro: "Este arquivo foi salvo por uma versão mais nova do app. Recarregue a página e tente de novo." };
  }
  const p = arquivoSchema.safeParse(bruto);
  if (!p.success) return { ok: false, erro: "O arquivo está incompleto ou foi alterado fora do app e não pode ser aberto." };
  return { ok: true, backup: { modelo: p.data.modelo, historico: p.data.historico, salvoEm: p.data.salvoEm ?? null } };
}
