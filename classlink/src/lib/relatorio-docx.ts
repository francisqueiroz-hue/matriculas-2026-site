import { unzipSync } from "fflate";
import {
  CAMPOS_EXPERIENCIA,
  LIMITES_RELATORIO,
  ROTULO_SEMESTRE,
  normalizarParaComparar,
  type ChaveCampo,
  type ConteudoRelatorio,
  type Semestre,
} from "@/lib/relatorio-infantil";

/**
 * Importação do relatório individual a partir do arquivo do Word (.docx) que a professora já
 * escreve no modelo da escola (cabeçalho, eixos, apresentação, os 5 campos de experiência,
 * considerações finais e "Com carinho, Tia ...").
 *
 * Tudo acontece no aparelho de quem importa: o arquivo não é enviado ao servidor. O texto lido
 * só preenche a tela; nada é gravado até a pessoa conferir e clicar em Salvar (e o servidor
 * continua aplicando as mesmas regras do lançamento manual, inclusive a de texto repetido).
 *
 * Este arquivo não acessa o banco: é usado no navegador e nos testes.
 */

/** Tamanho máximo do arquivo .docx escolhido (o modelo da escola tem uns 120 KB). */
export const TAMANHO_MAXIMO_DOCX = 5 * 1024 * 1024;
/** Tamanho máximo do texto descompactado (proteção contra arquivo malformado). */
const TAMANHO_MAXIMO_XML = 10 * 1024 * 1024;

export const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class ErroImportacao extends Error {}

/** Confere o arquivo antes de ler: extensão .docx e tamanho. Devolve a frase do erro, ou null. */
export function problemaNoArquivo(arquivo: { name: string; size: number }): string | null {
  const nome = arquivo.name.toLowerCase();
  if (nome.endsWith(".doc")) return "Este arquivo é do Word antigo (.doc). Abra no Word, use Salvar como > Documento do Word (.docx) e importe de novo.";
  if (!nome.endsWith(".docx")) return "Escolha um arquivo do Word (.docx) com o relatório no modelo da escola.";
  if (arquivo.size === 0) return "O arquivo está vazio.";
  if (arquivo.size > TAMANHO_MAXIMO_DOCX) return "O arquivo passa de 5 MB. Tire imagens grandes do documento e tente de novo.";
  return null;
}

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodificarXml(t: string): string {
  return t.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (inteiro, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ENTIDADES[e.toLowerCase()] ?? inteiro;
  });
}

/**
 * Parágrafos do corpo do documento, na ordem em que aparecem (inclusive os de dentro de tabelas).
 * Quebra de linha dentro do parágrafo (Shift+Enter) vira "\n"; tabulação vira espaço.
 */
export function paragrafosDoXml(xml: string): string[] {
  const corpo = xml.match(/<w:body\b[^>]*>([\s\S]*)<\/w:body>/)?.[1] ?? xml;
  const saida: string[] = [];
  const reParagrafo = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  const rePeca = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)(?:\s[^>]*)?\/>/g;
  for (const [, dentro] of corpo.matchAll(reParagrafo)) {
    let texto = "";
    for (const peca of dentro.matchAll(rePeca)) {
      if (peca[1] !== undefined) texto += decodificarXml(peca[1]);
      else if (peca[2] === "tab") texto += " ";
      else texto += "\n";
    }
    const limpo = texto
      .split("\n")
      .map((l) => l.replace(/[\s ]+/g, " ").trim())
      .join("\n")
      .replace(/\n{2,}/g, "\n")
      .trim();
    if (limpo) saida.push(limpo);
  }
  return saida;
}

