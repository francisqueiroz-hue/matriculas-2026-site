// Regras do módulo de contratos de matrícula. Arquivo sem dependências de servidor:
// é usado tanto pelas rotas de API quanto pelas telas (validação antes do envio).

export type ContratoStatus = "AGUARDANDO_ASSINATURA" | "EM_CONFERENCIA" | "AGUARDANDO_ORIGINAL" | "COMPLETO" | "DEVOLVIDO" | "CANCELADO";
export type ContratoMetodo = "GOVBR" | "MANUSCRITA";
export type ContratoAcao = "PREENCHER_DADOS" | "ENVIAR_ASSINADO" | "APROVAR" | "DEVOLVER" | "ORIGINAL_RECEBIDO" | "REABRIR" | "CANCELAR" | "REATIVAR";

/**
 * Até 4 MB o PDF passa pela função do app (abaixo do teto de 4,5 MB por requisição das
 * funções da Vercel) e fica no banco. Acima disso, o contrato assinado da família vai direto
 * do navegador para o armazenamento privado (Vercel Blob), até CONTRATO_MAX_BYTES —
 * contratos digitalizados à mão, com várias páginas, costumam passar de 4 MB.
 */
export const CONTRATO_LIMITE_ENVIO_SERVIDOR = 4 * 1024 * 1024;
export const CONTRATO_MAX_BYTES = 20 * 1024 * 1024;

