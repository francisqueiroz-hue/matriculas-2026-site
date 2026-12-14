import { z } from "zod";

/**
 * Calendário escolar da Espaço Kids | Instituto Fokus — Educação Infantil e Fundamental I.
 *
 * As datas vivem no banco (CalendarioAno/CalendarioEvento) e são editáveis pela direção e pela
 * coordenação na aba Calendário. Este arquivo guarda o desenho dos dados, a conta dos dias
 * letivos e as datas de 2027 que semeiam o banco na primeira leitura de cada escola
 * (ver lib/calendario-server.ts).
 *
 * Calendário 2027 montado a partir do calendário pH 2027 (feriados, recessos e férias) e do
 * calendário da própria escola de 2025 (colônia de férias, reuniões de pais, testes e provas do
 * Fundamental I, conselhos de classe, festas e sábados letivos). Início do ano letivo em
 * 01/02/2027 para todos e encerramento em 10/12/2027, com festa de encerramento em 11/12
 * (sábado letivo). Para fechar os 200 dias letivos, 11/10 e 01/11 são dias letivos normais
 * (sem o recesso de emenda do calendário pH) — confirmado pela direção em 08/12/2026.
 */

export const ANO_CALENDARIO_PADRAO = 2027;
/** Anos com calendário na aba (seletor 2026/2027). */
export const ANOS_CALENDARIO = [2026, 2027];
export const TITULO_CALENDARIO = "Calendário Escolar";
export const SUBTITULO_CALENDARIO = "Espaço Kids | Instituto Fokus — Educação Infantil e Fundamental I";
export const ENDERECO_CALENDARIO = "Av. Prof. Carlos Nelson Ferreira dos Santos, 658 — Camboinhas, Niterói";
export const OBSERVACAO_CALENDARIO =
  "As datas podem sofrer ajustes. Qualquer mudança será comunicada às famílias pelo aplicativo.";

export type TipoEventoCalendario =
  | "AULAS"
  | "FERIADO"
  | "RECESSO"
  | "FERIAS"
  | "REUNIAO"
  | "AVALIACAO"
  | "FESTA"
  | "CONSELHO"
  | "OUTRO";

export const TIPOS_EVENTO_CALENDARIO: TipoEventoCalendario[] = [
  "AULAS",
  "FERIADO",
  "RECESSO",
  "FERIAS",
  "REUNIAO",
  "AVALIACAO",
  "FESTA",
  "CONSELHO",
  "OUTRO",
];

export const ROTULO_TIPO_CALENDARIO: Record<TipoEventoCalendario, string> = {
  AULAS: "Início/reinício/encerramento",
  FERIADO: "Feriado",
  RECESSO: "Recesso/sem atividades",
  FERIAS: "Colônia/férias",
  REUNIAO: "Reunião de pais",
  AVALIACAO: "Testes/provas/recuperação EF1",
  FESTA: "Festa/sábado letivo",
  CONSELHO: "Conselho de classe EF1",
  OUTRO: "Data especial",
};

/** Cores dos dias na grade, como no modelo impresso do calendário da escola. */
export const COR_TIPO_CALENDARIO: Record<TipoEventoCalendario, string> = {
  AULAS: "#22c55e",
  FERIADO: "#2e75b6",
  RECESSO: "#bcd9ea",
  FERIAS: "#ffe600",
  REUNIAO: "#7fd1c0",
  AVALIACAO: "#ed7d31",
  FESTA: "#e53935",
  CONSELHO: "#c5a3e0",
  OUTRO: "#f4b8c1",
};

/** Tipos cujo texto sobre a cor precisa ser branco para ler. */
export const TEXTO_BRANCO_TIPO: Record<TipoEventoCalendario, boolean> = {
  AULAS: false,
  FERIADO: true,
  RECESSO: false,
  FERIAS: false,
  REUNIAO: false,
  AVALIACAO: false,
  FESTA: true,
  CONSELHO: false,
  OUTRO: false,
};

/**
 * Quando dois eventos caem no mesmo dia, a cor da grade é a do tipo mais importante
 * (ex.: reunião durante a colônia de férias aparece na cor da reunião, como no modelo).
 */
const PRIORIDADE_TIPO: Record<TipoEventoCalendario, number> = {
  FERIADO: 9,
  FESTA: 8,
  AULAS: 7,
  CONSELHO: 6,
  RECESSO: 5,
  AVALIACAO: 4,
  REUNIAO: 3,
  FERIAS: 2,
  OUTRO: 1,
};