/** Abre o .docx (um .zip) e devolve os parágrafos do corpo. */
export function paragrafosDoDocx(bytes: Uint8Array): string[] {
  let arquivos: Record<string, Uint8Array>;
  try {
    arquivos = unzipSync(bytes, {
      filter: (f) => f.name === "word/document.xml" && f.originalSize <= TAMANHO_MAXIMO_XML,
    });
  } catch {
    throw new ErroImportacao("Não foi possível abrir o arquivo. Confira se é um documento do Word (.docx) e se não está protegido por senha.");
  }
  const xml = arquivos["word/document.xml"];
  if (!xml) throw new ErroImportacao("O arquivo não parece um documento do Word (.docx) válido.");
  const paragrafos = paragrafosDoXml(new TextDecoder("utf-8").decode(xml));
  if (paragrafos.length === 0) throw new ErroImportacao("O documento está vazio.");
  return paragrafos;
}

export interface RelatorioImportado {
  /** Nome escrito no arquivo (linha "NOME:"), para conferir com o aluno aberto na tela. */
  nome: string | null;
  /** Semestre da linha "Período avaliativo"; null se não estiver escrito. */
  semestre: Semestre | null;
  /** Só o que o arquivo trouxe: campo ausente não apaga o que já está na tela. */
  conteudo: Partial<Omit<ConteudoRelatorio, "campos">> & { campos: Partial<Record<ChaveCampo, string>> };
  /** Avisos para a pessoa conferir antes de salvar. */
  avisos: string[];
}

function semestreDoTexto(t: string): Semestre | null {
  const n = normalizarParaComparar(t);
  if (/\b(1|1o|primeiro)\s*semestre\b/.test(n) || /\b1\s*o\s*semestre\b/.test(n)) return 1;
  if (/\b(2|2o|segundo)\s*semestre\b/.test(n) || /\b2\s*o\s*semestre\b/.test(n)) return 2;
  return null;
}

function campoPeloTitulo(titulo: string): ChaveCampo | null {
  const n = normalizarParaComparar(titulo);
  if (!n) return null;
  const achado = CAMPOS_EXPERIENCIA.find(({ titulo: t }) => {
    const nt = normalizarParaComparar(t);
    return n === nt || n.startsWith(nt) || nt.startsWith(n);
  });
  return achado?.chave ?? null;
}

const juntar = (atual: string | undefined, novo: string) => (atual ? `${atual}\n${novo}` : novo);

/**
 * Lê os parágrafos no modelo da escola e separa nos campos do relatório. O que não for
 * reconhecido vira aviso (nunca é encaixado em outro campo por palpite).
 */