/** "4 MB", "20 MB" — para as mensagens de limite. */
export function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1024 / 1024)} MB`;
}

/** Assinador gratuito do governo federal (assinatura eletrônica avançada, Lei 14.063/2020). */
export const LINK_ASSINADOR_GOVBR = "https://assinador.iti.br";
/** Verificador oficial do ITI: confere a assinatura gov.br de um PDF. */
export const LINK_VALIDAR_ITI = "https://validar.iti.gov.br";

export const STATUS_CONTRATO_LABEL: Record<ContratoStatus, string> = {
  AGUARDANDO_ASSINATURA: "Aguardando assinatura",
  EM_CONFERENCIA: "Em conferência",
  AGUARDANDO_ORIGINAL: "Aguardando via original",
  COMPLETO: "Completo",
  DEVOLVIDO: "Devolvido para correção",
  CANCELADO: "Cancelado — não irá se rematricular",
};

export const METODO_LABEL: Record<ContratoMetodo, string> = {
  GOVBR: "Assinatura gov.br",
  MANUSCRITA: "Assinatura à mão (digitalizada)",
};

export class ContratoErro extends Error {}

const TRANSICOES: Record<Exclude<ContratoAcao, "APROVAR" | "REATIVAR">, { de: ContratoStatus[]; para: ContratoStatus }> = {
  // Contrato do modelo do app: a família confere os dados e o app gera o PDF. Pode corrigir
  // os dados (gerando um PDF novo) enquanto ainda não enviou o contrato assinado.
  PREENCHER_DADOS: { de: ["AGUARDANDO_ASSINATURA", "DEVOLVIDO"], para: "AGUARDANDO_ASSINATURA" },
  ENVIAR_ASSINADO: { de: ["AGUARDANDO_ASSINATURA", "DEVOLVIDO"], para: "EM_CONFERENCIA" },
  DEVOLVER: { de: ["EM_CONFERENCIA"], para: "DEVOLVIDO" },
  ORIGINAL_RECEBIDO: { de: ["AGUARDANDO_ORIGINAL"], para: "COMPLETO" },
  // Contrato aprovado por engano (ex.: arquivo sem assinatura): a escola reabre e devolve à
  // família com o motivo. O histórico e os arquivos anteriores continuam guardados.
  REABRIR: { de: ["COMPLETO", "AGUARDANDO_ORIGINAL"], para: "DEVOLVIDO" },
  // Só antes de a família enviar o assinado. Contrato em conferência/completo é prova e
  // não se cancela por este botão; nada é apagado.
  CANCELAR: { de: ["AGUARDANDO_ASSINATURA", "DEVOLVIDO"], para: "CANCELADO" },
};

const MENSAGEM_TRANSICAO_INVALIDA: Record<ContratoAcao, string> = {
  PREENCHER_DADOS: "Os dados deste contrato não podem mais ser alterados — o contrato assinado já foi enviado.",
  ENVIAR_ASSINADO: "Este contrato não está aguardando envio da família.",
  APROVAR: "Só é possível aprovar um contrato que está em conferência.",
  DEVOLVER: "Só é possível devolver um contrato que está em conferência.",
  ORIGINAL_RECEBIDO: "Este contrato não está aguardando a via original.",
  REABRIR: "Só é possível reabrir um contrato já aprovado.",
  CANCELAR: "Só é possível cancelar o envio de contrato aguardando a família. Contrato já enviado/assinado não é cancelado por aqui.",
  REATIVAR: "Só é possível reativar um contrato cancelado.",
};

export function podeEnviarAssinado(status: ContratoStatus): boolean {
  return TRANSICOES.ENVIAR_ASSINADO.de.includes(status);
}

/**
 * Próximo status do contrato para uma ação. Assinatura gov.br aprovada já fica completa;
 * assinatura à mão aprovada ainda depende da via original em papel na secretaria (sem ela,
 * a escola só tem uma cópia digitalizada — prova mais fraca numa eventual cobrança).
 */
export function proximoStatus(
  status: ContratoStatus,
  acao: ContratoAcao,
  metodo?: ContratoMetodo | null,
  statusAntesCancelamento?: ContratoStatus | null,
): ContratoStatus {
  if (status === "CANCELADO" && acao !== "REATIVAR") {
    throw new ContratoErro("Este contrato foi cancelado pela escola porque o aluno não irá se rematricular. Ele não pode ser preenchido, assinado nem reenviado.");
  }
  if (acao === "REATIVAR") {
    if (status !== "CANCELADO") throw new ContratoErro(MENSAGEM_TRANSICAO_INVALIDA.REATIVAR);
    return statusAntesCancelamento === "DEVOLVIDO" ? "DEVOLVIDO" : "AGUARDANDO_ASSINATURA";
  }
  if (acao === "APROVAR") {
    if (status !== "EM_CONFERENCIA") throw new ContratoErro(MENSAGEM_TRANSICAO_INVALIDA.APROVAR);
    if (!metodo) throw new ContratoErro("O envio não informa como o contrato foi assinado.");
    return metodo === "GOVBR" ? "COMPLETO" : "AGUARDANDO_ORIGINAL";
  }
  const regra = TRANSICOES[acao];
  if (!regra.de.includes(status)) throw new ContratoErro(MENSAGEM_TRANSICAO_INVALIDA[acao]);
  return regra.para;
}

/**
 * Renovação assinada fora do app (papel na secretaria, PDF do gov.br recebido por WhatsApp ou
 * e-mail): a direção anexa o documento e confirma, em qualquer situação do contrato. Os arquivos
 * anteriores (da família ou da escola) continuam guardados no histórico.
 *
 * Em contrato já completo e com PDF assinado guardado, anexar é uma SUBSTITUIÇÃO (ex.: foi
 * aprovado um arquivo sem assinatura): exige motivo, que fica no histórico.
 */
export function ehSubstituicaoDeAssinado(status: ContratoStatus, temAssinado: boolean): boolean {
  return status === "COMPLETO" && temAssinado;
}

export const MOTIVO_SUBSTITUICAO_MIN = 5;

/** Recusa ao aprovar envio "gov.br" cujo PDF não tem assinatura digital (a tela pede confirmação). */
export const ERRO_SEM_ASSINATURA_DIGITAL =
  "Nenhuma assinatura digital encontrada no PDF enviado, mas a família marcou gov.br. Confira antes de aprovar.";

/**
 * Status depois da confirmação pela direção: gov.br já fica completo; assinatura à mão fica
 * completa só se a via original em papel já está arquivada na escola.
 */
export function statusAposConfirmacaoEscola(metodo: ContratoMetodo, originalNaEscola: boolean): ContratoStatus {
  return metodo === "MANUSCRITA" && !originalNaEscola ? "AGUARDANDO_ORIGINAL" : "COMPLETO";
}

/**
 * Confirmação SEM o PDF (assinado em papel, PDF digitalizado anexado depois): só para contrato
 * que ainda espera a família (ou renovação nova, `status` null), só assinatura à mão e só com a
 * via original já arquivada na escola — sem PDF e sem papel não haveria prova nenhuma.
 * Devolve a mensagem de recusa, ou null quando pode.
 */
export function recusaConfirmacaoSemPdf(
  status: ContratoStatus | null,
  metodo: ContratoMetodo,
  originalNaEscola: boolean,
): string | null {
  if (status && status !== "AGUARDANDO_ASSINATURA" && status !== "DEVOLVIDO") {
    return status === "CANCELADO"
      ? "Este contrato foi cancelado porque o aluno não irá se rematricular. Reative o envio antes de confirmar uma renovação."
      : status === "EM_CONFERENCIA"
      ? "A família já enviou o contrato assinado: confira e aprove o envio dela, ou anexe o PDF."
      : "Este contrato já foi assinado. Para guardar o PDF, anexe o arquivo.";
  }
  if (metodo !== "MANUSCRITA") return "Sem anexar o PDF, só dá para confirmar contrato assinado à mão, em papel.";
  if (!originalNaEscola) return "Sem anexar o PDF, a via original assinada em papel precisa estar arquivada na escola.";
  return null;
}

const UUID_PDF = "[0-9a-f-]{36}\\.pdf";

/**
 * Caminho do PDF que a direção envia direto ao armazenamento ao confirmar uma renovação:
 * classlink/<escola>/contratos/renovacao/<aluno>/<uuid>.pdf. Devolve o id do aluno, ou null
 * quando o caminho não segue o formato (ou é de outra escola).
 */
export function alunoDoCaminhoRenovacao(caminho: string, escolaId: string): string | null {
  if (!escolaId || escolaId.replace(/[^A-Za-z0-9_-]/g, "") !== escolaId) return null;
  const m = new RegExp(`^classlink/${escolaId}/contratos/renovacao/([A-Za-z0-9_-]+)/${UUID_PDF}$`).exec(caminho);
  return m ? m[1] : null;
}

/** "2026-11-04" → "04/11/2026" (data informada pela direção, sem fuso). */
export function dataIsoParaBr(iso: string): string {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

export function podeCancelarEnvioContrato(status: ContratoStatus): boolean {
  return status === "AGUARDANDO_ASSINATURA" || status === "DEVOLVIDO";
}

/** Excluir só é permitido antes de qualquer envio da família — depois disso o histórico é prova. */
export function podeExcluirContrato(status: ContratoStatus, totalEnviosFamilia: number): boolean {
  return status === "AGUARDANDO_ASSINATURA" && totalEnviosFamilia === 0;
}

/**
 * Confere tamanho e assinatura de bytes do PDF ("%PDF-" nos primeiros 1024 bytes, como
 * permite a especificação). Não confia no tipo informado pelo navegador.
 */
export function validarPdf(bytes: Uint8Array, maxBytes = CONTRATO_MAX_BYTES): void {
  if (bytes.byteLength === 0) throw new ContratoErro("O arquivo está vazio.");
  if (bytes.byteLength > maxBytes) throw new ContratoErro(mensagemArquivoGrande(maxBytes));
  const inicio = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!inicio.includes("%PDF-")) {
    throw new ContratoErro("O arquivo não é um PDF. Envie o contrato em PDF (fotos precisam ser convertidas em PDF).");
  }
}

export function mensagemArquivoGrande(maxBytes = CONTRATO_MAX_BYTES): string {
  return `O arquivo passa de ${megabytes(maxBytes)}. Digitalize em resolução menor (150 dpi, preto e branco) ou gere o PDF novamente.`;
}

/**
 * Caminho do contrato assinado enviado direto ao armazenamento:
 * classlink/<escola>/contratos/<contrato>/<uuid>.pdf — o servidor só autoriza esse formato.
 */
export function caminhoContratoValido(caminho: string, escolaId: string, contratoId: string): boolean {
  const limpo = (v: string) => v.replace(/[^A-Za-z0-9_-]/g, "");
  if (!escolaId || !contratoId || limpo(escolaId) !== escolaId || limpo(contratoId) !== contratoId) return false;
  return new RegExp(`^classlink/${escolaId}/contratos/${contratoId}/[0-9a-f-]{36}\\.pdf$`).test(caminho);
}

/** Nome de arquivo seguro para o cabeçalho Content-Disposition: sem caminho, aspas ou quebras de linha. */
/**
 * Texto que acompanha o PDF quando a secretaria envia o contrato direto à família (WhatsApp,
 * e-mail), para quem não conseguiu baixar pelo app.
 */
export function textoEnvioPdf(aluno: string): string {
  const nome = aluno.trim().split(/\s+/)[0] || "seu filho(a)";
  return `Segue o contrato de matrícula de ${nome} em PDF. Dá para assinar grátis pelo gov.br (${LINK_ASSINADOR_GOVBR}) ou à mão. Depois, envie o PDF assinado pelo ClassLink, no menu Contratos, ou responda por aqui.`;
}

export function nomeArquivoPdfSeguro(nome: string): string {
  const base = nome.split(/[\\/]/).pop() ?? "";
  let limpo = base
    .replace(/[\r\n"]/g, " ")
    .replace(/[^\p{L}\p{N} ._()-]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!limpo || limpo === ".pdf") limpo = "contrato";
  if (!limpo.toLowerCase().endsWith(".pdf")) limpo = `${limpo}.pdf`;
  if (limpo.length > 120) limpo = `${limpo.slice(0, 116).trim()}.pdf`;
  return limpo;
}

/** "08/10/2026 às 10:42" — sem segundos, no fuso de quem está vendo. */
export function formatarDataHora(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const data = d.toLocaleDateString("pt-BR");
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${data} às ${hora}`;
}
