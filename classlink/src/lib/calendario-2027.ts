/**
 * Calendário escolar 2027 da Espaço Kids | Instituto Fokus — Educação Infantil e Fundamental I.
 *
 * Montado a partir do calendário pH 2027 (feriados, recessos e férias) e do calendário da
 * própria escola de 2025 (colônia de férias, reuniões de pais, testes e
 * provas do Fundamental I, conselhos de classe, festas e sábados letivos).
 *
 * É uma proposta para aprovação da direção: as datas podem sofrer ajustes. Para corrigir uma
 * data, basta editar este arquivo — a página /dashboard/calendario lê daqui.
 *
 * Início do ano letivo em 01/02 para todos (Educação Infantil e Fundamental I) e encerramento
 * em 10/12, com festa de encerramento em 11/12 (sábado letivo). Dias letivos: dias úteis de
 * aula entre o início (01/02) e o encerramento (10/12), mais a festa de encerramento (11/12),
 * sem feriados, recessos e conselhos com recesso, contando os sábados letivos. Colônia de
 * férias não conta como dia letivo. Total: 200 dias. Para fechar os 200 com o encerramento em
 * 10/12, 11/10 e 01/11 são dias letivos normais (sem o recesso de emenda do calendário pH) —
 * decisão a confirmar pela direção.
 */

export type TipoDataCalendario =
  | "aulas"
  | "feriado"
  | "recesso"
  | "ferias"
  | "reuniao"
  | "avaliacao"
  | "festa"
  | "conselho"
  | "outro";

export interface DataCalendario {
  /** Dia(s) do mês, como aparece para a família: "01", "08 a 12", "22 a 31". */
  dias: string;
  descricao: string;
  tipo: TipoDataCalendario;
}

export interface MesCalendario {
  nome: string;
  diasLetivos: number;
  datas: DataCalendario[];
}