export function interpretarRelatorio(paragrafos: string[], ano?: number): RelatorioImportado {
  const conteudo: RelatorioImportado["conteudo"] = { campos: {} };
  const avisos: string[] = [];
  let nome: string | null = null;
  let semestre: Semestre | null = null;
  type Secao = "CABECALHO" | "EIXOS" | "INTRODUCAO" | ChaveCampo | "CONSIDERACOES" | "IGNORAR";
  let secao: Secao = "CABECALHO";
  let assinatura: string[] | null = null;

  for (const p of paragrafos) {
    if (assinatura) {
      assinatura.push(p);
      continue;
    }
    const linha = p.replace(/\s+/g, " ").trim();
    const n = normalizarParaComparar(linha);
    const antesDosCampos = secao === "CABECALHO" || secao === "EIXOS" || secao === "INTRODUCAO";

    if (n.startsWith("relatorio individual")) {
      if (/\bda aluna\b/.test(n)) conteudo.tratamento = "ALUNA";
      else if (/\bdo aluno\b/.test(n)) conteudo.tratamento = "ALUNO";
      continue;
    }

    let m: RegExpMatchArray | null;
    if (antesDosCampos) {
      if ((m = linha.match(/^ESCOLA\s*:\s*(.*)$/i))) {
        if (m[1]) conteudo.escola = m[1].trim();
        continue;
      }
      if ((m = linha.match(/^NOME\s*:\s*(.*)$/i))) {
        if (m[1]) nome = m[1].trim();
        continue;
      }
      if ((m = linha.match(/^PROFESSOR(?:\(A\)|A)?\s*:\s*(.*)$/i))) {
        if (m[1]) conteudo.professora = m[1].trim();
        continue;
      }
      if ((m = linha.match(/^S[ÉE]RIE\s*:\s*(.*?)(?:\s+TURNO\s*:\s*(.*))?$/i))) {
        if (m[1]) conteudo.serie = m[1].trim();
        if (m[2]) conteudo.turno = m[2].trim();
        continue;
      }
      if ((m = linha.match(/^TURNO\s*:\s*(.*)$/i))) {
        if (m[1]) conteudo.turno = m[1].trim();
        continue;
      }
      if ((m = linha.match(/^PER[ÍI]ODO AVALIATIVO\s*:?\s*(.*)$/i))) {
        semestre = semestreDoTexto(m[1]);
        if (!semestre) avisos.push(`Não deu para saber o semestre pela linha "${linha}".`);
        continue;
      }
      if ((m = linha.match(/^EIXOS ESTRUTURANTES AVALIADOS\s*:?\s*(.*)$/i))) {
        // O modelo repete os eixos (no cabeçalho e no corpo): fica uma vez só.
        if (m[1]) {
          conteudo.eixos = m[1].trim();
          secao = "INTRODUCAO";
        } else {
          secao = "EIXOS";
        }
        continue;
      }
    }

    if ((m = linha.match(/^CAMPOS? DE EXPERI[ÊE]NCIA\s*:?\s*(.*)$/i))) {
      const chave = campoPeloTitulo(m[1]);
      if (!chave) {
        avisos.push(`Campo de experiência não reconhecido no arquivo: "${m[1] || linha}". O texto dele não foi importado.`);
        secao = "IGNORAR";
      } else {
        if (conteudo.campos[chave]) avisos.push(`O campo "${CAMPOS_EXPERIENCIA.find((c) => c.chave === chave)!.titulo}" aparece duas vezes no arquivo; os textos foram juntados.`);
        secao = chave;
      }
      continue;
    }
    if (/^considera[cç][oõ]es finais\s*:?$/i.test(linha)) {
      secao = "CONSIDERACOES";
      continue;
    }
    if (/^com carinho\b/i.test(linha)) {
      assinatura = [p];
      continue;
    }

    if (secao === "EIXOS") {
      if (!conteudo.eixos || normalizarParaComparar(conteudo.eixos) !== n) conteudo.eixos = juntar(conteudo.eixos, p);
      secao = "INTRODUCAO";
    } else if (secao === "CABECALHO" || secao === "INTRODUCAO") {
      // Repetição dos eixos no corpo do modelo: não entra na apresentação.
      if (conteudo.eixos && normalizarParaComparar(conteudo.eixos) === n) continue;
      conteudo.introducao = juntar(conteudo.introducao, p);
    } else if (secao === "CONSIDERACOES") {
      conteudo.consideracoes = juntar(conteudo.consideracoes, p);
    } else if (secao !== "IGNORAR") {
      conteudo.campos[secao] = juntar(conteudo.campos[secao], p);
    }
  }
  if (assinatura) conteudo.assinatura = assinatura.join("\n");

  // O que faltou no arquivo.
  if (!nome) avisos.push('O arquivo não traz a linha "NOME:" do aluno.');
  if (!semestre && !avisos.some((a) => a.includes("semestre"))) avisos.push('O arquivo não traz a linha "Período avaliativo" com o semestre.');
  const faltando = CAMPOS_EXPERIENCIA.filter(({ chave }) => !conteudo.campos[chave]).map(({ titulo }) => titulo);
  if (faltando.length === CAMPOS_EXPERIENCIA.length && !conteudo.consideracoes) {
    throw new ErroImportacao('Não encontrei os campos do relatório no arquivo. Use o modelo da escola, com os títulos "Campo de Experiência: ..." e "Considerações Finais".');
  }
  if (faltando.length) avisos.push(`Campos sem texto no arquivo: ${faltando.join("; ")}.`);
  if (!conteudo.consideracoes) avisos.push("O arquivo não traz as Considerações finais.");
  if (!conteudo.assinatura) avisos.push('O arquivo não traz a assinatura ("Com carinho, ...").');

  // Textos acima do limite da tela: a pessoa encurta antes de salvar (nada é cortado em silêncio).
  const limites: [string, string | undefined, number][] = [
    ["Apresentação", conteudo.introducao, LIMITES_RELATORIO.introducao],
    ["Eixos estruturantes", conteudo.eixos, LIMITES_RELATORIO.eixos],
    ...CAMPOS_EXPERIENCIA.map(({ chave, titulo }) => [titulo, conteudo.campos[chave], LIMITES_RELATORIO.campo] as [string, string | undefined, number]),
    ["Considerações finais", conteudo.consideracoes, LIMITES_RELATORIO.consideracoes],
    ["Assinatura", conteudo.assinatura, LIMITES_RELATORIO.assinatura],
  ];
  for (const [rotulo, valor, max] of limites) {
    if (valor && valor.length > max) avisos.push(`"${rotulo}" tem ${valor.length} caracteres e o limite é ${max}. Encurte antes de salvar.`);
  }

  // Ano de "Nos encontramos em 2026!" num relatório de 2026: provável esquecimento do modelo.
  if (ano && conteudo.consideracoes) {
    for (const [trecho, a] of conteudo.consideracoes.matchAll(/(?:encontramos|vemos|reencontramos|voltamos)[^.!?\n]*?\b(20\d{2})\b/gi)) {
      if (Number(a) <= ano) avisos.push(`As considerações finais dizem "${trecho.trim()}". Confira o ano (o relatório é de ${ano}).`);
    }
  }

  return { nome, semestre, conteudo, avisos };
}