/** Padrão do campo "conta como dia letivo" ao escolher o tipo no formulário. */
export function contaLetivoPadrao(tipo: TipoEventoCalendario): boolean {
  return tipo !== "FERIADO" && tipo !== "RECESSO" && tipo !== "FERIAS" && tipo !== "CONSELHO";
}

export interface EventoCalendario {
  id: string;
  /** Primeiro dia (AAAA-MM-DD). */
  inicio: string;
  /** Último dia (AAAA-MM-DD), igual ao início quando é um dia só. */
  fim: string;
  descricao: string;
  tipo: TipoEventoCalendario;
  contaLetivo: boolean;
}

export interface CalendarioAnoDados {
  ano: number;
  inicioLetivo: string;
  fimLetivo: string;
  eventos: EventoCalendario[];
}

export const NOMES_MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const dataISO = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida")
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00.000Z`)), "Data inválida");

export const salvarEventoCalendarioSchema = z
  .object({
    inicio: dataISO,
    fim: dataISO,
    descricao: z.string().trim().min(2, "Escreva a descrição da data").max(200),
    tipo: z.enum(TIPOS_EVENTO_CALENDARIO as [TipoEventoCalendario, ...TipoEventoCalendario[]]),
    contaLetivo: z.boolean(),
  })
  .refine((d) => d.fim >= d.inicio, { message: "O último dia não pode ser antes do primeiro", path: ["fim"] });

export const salvarCalendarioAnoSchema = z
  .object({
    inicioLetivo: dataISO,
    fimLetivo: dataISO,
  })
  .refine((d) => d.fimLetivo >= d.inicioLetivo, {
    message: "O encerramento não pode ser antes do início do ano letivo",
    path: ["fimLetivo"],
  });

/** Data ISO (AAAA-MM-DD) para Date à meia-noite UTC, como as datas são gravadas. */
export function dataCalendarioParaDate(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

export function dateParaDataCalendario(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function somarDiasISO(iso: string, dias: number): string {
  const d = dataCalendarioParaDate(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return dateParaDataCalendario(d);
}

/** Dias de um período, do início ao fim (inclusive), como datas ISO. */
export function diasDoPeriodo(inicio: string, fim: string): string[] {
  const dias: string[] = [];
  for (let d = inicio; d <= fim; d = somarDiasISO(d, 1)) dias.push(d);
  return dias;
}

/**
 * Dias letivos por mês e no ano, a partir do período letivo e dos eventos:
 * dias de semana (seg–sex) entre o início e o encerramento, menos os dias de semana cobertos
 * por evento que não conta como letivo (feriado, recesso, férias, conselho com recesso), mais
 * os sábados de festa/sábado letivo que conta como letivo (inclusive a festa de encerramento
 * depois do último dia de aula). Sábado dentro de um período de testes/provas não conta.
 * Domingo nunca conta.
 */
export function diasLetivosDoCalendario(calendario: CalendarioAnoDados): { porMes: number[]; total: number } {
  const semAula = new Set<string>();
  const sabadosLetivos = new Set<string>();
  for (const evento of calendario.eventos) {
    for (const dia of diasDoPeriodo(evento.inicio, evento.fim)) {
      const diaSemana = dataCalendarioParaDate(dia).getUTCDay();
      if (!evento.contaLetivo && diaSemana >= 1 && diaSemana <= 5) semAula.add(dia);
      if (evento.contaLetivo && evento.tipo === "FESTA" && diaSemana === 6) sabadosLetivos.add(dia);
    }
  }

  const porMes = Array.from({ length: 12 }, () => 0);
  for (const dia of diasDoPeriodo(calendario.inicioLetivo, calendario.fimLetivo)) {
    const diaSemana = dataCalendarioParaDate(dia).getUTCDay();
    if (diaSemana >= 1 && diaSemana <= 5 && !semAula.has(dia)) {
      porMes[Number(dia.slice(5, 7)) - 1] += 1;
    }
  }
  for (const dia of sabadosLetivos) {
    if (Number(dia.slice(0, 4)) === calendario.ano) porMes[Number(dia.slice(5, 7)) - 1] += 1;
  }
  return { porMes, total: porMes.reduce((soma, n) => soma + n, 0) };
}

/** Tipo que pinta o dia na grade (o de maior prioridade entre os eventos do dia), ou null. */
export function tipoDoDia(eventos: EventoCalendario[], diaISO: string): TipoEventoCalendario | null {
  let melhor: TipoEventoCalendario | null = null;
  for (const evento of eventos) {
    if (evento.inicio <= diaISO && diaISO <= evento.fim) {
      if (melhor === null || PRIORIDADE_TIPO[evento.tipo] > PRIORIDADE_TIPO[melhor]) melhor = evento.tipo;
    }
  }
  return melhor;
}

/** Eventos que tocam o mês (1–12), em ordem de data, para a lista de principais datas. */
export function eventosDoMes(eventos: EventoCalendario[], ano: number, mes: number): EventoCalendario[] {
  const prefixo = `${ano}-${String(mes).padStart(2, "0")}`;
  return eventos
    .filter((e) => e.inicio.slice(0, 7) <= prefixo && prefixo <= e.fim.slice(0, 7))
    .sort((a, b) => a.inicio.localeCompare(b.inicio) || a.fim.localeCompare(b.fim) || a.descricao.localeCompare(b.descricao));
}

/**
 * Rótulo dos dias do evento na lista do mês, como no modelo: "1", "4 a 29", "28 e 29" e,
 * quando o período atravessa o mês, "28/06 a 02/07".
 */
export function rotuloDiasEvento(evento: Pick<EventoCalendario, "inicio" | "fim">): string {
  const dia = (iso: string) => String(Number(iso.slice(8, 10)));
  const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  if (evento.inicio === evento.fim) return dia(evento.inicio);
  if (evento.inicio.slice(0, 7) !== evento.fim.slice(0, 7)) return `${diaMes(evento.inicio)} a ${diaMes(evento.fim)}`;
  const diferenca =
    (dataCalendarioParaDate(evento.fim).getTime() - dataCalendarioParaDate(evento.inicio).getTime()) / 86_400_000;
  return diferenca === 1 ? `${dia(evento.inicio)} e ${dia(evento.fim)}` : `${dia(evento.inicio)} a ${dia(evento.fim)}`;
}

/** Semanas do mês para a grade (segunda a domingo), com null nos espaços fora do mês. */
export function semanasDoMes(ano: number, mes: number): (string | null)[][] {
  const primeiro = `${ano}-${String(mes).padStart(2, "0")}-01`;
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  // getUTCDay: 0=domingo … 6=sábado; a grade começa na segunda.
  const espacosAntes = (dataCalendarioParaDate(primeiro).getUTCDay() + 6) % 7;
  const celulas: (string | null)[] = Array.from({ length: espacosAntes }, () => null);
  for (let d = 1; d <= ultimoDia; d++) {
    celulas.push(`${ano}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  while (celulas.length % 7 !== 0) celulas.push(null);
  const semanas: (string | null)[][] = [];
  for (let i = 0; i < celulas.length; i += 7) semanas.push(celulas.slice(i, i + 7));
  return semanas;
}

