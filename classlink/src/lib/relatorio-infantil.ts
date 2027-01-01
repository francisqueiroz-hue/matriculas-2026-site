import { z } from "zod";
import "@/lib/zod-sem-eval";
import { etapaPelaTurma } from "@/lib/contrato-modelo/tipos";
import { ErroDeUsuario } from "@/lib/erros";

/**
 * Relatório individual da Educação Infantil, no modelo que a escola já usa (relatório da
 * Valentina, 2º semestre): cabeçalho (escola, nome, professora, série, turno, período e eixos),
 * apresentação, os 5 campos de experiência da BNCC e as considerações finais, com a assinatura.
 *
 * Regras (Francis, 04/12/2026):
 * - só Educação Infantil (no Fundamental I continua a aba Notas);
 * - a professora escreve fora do app; a direção ou a coordenação corrige e lança, um aluno por
 *   vez (não existe lançamento em grupo, e texto igual ao de outro aluno é recusado);
 * - a família vê e baixa o PDF só do próprio filho, e só depois de liberado (LGPD).
 *
 * Este arquivo não acessa o banco: é usado também no navegador.
 */

export const SEMESTRES = [1, 2] as const;
export type Semestre = (typeof SEMESTRES)[number];
export const ROTULO_SEMESTRE: Record<Semestre, string> = { 1: "1º semestre", 2: "2º semestre" };

export const CAMPOS_EXPERIENCIA = [
  { chave: "euOutroNos", titulo: "O eu, o outro e o nós" },
  { chave: "corpoGestos", titulo: "Corpo, gestos e movimentos" },
  { chave: "tracosSons", titulo: "Traços, sons, cores e formas" },
  { chave: "escutaFala", titulo: "Escuta, fala, pensamento e imaginação" },
  { chave: "espacosTempos", titulo: "Espaços, tempos, quantidades, relações e transformações" },
] as const;
export type ChaveCampo = (typeof CAMPOS_EXPERIENCIA)[number]["chave"];

export const EIXOS_PADRAO = "Convivência e participação, Brincadeiras, Autoconhecimento, Exploração, Expressão.";
export const NOME_ESCOLA_PADRAO = "Espaço Kids";

export const LIMITES_RELATORIO = {
  cabecalho: 120,
  eixos: 400,
  introducao: 2000,
  campo: 4000,
  consideracoes: 8000,
  assinatura: 200,
} as const;

/** Texto igual ao de outro aluno só é recusado a partir deste tamanho (frases curtas podem coincidir). */
export const MINIMO_PARA_COMPARAR = 60;

const texto = (max: number) =>
  z
    .string()
    .max(max, `Use no máximo ${max} caracteres`)
    .transform((t) => t.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim())
    .default("");

/** Um aluno por vez: o corpo não aceita listas de alunos nem campos desconhecidos (`strict`). */
export const conteudoRelatorioSchema = z
  .object({
    tratamento: z.enum(["ALUNA", "ALUNO"]).default("ALUNO"),
    escola: texto(LIMITES_RELATORIO.cabecalho),
    professora: texto(LIMITES_RELATORIO.cabecalho),
    serie: texto(LIMITES_RELATORIO.cabecalho),
    turno: texto(40),
    eixos: texto(LIMITES_RELATORIO.eixos),
    introducao: texto(LIMITES_RELATORIO.introducao),
    campos: z
      .object({
        euOutroNos: texto(LIMITES_RELATORIO.campo),
        corpoGestos: texto(LIMITES_RELATORIO.campo),
        tracosSons: texto(LIMITES_RELATORIO.campo),
        escutaFala: texto(LIMITES_RELATORIO.campo),
        espacosTempos: texto(LIMITES_RELATORIO.campo),
      })
      .strict(),
    consideracoes: texto(LIMITES_RELATORIO.consideracoes),
    assinatura: texto(LIMITES_RELATORIO.assinatura),
  })
  .strict();