/** Lê o .docx inteiro: abre, separa e devolve o que foi encontrado. */
export function lerRelatorioDocx(bytes: Uint8Array, ano?: number): RelatorioImportado {
  return interpretarRelatorio(paragrafosDoDocx(bytes), ano);
}

/**
 * O nome do arquivo é o do aluno aberto? Todas as partes do nome do arquivo (com mais de 2
 * letras) precisam estar no nome do cadastro, a começar pelo primeiro nome. Diferença de
 * grafia ("Lizie" x "Lisie") não passa: a tela pergunta antes de importar.
 */
export function nomeConfere(nomeNoArquivo: string, nomeCadastro: string): boolean {
  const partes = (t: string) => normalizarParaComparar(t).split(" ").filter((p) => p.length > 2);
  const doArquivo = partes(nomeNoArquivo);
  const doCadastro = partes(nomeCadastro);
  if (!doArquivo.length || !doCadastro.length) return false;
  if (doArquivo[0] !== doCadastro[0]) return false;
  return doArquivo.every((p) => doCadastro.includes(p));
}

/** Junta o que veio do arquivo ao que está na tela: o arquivo manda onde trouxe texto. */
export function aplicarImportacao(atual: ConteudoRelatorio, importado: RelatorioImportado["conteudo"]): ConteudoRelatorio {
  const { campos, ...resto } = importado;
  const definidos = Object.fromEntries(Object.entries(resto).filter(([, v]) => v !== undefined && v !== ""));
  const camposDefinidos = Object.fromEntries(Object.entries(campos).filter(([, v]) => v));
  return { ...atual, ...definidos, campos: { ...atual.campos, ...camposDefinidos } };
}

/** Resumo de uma linha para a tela depois de importar. */
export function resumoImportacao(r: RelatorioImportado): string {
  const campos = CAMPOS_EXPERIENCIA.filter(({ chave }) => r.conteudo.campos[chave]).length;
  const partes = [`${campos} de ${CAMPOS_EXPERIENCIA.length} campos de experiência`];
  if (r.conteudo.consideracoes) partes.push("considerações finais");
  if (r.conteudo.assinatura) partes.push("assinatura");
  const sem = r.semestre ? ` (${ROTULO_SEMESTRE[r.semestre]})` : "";
  return `Lido do arquivo${sem}: ${partes.join(", ")}.`;
}