export const CALENDARIO_2027 = {
  ano: 2027,
  titulo: "Calendário escolar 2027",
  subtitulo: "Educação Infantil e Fundamental I",
  totalDiasLetivos: 200,
  observacao: "As datas podem sofrer ajustes. Qualquer mudança será comunicada às famílias pelo aplicativo.",
  meses: [
    {
      nome: "Janeiro",
      diasLetivos: 0,
      datas: [
        { dias: "01", descricao: "Confraternização Universal (feriado)", tipo: "feriado" },
        { dias: "04 a 29", descricao: "Colônia de férias", tipo: "ferias" },
        { dias: "28 e 29", descricao: "Reunião de pais do Fundamental I", tipo: "reuniao" },
      ],
    },
    {
      nome: "Fevereiro",
      diasLetivos: 15,
      datas: [
        { dias: "01", descricao: "Início do ano letivo (Educação Infantil e Fundamental I)", tipo: "aulas" },
        { dias: "03 a 05", descricao: "Reunião de pais da Educação Infantil", tipo: "reuniao" },
        { dias: "08", descricao: "Recesso escolar (Carnaval)", tipo: "recesso" },
        { dias: "09", descricao: "Carnaval (feriado)", tipo: "feriado" },
        { dias: "10 a 12", descricao: "Recesso escolar (Carnaval)", tipo: "recesso" },
      ],
    },
    {
      nome: "Março",
      diasLetivos: 22,
      datas: [
        { dias: "23 a 25 e 29 a 31", descricao: "Testes do Fundamental I", tipo: "avaliacao" },
        { dias: "26", descricao: "Sexta-feira Santa (feriado)", tipo: "feriado" },
      ],
    },
    {
      nome: "Abril",
      diasLetivos: 19,
      datas: [
        { dias: "21", descricao: "Tiradentes (feriado)", tipo: "feriado" },
        { dias: "22", descricao: "Recesso escolar", tipo: "recesso" },
        { dias: "23", descricao: "São Jorge (feriado)", tipo: "feriado" },
      ],
    },
    {
      nome: "Maio",
      diasLetivos: 19,
      datas: [
        { dias: "01", descricao: "Dia do Trabalho (feriado)", tipo: "feriado" },
        { dias: "08", descricao: "Festa das Mães (sábado letivo)", tipo: "festa" },
        { dias: "10 a 17", descricao: "Provas do Fundamental I", tipo: "avaliacao" },
        { dias: "19", descricao: "Conselho de classe do Fundamental I (recesso)", tipo: "conselho" },
        { dias: "24 a 26", descricao: "Recuperação paralela do Fundamental I", tipo: "avaliacao" },
        { dias: "27", descricao: "Corpus Christi (feriado)", tipo: "feriado" },
        { dias: "28", descricao: "Recesso escolar", tipo: "recesso" },
        { dias: "31", descricao: "Reunião de pais do Fundamental I", tipo: "reuniao" },
      ],
    },
    {
      nome: "Junho",
      diasLetivos: 21,
      datas: [
        { dias: "19", descricao: "Festa Junina (sábado letivo)", tipo: "festa" },
        { dias: "24", descricao: "São João (feriado em Niterói)", tipo: "feriado" },
        { dias: "25", descricao: "Recesso escolar", tipo: "recesso" },
        { dias: "28 a 30", descricao: "Testes do Fundamental I e reunião de pais da Educação Infantil", tipo: "avaliacao" },
      ],
    },
    {
      nome: "Julho",
      diasLetivos: 14,
      datas: [
        { dias: "01 e 02", descricao: "Testes do Fundamental I e reunião de pais da Educação Infantil", tipo: "avaliacao" },
        { dias: "03", descricao: "Festa dos Avós (sábado letivo)", tipo: "festa" },
        { dias: "05 a 16", descricao: "Férias escolares e colônia de férias", tipo: "ferias" },
        { dias: "19", descricao: "Reinício das atividades escolares", tipo: "aulas" },
        { dias: "26", descricao: "Dia dos Avós", tipo: "outro" },
        { dias: "31", descricao: "Mostra Pedagógica (sábado letivo)", tipo: "festa" },
      ],
    },
    {
      nome: "Agosto",
      diasLetivos: 22,
      datas: [
        { dias: "07", descricao: "Festa dos Pais (sábado letivo)", tipo: "festa" },
        { dias: "08", descricao: "Dia dos Pais", tipo: "outro" },
        { dias: "16 a 23", descricao: "Provas do Fundamental I", tipo: "avaliacao" },
        { dias: "27", descricao: "Conselho de classe do Fundamental I (recesso)", tipo: "conselho" },
      ],
    },
    {
      nome: "Setembro",
      diasLetivos: 21,
      datas: [
        { dias: "06", descricao: "Recesso escolar", tipo: "recesso" },
        { dias: "07", descricao: "Independência do Brasil (feriado)", tipo: "feriado" },
        { dias: "08 a 10", descricao: "Recuperação paralela do Fundamental I", tipo: "avaliacao" },
        { dias: "14 a 16", descricao: "Reunião de pais", tipo: "reuniao" },
        { dias: "18", descricao: "Sábado pedagógico (sábado letivo)", tipo: "outro" },
        { dias: "27 a 30", descricao: "Testes do Fundamental I", tipo: "avaliacao" },
      ],
    },
    {
      nome: "Outubro",
      diasLetivos: 19,
      datas: [
        { dias: "01 e 04", descricao: "Testes do Fundamental I", tipo: "avaliacao" },
        { dias: "12", descricao: "Dia da Padroeira do Brasil (feriado)", tipo: "feriado" },
        { dias: "15", descricao: "Dia do Professor e auxiliares (sem aulas)", tipo: "feriado" },
      ],
    },
    {
      nome: "Novembro",
      diasLetivos: 19,
      datas: [
        { dias: "02", descricao: "Finados (feriado)", tipo: "feriado" },
        { dias: "10", descricao: "Reunião de pais do Fundamental I", tipo: "reuniao" },
        { dias: "15", descricao: "Proclamação da República (feriado)", tipo: "feriado" },
        { dias: "20", descricao: "Dia da Consciência Negra (feriado)", tipo: "feriado" },
        { dias: "22 a 26", descricao: "Provas do Fundamental I", tipo: "avaliacao" },
        { dias: "29", descricao: "Conselho de classe do Fundamental I (recesso)", tipo: "conselho" },
        { dias: "30", descricao: "Recuperação paralela do Fundamental I", tipo: "avaliacao" },
      ],
    },
    {
      nome: "Dezembro",
      diasLetivos: 9,
      datas: [
        { dias: "01 e 02", descricao: "Recuperação paralela do Fundamental I", tipo: "avaliacao" },
        { dias: "06 a 09", descricao: "Reunião de pais", tipo: "reuniao" },
        { dias: "10", descricao: "Encerramento do ano letivo", tipo: "aulas" },
        { dias: "11", descricao: "Festa de encerramento (sábado letivo)", tipo: "festa" },
        { dias: "25", descricao: "Natal (feriado)", tipo: "feriado" },
      ],
    },
  ] satisfies MesCalendario[],
};