export type ConteudoRelatorio = z.infer<typeof conteudoRelatorioSchema>;

export const salvarRelatorioSchema = z
  .object({
    ano: z.number().int(),
    semestre: z.union([z.literal(1), z.literal(2)]),
    conteudo: conteudoRelatorioSchema,
  })
  .strict();

export const acaoRelatorioSchema = z
  .object({
    ano: z.number().int(),
    semestre: z.union([z.literal(1), z.literal(2)]),
    acao: z.enum(["LIBERAR", "RECOLHER"]),
  })
  .strict();

export interface RelatorioSalvo {
  ano: number;
  semestre: Semestre;
  conteudo: ConteudoRelatorio;
  lancadoPorNome: string;
  liberadoEm: string | null;
  liberadoPorNome: string | null;
  atualizadoEm: string;
}

/** Relatório é só da Educação Infantil (turmas que não são "Nº Ano"). */
export function turmaDaEducacaoInfantil(turma: string | null | undefined): boolean {
  return Boolean(turma) && etapaPelaTurma(turma!) === "EI";
}

/** Notas e boletim são só do Fundamental I (turmas "Nº Ano"). */
export function turmaDoFundamentalI(turma: string | null | undefined): boolean {
  return Boolean(turma) && etapaPelaTurma(turma!) === "EF1";
}

export const MENSAGEM_SO_INFANTIL = "O relatório individual é só para alunos da Educação Infantil. No Fundamental I, use a aba Notas.";
export const MENSAGEM_NOTAS_SO_FUNDAMENTAL = "Notas e boletim são só do Fundamental I. Na Educação Infantil, use o Relatório individual.";

/**
 * Último ano letivo liberado para preparo/seletores (Francis, 01/01/2027): 2028 ainda não
 * entra em nenhum local — ficam só 2027 e 2026 arquivado. Para preparar o ano seguinte no
 * fim de 2027 (rematrícula 2028), subir este teto com aprovação da direção. O ano corrente
 * sempre entra quando ele chega, mesmo se o teto não tiver sido subido. Fica aqui (e é
 * reexportado por ano-letivo.ts) para relatório e demais seletores usarem o mesmo teto
 * sem import circular.
 */
export const ULTIMO_ANO_LETIVO = 2027;

/** Teto efetivo hoje: o seguinte só aparece se já estiver liberado (ou se já for o corrente). */
export function ultimoAnoLiberado(agora: Date = new Date()): number {
  const atual = anoAtualNaEscola(agora);
  return Math.max(atual, Math.min(atual + 1, ULTIMO_ANO_LETIVO));
}

/** Ano no fuso da escola. */
export function anoAtualNaEscola(agora: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric" }).format(agora));
}

/** Semestre corrente no fuso da escola (julho em diante = 2º). */
export function semestreAtualNaEscola(agora: Date = new Date()): Semestre {
  const mes = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", month: "numeric" }).format(agora));
  return mes >= 7 ? 2 : 1;
}

/**
 * Escrita da escola (lançar, editar, liberar, recolher, excluir) é permitida até o ano
 * seguinte já liberado (Francis, 08/12/2026; 2028 fora até nova liberação, 01/01/2027).
 * Ano anterior com relatório lançado continua editável pela
 * escola, para completar informação que faltou, visualizar e baixar; a rota só não cria
 * relatório em ano anterior vazio. A família, porém, perde o acesso ao ano anterior, mesmo
 * com o aluno matriculado (quem não baixou, não baixa mais).
 */
export function anoPermitido(ano: number, agora: Date = new Date()): boolean {
  return Number.isInteger(ano) && ano <= ultimoAnoLiberado(agora);
}

/** Ano anterior ao corrente (a escola pode consultar, completar, editar e baixar). */
export function anoAnterior(ano: number, agora: Date = new Date()): boolean {
  return ano < anoAtualNaEscola(agora);
}