type EventoSemente = Omit<EventoCalendario, "id">;

const semente = (
  inicio: string,
  fim: string,
  descricao: string,
  tipo: TipoEventoCalendario,
  contaLetivo: boolean,
): EventoSemente => ({ inicio, fim, descricao, tipo, contaLetivo });

/** Datas de 2027 que semeiam o calendário de cada escola na primeira leitura. */
export const CALENDARIO_2027_SEMENTE: { inicioLetivo: string; fimLetivo: string; eventos: EventoSemente[] } = {
  inicioLetivo: "2027-02-01",
  fimLetivo: "2027-12-10",
  eventos: [
    semente("2027-01-01", "2027-01-01", "Confraternização Universal", "FERIADO", false),
    semente("2027-01-04", "2027-01-29", "Colônia de férias", "FERIAS", false),
    semente("2027-01-28", "2027-01-29", "Reunião de pais do Fundamental I", "REUNIAO", true),

    semente("2027-02-01", "2027-02-01", "Início do ano letivo (Educação Infantil e Fundamental I)", "AULAS", true),
    semente("2027-02-03", "2027-02-05", "Reunião de pais da Educação Infantil", "REUNIAO", true),
    semente("2027-02-08", "2027-02-08", "Recesso escolar (Carnaval)", "RECESSO", false),
    semente("2027-02-09", "2027-02-09", "Carnaval", "FERIADO", false),
    semente("2027-02-10", "2027-02-12", "Recesso escolar", "RECESSO", false),

    semente("2027-03-23", "2027-03-25", "Testes do Fundamental I", "AVALIACAO", true),
    semente("2027-03-26", "2027-03-26", "Sexta-feira Santa", "FERIADO", false),
    semente("2027-03-29", "2027-03-31", "Testes do Fundamental I", "AVALIACAO", true),

    semente("2027-04-21", "2027-04-21", "Tiradentes", "FERIADO", false),
    semente("2027-04-22", "2027-04-22", "Recesso escolar", "RECESSO", false),
    semente("2027-04-23", "2027-04-23", "São Jorge", "FERIADO", false),

    semente("2027-05-01", "2027-05-01", "Dia do Trabalho", "FERIADO", false),
    semente("2027-05-08", "2027-05-08", "Festa das Mães (sábado letivo)", "FESTA", true),
    semente("2027-05-09", "2027-05-09", "Dia das Mães", "OUTRO", false),
    semente("2027-05-10", "2027-05-17", "Provas do Fundamental I", "AVALIACAO", true),
    semente("2027-05-19", "2027-05-19", "Conselho de classe do Fundamental I (recesso)", "CONSELHO", false),
    semente("2027-05-24", "2027-05-26", "Recuperação paralela do Fundamental I", "AVALIACAO", true),
    semente("2027-05-27", "2027-05-27", "Corpus Christi", "FERIADO", false),
    semente("2027-05-28", "2027-05-28", "Recesso escolar", "RECESSO", false),
    semente("2027-05-31", "2027-05-31", "Reunião de pais do Fundamental I", "REUNIAO", true),

    semente("2027-06-19", "2027-06-19", "Festa Junina (sábado letivo)", "FESTA", true),
    semente("2027-06-24", "2027-06-24", "São João (feriado em Niterói)", "FERIADO", false),
    semente("2027-06-25", "2027-06-25", "Recesso escolar", "RECESSO", false),
    semente("2027-06-28", "2027-07-02", "Testes do Fundamental I", "AVALIACAO", true),
    semente("2027-06-28", "2027-07-02", "Reunião de pais da Educação Infantil", "REUNIAO", true),

    semente("2027-07-03", "2027-07-03", "Festa dos Avós (sábado letivo)", "FESTA", true),
    semente("2027-07-05", "2027-07-16", "Férias escolares e colônia de férias", "FERIAS", false),
    semente("2027-07-19", "2027-07-19", "Reinício das atividades escolares", "AULAS", true),
    semente("2027-07-26", "2027-07-26", "Dia dos Avós", "OUTRO", true),
    semente("2027-07-31", "2027-07-31", "Mostra Pedagógica (sábado letivo)", "FESTA", true),

    semente("2027-08-07", "2027-08-07", "Festa dos Pais (sábado letivo)", "FESTA", true),
    semente("2027-08-08", "2027-08-08", "Dia dos Pais", "OUTRO", false),
    semente("2027-08-16", "2027-08-23", "Provas do Fundamental I", "AVALIACAO", true),
    semente("2027-08-27", "2027-08-27", "Conselho de classe do Fundamental I (recesso)", "CONSELHO", false),

    semente("2027-09-06", "2027-09-06", "Recesso escolar", "RECESSO", false),
    semente("2027-09-07", "2027-09-07", "Independência do Brasil", "FERIADO", false),
    semente("2027-09-08", "2027-09-10", "Recuperação paralela do Fundamental I", "AVALIACAO", true),
    semente("2027-09-14", "2027-09-16", "Reunião de pais", "REUNIAO", true),
    semente("2027-09-18", "2027-09-18", "Sábado pedagógico (sábado letivo)", "FESTA", true),
    semente("2027-09-27", "2027-10-04", "Testes do Fundamental I", "AVALIACAO", true),

    semente("2027-10-11", "2027-10-11", "Dia letivo normal", "OUTRO", true),
    semente("2027-10-12", "2027-10-12", "Dia da Padroeira do Brasil", "FERIADO", false),
    semente("2027-10-15", "2027-10-15", "Dia do Professor e auxiliares (sem aulas)", "FERIADO", false),

    semente("2027-11-01", "2027-11-01", "Dia letivo normal", "OUTRO", true),
    semente("2027-11-02", "2027-11-02", "Finados", "FERIADO", false),
    semente("2027-11-10", "2027-11-10", "Reunião de pais do Fundamental I", "REUNIAO", true),
    semente("2027-11-15", "2027-11-15", "Proclamação da República", "FERIADO", false),
    semente("2027-11-20", "2027-11-20", "Dia da Consciência Negra", "FERIADO", false),
    semente("2027-11-22", "2027-11-26", "Provas do Fundamental I", "AVALIACAO", true),
    semente("2027-11-29", "2027-11-29", "Conselho de classe do Fundamental I (recesso)", "CONSELHO", false),
    semente("2027-11-30", "2027-12-02", "Recuperação paralela do Fundamental I", "AVALIACAO", true),

    semente("2027-12-06", "2027-12-09", "Reunião de pais", "REUNIAO", true),
    semente("2027-12-10", "2027-12-10", "Encerramento do ano letivo", "AULAS", true),
    semente("2027-12-11", "2027-12-11", "Festa de encerramento (sábado letivo)", "FESTA", true),
    semente("2027-12-25", "2027-12-25", "Natal", "FERIADO", false),
  ],
};

