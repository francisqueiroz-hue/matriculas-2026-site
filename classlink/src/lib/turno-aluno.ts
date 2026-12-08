/**
 * Turno do aluno (Francis, 08/12/2026): os quatro horários do modelo da Planilha
 * de Alunos — Integral, Semi-integral, Parcial e Escolar. Período de contratação
 * obrigatório no cadastro e na edição (sem "não informado"); aluno antigo ainda
 * sem turno no banco sai em branco na coluna "Horário:" da planilha até ser editado.
 *
 * Os valores são os do enum TurnoAluno do Prisma; os rótulos são os do modelo.
 */

export const TURNOS_ALUNO = ["INTEGRAL", "SEMI_INTEGRAL", "PARCIAL", "ESCOLAR"] as const;

export type TurnoAluno = (typeof TURNOS_ALUNO)[number];

export const ROTULO_TURNO: Record<TurnoAluno, string> = {
  INTEGRAL: "Integral",
  SEMI_INTEGRAL: "Semi-integral",
  PARCIAL: "Parcial",
  ESCOLAR: "Escolar",
};

/** Rótulo do turno para tela/PDF/histórico; em branco (ou null) sem turno. */
export function rotuloTurno(turno: string | null | undefined): string {
  return turno && turno in ROTULO_TURNO ? ROTULO_TURNO[turno as TurnoAluno] : "";
}

export function ehTurnoAluno(valor: unknown): valor is TurnoAluno {
  return typeof valor === "string" && (TURNOS_ALUNO as readonly string[]).includes(valor);
}