/**
 * Anos do seletor da equipe: o corrente e o seguinte já liberado; ano anterior só aparece se
 * houver relatório lançado nele (para a escola consultar, completar, editar e baixar).
 * Dez/2026: 2026 e 2027, sem 2025 (não há relatório de 2025). Jan/2027, havendo relatório
 * de 2026: 2026 arquivado e 2027 — 2028 não entra (Francis, 01/01/2027).
 */
export function anosDoSeletorRelatorio(anosComRelatorio: number[], agora: Date = new Date()): number[] {
  const atual = anoAtualNaEscola(agora);
  const anteriores = anosComRelatorio.filter((a) => Number.isInteger(a) && a >= 2026 && a < atual);
  return [...new Set([...anteriores, atual, ultimoAnoLiberado(agora)])].sort((a, b) => a - b);
}

/**
 * Único ano de relatório que a família pode ver/baixar: o ano corrente do calendário, sem
 * depender do ano da turma atual do aluno (Francis, 08/12/2026). Até 31/12/2026 a família vê o
 * relatório liberado de 2026, inclusive de aluno já passado para turma de 2027 — a liberação só
 * ocorre após a reunião de pais, pela direção/coordenação, e a família baixa ou imprime, sem
 * editar. Virado o ano, o relatório do ano anterior fica só com a escola, mesmo com o aluno
 * matriculado ou ainda apontando para turma do ano anterior.
 */
export function anoRelatorioDaFamilia(agora: Date = new Date()): number {
  return anoAtualNaEscola(agora);
}

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? nome;
}

/** Apresentação do modelo da escola, já com o primeiro nome da criança. */
export function introducaoPadrao(nomeAluno: string): string {
  return `O presente relatório tem como objetivo descrever, à luz dos Campos de Experiência da BNCC, o percurso de ${primeiroNome(nomeAluno)} neste semestre, acolhendo e reconhecendo suas conquistas e sua evolução, sempre com respeito ao seu tempo e ao seu ritmo de aprendizagem.`;
}

/** Ponto de partida da tela para um aluno sem relatório no semestre. */
export function conteudoInicial(aluno: { name: string; turma: string | null }, professora = ""): ConteudoRelatorio {
  return {
    tratamento: "ALUNO",
    escola: NOME_ESCOLA_PADRAO,
    professora,
    serie: aluno.turma ?? "",
    turno: "",
    eixos: EIXOS_PADRAO,
    introducao: introducaoPadrao(aluno.name),
    campos: { euOutroNos: "", corpoGestos: "", tracosSons: "", escutaFala: "", espacosTempos: "" },
    consideracoes: "",
    assinatura: professora ? `Com carinho,\n${professora}` : "",
  };
}

/** Algo além do cabeçalho foi escrito? (salvar só o cabeçalho é recusado) */
export function relatorioTemTexto(c: ConteudoRelatorio): boolean {
  return CAMPOS_EXPERIENCIA.some(({ chave }) => c.campos[chave]) || Boolean(c.consideracoes);
}

/** O que falta para liberar à família (lista vazia = pode liberar). */
export function pendenciasParaLiberar(c: ConteudoRelatorio): string[] {
  const faltas: string[] = [];
  if (!c.professora) faltas.push("Professor(a)");
  if (!c.serie) faltas.push("Série");
  for (const { chave, titulo } of CAMPOS_EXPERIENCIA) if (!c.campos[chave]) faltas.push(`Campo de Experiência: ${titulo}`);
  if (!c.consideracoes) faltas.push("Considerações finais");
  return faltas;
}

