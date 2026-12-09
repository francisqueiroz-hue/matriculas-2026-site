import { DIAS, somarDias, segundaDaSemana, type ConteudoCardapio, type Dia } from "@/lib/cardapios";

/**
 * Semeadura programada de 2027 (Francis, 08/12/2026): as datas do Calendário Escolar
 * 2027 entram na Agenda liberadas no fim do mês anterior (dia 28), e o cardápio de cada
 * semana de aula de 2027 fica AGENDADO por turma (publicação automática na segunda,
 * pelo mecanismo existente). Este módulo só monta os dados (funções puras, testáveis);
 * quem grava é `scripts/semear-agenda-cardapio-2027.ts`, de forma idempotente.
 *
 * Cardápio: rodízio do repertório real de out–dez/2026 — em 2026 só houve dois
 * conteúdos distintos por segmento (semana de 12/10 e semana de 19/10, repetida
 * depois); 2027 alterna os dois, semana sim, semana não. É para a coordenação/
 * nutrição revisar antes de cada publicação semanal.
 */

export interface EventoCalendarioSemeadura {
  /** "AAAA-MM-DD" */
  inicio: string;
  fim: string;
  descricao: string;
  tipo: string;
  contaLetivo: boolean;
}

/**
 * Liberação dos eventos de 2027 na agenda (Francis, 08/12/2026): no fim do mês
 * anterior ao mês do evento, dia 28 — janeiro a partir de 28/12/2026, fevereiro a
 * partir de 28/01/2027, e assim sucessivamente. Meia-noite de Brasília; em período
 * que atravessa meses vale o mês do início.
 */
export function visualizacaoAgenda2027(inicio: string): Date {
  const [ano, mes] = inicio.split("-").map(Number);
  const anoAnterior = mes === 1 ? ano - 1 : ano;
  const mesAnterior = mes === 1 ? 12 : mes - 1;
  const mm = String(mesAnterior).padStart(2, "0");
  return new Date(`${anoAnterior}-${mm}-28T03:00:00.000Z`);
}

export interface EventoAgendaSemeadura {
  title: string;
  description: string;
  startsAt: Date;
  endsAt: Date | null;
  visibleFrom: Date;
}

/**
 * Datas do calendário viram eventos de toda a escola. Período vira evento com
 * início/fim (às 9h de Brasília, como data marcada, sem horário de compromisso).
 * "Dia letivo normal" (11/10 e 01/11, só marca que o recesso foi retirado) não é
 * evento de agenda e fica fora.
 */
export function montarEventosAgenda2027(eventos: EventoCalendarioSemeadura[]): EventoAgendaSemeadura[] {
  return eventos
    .filter((e) => e.descricao.trim().toLowerCase() !== "dia letivo normal")
    .map((e) => ({
      title: e.descricao,
      description: "Calendário Escolar 2027",
      startsAt: new Date(`${e.inicio}T12:00:00.000Z`),
      endsAt: e.fim > e.inicio ? new Date(`${e.fim}T12:00:00.000Z`) : null,
      visibleFrom: visualizacaoAgenda2027(e.inicio),
    }))
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title));
}

// ─── Semanas de aula e cardápio ───────────────────────────────────────────────

export interface SemanaLetiva2027 {
  /** Segunda-feira da semana, "AAAA-MM-DD". */
  semanaInicio: string;
  /** Dias seg–sex sem aula na semana (feriado/recesso/conselho), com a nota do cardápio. */
  semCardapio: Partial<Record<Dia, string>>;
}

const NOTA_SEM_AULA: Record<string, string> = {
  FERIADO: "Feriado",
  RECESSO: "Recesso escolar",
  CONSELHO: "Conselho de classe (recesso)",
  FERIAS: "Férias escolares",
};

/**
 * Semanas com pelo menos um dia de aula (seg–sex dentro do ano letivo e fora de
 * feriado/recesso/férias/conselho). Semana sem aula nenhuma (Carnaval, férias de
 * julho) não recebe cardápio. Dia sem aula dentro da semana vira nota `semCardapio`,
 * como a semana de 12/10/2026 fez com o feriado da quinta.
 */