/**
 * Calendário Escolar 2026 transcrito fielmente do PDF oficial da escola
 * (Calendario_2026__1.pdf, enviado pela direção em 14/12/2026): principais datas,
 * feriados e sábados letivos, mês a mês. Dias letivos do PDF: fev 15, mar 22, abr 16,
 * mai 20, jun 20, jul 13, ago 21, set 21, out 20, nov 19, dez 9. A semana de Carnaval
 * está pintada de recesso de 16 a 20/02 na grade, por isso o recesso de 18 a 20/02.
 * O calendário 2026 só é visualizado por famílias e professores até 31/12/2026;
 * depois, só direção, coordenação e secretaria (registro).
 */
export const CALENDARIO_2026_SEMENTE: { inicioLetivo: string; fimLetivo: string; eventos: EventoSemente[] } = {
  inicioLetivo: "2026-02-02",
  fimLetivo: "2026-12-11",
  eventos: [
    semente("2026-01-01", "2026-01-01", "Confraternização Universal", "FERIADO", false),
    semente("2026-01-06", "2026-01-31", "Colônia de Férias", "FERIAS", false),

    semente("2026-02-02", "2026-02-02", "Início Ativ.escolares", "AULAS", true),
    semente("2026-02-02", "2026-02-02", "Reunião de pais 5º ano", "REUNIAO", true),
    semente("2026-02-12", "2026-02-12", "Reunião de pais 1º ano", "REUNIAO", true),
    semente("2026-02-14", "2026-02-17", "Carnaval", "FERIADO", false),
    semente("2026-02-18", "2026-02-20", "Recesso escolar", "RECESSO", false),
    semente("2026-02-23", "2026-02-27", "Reunião Ed. Infantil", "REUNIAO", true),

    semente("2026-03-23", "2026-03-31", "Testes EF", "AVALIACAO", true),

    semente("2026-04-03", "2026-04-03", "Sexta-feira santa", "FERIADO", false),
    semente("2026-04-20", "2026-04-20", "Recesso escolar", "RECESSO", false),
    semente("2026-04-21", "2026-04-21", "Tiradentes", "FERIADO", false),
    semente("2026-04-23", "2026-04-23", "São Jorge", "FERIADO", false),

    semente("2026-05-01", "2026-05-01", "Dia do Trabalho", "FERIADO", false),
    semente("2026-05-08", "2026-05-08", "Festa das Mães", "FESTA", true),
    semente("2026-05-11", "2026-05-19", "Provas EF1", "AVALIACAO", true),
    semente("2026-05-21", "2026-05-21", "Cons. de Classe EF1", "CONSELHO", false),
    semente("2026-05-27", "2026-05-27", "Reunião de Pais EF1", "REUNIAO", true),
    semente("2026-05-28", "2026-05-29", "Recuperação paralela", "AVALIACAO", true),

    semente("2026-06-04", "2026-06-04", "Corpus Christi", "FERIADO", false),
    semente("2026-06-05", "2026-06-05", "Recesso escolar", "RECESSO", false),
    semente("2026-06-20", "2026-06-20", "Festa junina", "FESTA", true),
    semente("2026-06-24", "2026-06-24", "Feriado de São João (Recesso escolar)", "FERIADO", false),

    semente("2026-07-01", "2026-07-01", "Testes EF1", "AVALIACAO", true),
    semente("2026-07-08", "2026-07-08", "Testes EF1", "AVALIACAO", true),
    semente("2026-07-13", "2026-07-16", "Reunião Pais Infantil", "REUNIAO", true),
    semente("2026-07-17", "2026-07-17", "Festa dos Avós", "FESTA", true),
    semente("2026-07-20", "2026-07-31", "Colônia de férias", "FERIAS", false),
    semente("2026-07-26", "2026-07-26", "Dia dos Avós", "OUTRO", false),

    semente("2026-08-03", "2026-08-03", "Reinício atividades escolares", "AULAS", true),
    semente("2026-08-07", "2026-08-07", "Festa dos Pais", "FESTA", true),
    semente("2026-08-09", "2026-08-09", "Dia dos Pais", "OUTRO", false),
    semente("2026-08-17", "2026-08-24", "Provas EF1", "AVALIACAO", true),
    semente("2026-08-28", "2026-08-28", "Cons. de Classe EF1 (recesso)", "CONSELHO", false),

    semente("2026-09-06", "2026-09-06", "Recesso escolar", "RECESSO", false),
    semente("2026-09-07", "2026-09-07", "Independência do Brasil", "FERIADO", false),
    semente("2026-09-08", "2026-09-10", "Recup. Paralela", "AVALIACAO", true),
    semente("2026-09-15", "2026-09-17", "Reunião de Pais", "REUNIAO", true),
    semente("2026-09-18", "2026-09-18", "Sábado Pedagógico", "FESTA", true),
    semente("2026-09-20", "2026-09-27", "Testes EF1", "AVALIACAO", true),

    semente("2026-10-01", "2026-10-08", "Testes EF1", "AVALIACAO", true),
    semente("2026-10-11", "2026-10-11", "Recesso escolar", "RECESSO", false),
    semente("2026-10-12", "2026-10-12", "Dia da Padroeira do Brasil", "FERIADO", false),
    semente("2026-10-15", "2026-10-15", "Dia do Professor e auxiliares", "FERIADO", false),

    semente("2026-11-01", "2026-11-01", "Recesso escolar", "RECESSO", false),
    semente("2026-11-02", "2026-11-02", "Finados", "FERIADO", false),
    semente("2026-11-15", "2026-11-15", "Proclamação da República", "FERIADO", false),
    semente("2026-11-20", "2026-11-20", "Dia da Consciência Negra", "FERIADO", false),
    semente("2026-11-22", "2026-11-29", "Provas EF1", "AVALIACAO", true),
    semente("2026-11-30", "2026-11-30", "Conselho de Classe EF1 (recesso)", "CONSELHO", false),

    semente("2026-12-04", "2026-12-06", "Recuperação paralela", "AVALIACAO", true),
    semente("2026-12-08", "2026-12-12", "Reunião de Pais", "REUNIAO", true),
    semente("2026-12-11", "2026-12-11", "Encerramento ano letivo", "AULAS", true),
    semente("2026-12-15", "2026-12-15", "Festa de encerramento", "FESTA", true),
    semente("2026-12-25", "2026-12-25", "Natal", "FERIADO", false),
  ],
};

/** Último dia em que famílias e professores veem o calendário 2026. */
export const FIM_VISIBILIDADE_CALENDARIO_2026 = "2026-12-31";

/**
 * Quem vê o calendário de cada ano: 2027, toda a escola. 2026, toda a escola até
 * 31/12/2026; depois dessa data só direção, coordenação e secretaria (registro) —
 * famílias, professores e auxiliares não veem mais.
 */
export function podeVerCalendarioAno(
  perfil: { role: string; funcao: string | null; isCoordenacao: boolean },
  ano: number,
  hojeISO: string,
): boolean {
  if (ano !== 2026 || hojeISO <= FIM_VISIBILIDADE_CALENDARIO_2026) return true;
  if (perfil.role === "ADMIN") return true; // direção e secretaria
  return perfil.isCoordenacao || perfil.funcao === "COORDENACAO";
}

/** Semente de cada ano da aba Calendário; ano fora da lista não é semeado. */
export const CALENDARIOS_SEMENTE: Record<
  number,
  { inicioLetivo: string; fimLetivo: string; eventos: EventoSemente[] }
> = {
  2026: CALENDARIO_2026_SEMENTE,
  2027: CALENDARIO_2027_SEMENTE,
};
