import { describe, expect, it } from "vitest";
import { eventoProgramado, filtroVisibilidadeAgenda, podeVerProgramados, visivelNaAgenda } from "@/lib/agenda";
import type { PerfilAcesso } from "@/lib/equipe";

/**
 * Visualização programada da agenda (Francis, 08/12/2026): evento com visibleFrom no
 * futuro só aparece para famílias e professores a partir dessa data; direção,
 * secretaria e coordenação veem e gerenciam antes, com selo de programado.
 */

const AGORA = new Date("2026-12-08T15:00:00.000Z");
const PROGRAMADO = { visibleFrom: new Date("2027-01-01T03:00:00.000Z") };
const VENCIDO = { visibleFrom: new Date("2026-12-01T03:00:00.000Z") };
const SEM_DATA = { visibleFrom: null };

const PERFIS: Record<string, PerfilAcesso> = {
  direcao: { role: "ADMIN", funcao: "DIRECAO", isCoordenacao: false },
  secretaria: { role: "ADMIN", funcao: "SECRETARIA", isCoordenacao: false },
  coordenacao: { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true },
  professor: { role: "STAFF", funcao: "PROFESSOR", isCoordenacao: false },
  auxiliar: { role: "STAFF", funcao: "AUXILIAR", isCoordenacao: false },
  familia: { role: "GUARDIAN", funcao: null, isCoordenacao: false },
};

describe("evento programado", () => {
  it("só está programado com data de visualização no futuro", () => {
    expect(eventoProgramado(PROGRAMADO, AGORA)).toBe(true);
    expect(eventoProgramado(VENCIDO, AGORA)).toBe(false);
    expect(eventoProgramado(SEM_DATA, AGORA)).toBe(false);
    expect(eventoProgramado(PROGRAMADO, new Date("2027-01-01T03:00:00.000Z"))).toBe(false);
  });

  it("gestão vê antes; família, professor e auxiliar só a partir da data", () => {
    for (const nome of ["direcao", "secretaria", "coordenacao"]) {
      expect(podeVerProgramados(PERFIS[nome])).toBe(true);
      expect(visivelNaAgenda(PROGRAMADO, PERFIS[nome], AGORA)).toBe(true);
    }
    for (const nome of ["professor", "auxiliar", "familia"]) {
      expect(podeVerProgramados(PERFIS[nome])).toBe(false);
      expect(visivelNaAgenda(PROGRAMADO, PERFIS[nome], AGORA)).toBe(false);
      // Chegou a data: aparece para todos, como o cardápio agendado na segunda.
      expect(visivelNaAgenda(PROGRAMADO, PERFIS[nome], new Date("2027-01-01T12:00:00.000Z"))).toBe(true);
      expect(visivelNaAgenda(VENCIDO, PERFIS[nome], AGORA)).toBe(true);
      expect(visivelNaAgenda(SEM_DATA, PERFIS[nome], AGORA)).toBe(true);
    }
  });

  it("filtro do servidor: gestão sem filtro, demais só vencidos ou sem data", () => {
    expect(filtroVisibilidadeAgenda(PERFIS.direcao, AGORA)).toEqual({});
    expect(filtroVisibilidadeAgenda(PERFIS.coordenacao, AGORA)).toEqual({});
    expect(filtroVisibilidadeAgenda(PERFIS.familia, AGORA)).toEqual({
      OR: [{ visibleFrom: null }, { visibleFrom: { lte: AGORA } }],
    });
    expect(filtroVisibilidadeAgenda(PERFIS.professor, AGORA)).toEqual({
      OR: [{ visibleFrom: null }, { visibleFrom: { lte: AGORA } }],
    });
  });
});
