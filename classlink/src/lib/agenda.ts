import { ehGestao, type PerfilAcesso } from "@/lib/equipe";

export interface EventoAgenda {
  startsAt: string;
  endsAt: string | null;
}

/**
 * Separa a agenda em próximos (inclui o que está acontecendo agora) e anteriores.
 * Próximos: do mais cedo para o mais tarde — o primeiro é o destaque.
 * Anteriores: do mais recente para o mais antigo.
 */
export function separarEventos<T extends EventoAgenda>(eventos: T[], agora: Date = new Date()) {
  const t = agora.getTime();
  const fim = (e: T) => new Date(e.endsAt ?? e.startsAt).getTime();
  const inicio = (e: T) => new Date(e.startsAt).getTime();
  const proximos = eventos.filter((e) => fim(e) >= t).sort((a, b) => inicio(a) - inicio(b));
  const anteriores = eventos.filter((e) => fim(e) < t).sort((a, b) => inicio(b) - inicio(a));
  return { proximos, anteriores };
}

/**
 * Visualização programada (Francis, 08/12/2026), como o cardápio AGENDADO: evento com
 * `visibleFrom` no futuro fica programado — famílias e professores só veem a partir
 * dessa data; direção, secretaria e coordenação (gestão) veem e gerenciam antes, com
 * selo de programado. Sem `visibleFrom`, visível imediatamente, como sempre foi.
 */
export interface EventoProgramavel {
  visibleFrom: string | Date | null;
}

export function eventoProgramado(evento: EventoProgramavel, agora: Date = new Date()): boolean {
  return evento.visibleFrom !== null && new Date(evento.visibleFrom).getTime() > agora.getTime();
}

/** Quem vê evento ainda programado: só a gestão (direção, secretaria e coordenação). */
export function podeVerProgramados(perfil: PerfilAcesso): boolean {
  return ehGestao(perfil);
}

export function visivelNaAgenda(evento: EventoProgramavel, perfil: PerfilAcesso, agora: Date = new Date()): boolean {
  return !eventoProgramado(evento, agora) || podeVerProgramados(perfil);
}

/**
 * Fragmento de `where` do Prisma com a regra acima, para a lista da agenda não trazer
 * evento programado para quem não pode ver (a guarda é do servidor, não só da tela).
 * Gestão: sem filtro. Demais: só sem data de visualização ou com data já vencida.
 */
export function filtroVisibilidadeAgenda(
  perfil: PerfilAcesso,
  agora: Date = new Date(),
): { OR: [{ visibleFrom: null }, { visibleFrom: { lte: Date } }] } | Record<string, never> {
  if (podeVerProgramados(perfil)) return {};
  return { OR: [{ visibleFrom: null }, { visibleFrom: { lte: agora } }] };
}