export function semanasLetivas2027(
  eventos: EventoCalendarioSemeadura[],
  inicioLetivo: string,
  fimLetivo: string,
): SemanaLetiva2027[] {
  const semAula = (data: string) =>
    eventos.find((e) => !e.contaLetivo && e.inicio <= data && data <= e.fim);
  const semanas: SemanaLetiva2027[] = [];
  for (let segunda = segundaDaSemana(inicioLetivo); segunda <= fimLetivo; segunda = somarDias(segunda, 7)) {
    const semCardapio: Partial<Record<Dia, string>> = {};
    let diasDeAula = 0;
    DIAS.forEach((dia, i) => {
      const data = somarDias(segunda, i);
      if (data < inicioLetivo || data > fimLetivo) {
        semCardapio[dia] = "Sem aulas";
        return;
      }
      const evento = semAula(data);
      if (evento) semCardapio[dia] = NOTA_SEM_AULA[evento.tipo] ?? evento.descricao;
      else diasDeAula++;
    });
    if (diasDeAula > 0) semanas.push({ semanaInicio: segunda, semCardapio });
  }
  return semanas;
}

/**
 * Segmentos do cardápio da nutricionista: berçário; maternalzinho e Maternal I;
 * Educação Infantil (2 a 5 anos) — Maternal II junto com o Pré; fundamental.
 */
export type SegmentoCardapio = "BERCARIO" | "MATERNAL" | "PRE" | "FUNDAMENTAL";

export function segmentoDaTurma(nomeTurma: string): SegmentoCardapio | null {
  const nome = nomeTurma.toLowerCase();
  if (nome.startsWith("berçário") || nome.startsWith("bercario")) return "BERCARIO";
  // Maternal II é Educação Infantil (2 a 5 anos), mesmo cardápio do Pré — antes
  // da regra genérica do maternal, senão cai no cardápio do Maternal I.
  if (/^maternal\s+(ii|2)\b/.test(nome)) return "PRE";
  if (nome.startsWith("maternal")) return "MATERNAL";
  if (nome.startsWith("pré") || nome.startsWith("pre")) return "PRE";
  if (/^\d+º ano/.test(nome)) return "FUNDAMENTAL";
  return null;
}

export interface ModeloCardapio2026 {
  conteudo: ConteudoCardapio;
  observacoes: string | null;
}

export interface CardapioSemeadura {
  semanaInicio: string;
  classId: string;
  turma: string;
  conteudo: ConteudoCardapio;
  observacoes: string | null;
}

/**
 * Cardápios AGENDADOS de 2027: para cada semana de aula e cada turma de 2027, o
 * conteúdo do segmento alternando os dois modelos de 2026 (semana par = modelo A,
 * semana ímpar = modelo B). Dia sem aula: itens em branco + nota, como em 2026.
 *
 * Dia de aula nunca fica em branco: o modelo A (semana de 12/10/2026) traz a
 * quinta vazia por feriado, e copiar literal publicaria quinta letiva sem
 * cardápio em 2027. Item em branco em dia de aula é reposto pelo mesmo dia do
 * outro modelo do segmento (itens reais da nutricionista); se os dois modelos
 * estiverem em branco, a semeadura para com erro em vez de agendar vazio.
 */
export function montarCardapios2027(
  semanas: SemanaLetiva2027[],
  turmas2027: { id: string; name: string }[],
  modelos: Record<SegmentoCardapio, [ModeloCardapio2026, ModeloCardapio2026]>,
): CardapioSemeadura[] {
  const cardapios: CardapioSemeadura[] = [];
  semanas.forEach((semana, indice) => {
    for (const turma of turmas2027) {
      const segmento = segmentoDaTurma(turma.name);
      if (!segmento) continue;
      const modelo = modelos[segmento][indice % 2];
      const outroModelo = modelos[segmento][(indice + 1) % 2];
      const conteudo: ConteudoCardapio = {
        refeicoes: [...modelo.conteudo.refeicoes],
        itens: Object.fromEntries(
          DIAS.map((dia) => [
            dia,
            semana.semCardapio[dia]
              ? modelo.conteudo.refeicoes.map(() => "")
              : modelo.conteudo.itens[dia].map((item, i) => {
                  if (item.trim() !== "") return item;
                  const reposicao = outroModelo.conteudo.itens[dia][i] ?? "";
                  if (reposicao.trim() === "") {
                    throw new Error(
                      `Cardápio de ${turma.name} na semana de ${semana.semanaInicio}: ` +
                        `dia de aula (${dia}) em branco nos dois modelos de 2026.`,
                    );
                  }
                  return reposicao;
                }),
          ]),
        ) as ConteudoCardapio["itens"],
        ...(Object.keys(semana.semCardapio).length > 0 ? { semCardapio: { ...semana.semCardapio } } : {}),
      };
      cardapios.push({
        semanaInicio: semana.semanaInicio,
        classId: turma.id,
        turma: turma.name,
        conteudo,
        observacoes: modelo.observacoes,
      });
    }
  });
  return cardapios;
}