/** Normaliza para comparar textos (maiúsculas, espaços e pontuação não contam). */
export function normalizarParaComparar(t: string): string {
  return t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Trechos deste relatório iguais aos de outro aluno no mesmo semestre (copiar e colar o mesmo
 * texto para a turma é lançamento em grupo). Compara cada campo e as considerações, com o nome
 * de cada criança trocado por um marcador, para "Valentina participa..." x "Lia participa..."
 * também contar como cópia.
 */
export function trechosRepetidos(
  atual: { nome: string; conteudo: ConteudoRelatorio },
  outro: { nome: string; conteudo: ConteudoRelatorio },
): string[] {
  const semNome = (t: string, nome: string) => {
    let s = normalizarParaComparar(t);
    for (const parte of normalizarParaComparar(nome).split(" ").filter((p) => p.length > 2)) {
      s = s.replace(new RegExp(`\\b${parte}\\b`, "g"), "#");
    }
    // "Maria Clara" e "Bento" viram o mesmo marcador.
    return s.replace(/#( #)+/g, "#");
  };
  const pares: [string, string, string][] = [
    ...CAMPOS_EXPERIENCIA.map(({ chave, titulo }) => [titulo, atual.conteudo.campos[chave], outro.conteudo.campos[chave]] as [string, string, string]),
    ["Considerações finais", atual.conteudo.consideracoes, outro.conteudo.consideracoes],
  ];
  return pares
    .filter(([, a, b]) => a.length >= MINIMO_PARA_COMPARAR && b.length >= MINIMO_PARA_COMPARAR && semNome(a, atual.nome) === semNome(b, outro.nome))
    .map(([titulo]) => titulo);
}

/** Lê o JSON gravado; se algo estiver fora do formato, volta ao conteúdo vazio (sem quebrar a tela). */
export function conteudoDoBanco(valor: unknown): ConteudoRelatorio {
  const lido = conteudoRelatorioSchema.safeParse(valor);
  if (lido.success) return lido.data;
  return conteudoRelatorioSchema.parse({ campos: {} });
}

export function relatorioDoBanco(linha: {
  ano: number;
  semestre: number;
  conteudo: unknown;
  lancadoPorNome: string;
  liberadoEm: Date | null;
  liberadoPorNome: string | null;
  atualizadoEm: Date;
}): RelatorioSalvo {
  return {
    ano: linha.ano,
    semestre: linha.semestre === 2 ? 2 : 1,
    conteudo: conteudoDoBanco(linha.conteudo),
    lancadoPorNome: linha.lancadoPorNome,
    liberadoEm: linha.liberadoEm?.toISOString() ?? null,
    liberadoPorNome: linha.liberadoPorNome,
    atualizadoEm: linha.atualizadoEm.toISOString(),
  };
}

/** Título do documento: "RELATÓRIO INDIVIDUAL DA ALUNA" / "DO ALUNO". */
export function tituloRelatorio(c: ConteudoRelatorio): string {
  return `RELATÓRIO INDIVIDUAL ${c.tratamento === "ALUNA" ? "DA ALUNA" : "DO ALUNO"}`;
}

/**
 * Aviso no app para a família. Só diz que o relatório está disponível: nada do conteúdo vai no
 * texto da notificação, que aparece na tela bloqueada do celular.
 */
export function avisoRelatorioFamilia(nomeAluno: string, ano: number, semestre: Semestre): { title: string; body: string } {
  return {
    title: "Relatório individual",
    body: `O relatório de ${primeiroNome(nomeAluno)} do ${ROTULO_SEMESTRE[semestre]} de ${ano} está disponível no app.`,
  };
}

export function nomeArquivoRelatorio(nomeAluno: string, ano: number, semestre: Semestre): string {
  const base = nomeAluno
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
  return `relatorio-${base || "aluno"}-${semestre}o-semestre-${ano}.pdf`;
}

/**
 * Notas e boletim só no Fundamental I (Francis, 04/12/2026). Lança 400 se algum aluno for da
 * Educação Infantil; as notas já gravadas desses alunos continuam no banco, só não aparecem.
 */
export function exigirAlunosDoFundamental(alunos: { class: { name: string } | null }[]): void {
  if (alunos.some((a) => !turmaDoFundamentalI(a.class?.name))) throw new ErroDeUsuario(MENSAGEM_NOTAS_SO_FUNDAMENTAL, 400);
}
