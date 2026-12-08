import { describe, expect, it } from "vitest";
import { agruparLinks, getNavLinks } from "@/lib/nav-links";

describe("menu lateral agrupado", () => {
  it("responsável: Comunicação, Dia a dia, Meu(s) filho(s) e Ajuda (guia do app), sem Gestão", () => {
    const grupos = agruparLinks(getNavLinks({ role: "GUARDIAN", isCoordenacao: false }));
    expect(grupos.map((g) => g.titulo)).toEqual(["Comunicação", "Dia a dia", "Meu(s) filho(s)", "Ajuda"]);
    expect(grupos[0].links.map((l) => l.label)).toEqual(["Mural", "Comunicados", "Enquetes", "Mensagens"]);
    expect(grupos[1].links.map((l) => l.label)).toContain("Calendário");
  });

  it("Calendário fica no Dia a dia para direção, coordenação, professor e família", () => {
    for (const user of [
      { role: "ADMIN", isCoordenacao: false },
      { role: "STAFF", isCoordenacao: true },
      { role: "STAFF", isCoordenacao: false },
      { role: "GUARDIAN", isCoordenacao: false },
    ] as const) {
      const diaADia = agruparLinks(getNavLinks(user)).find((g) => g.titulo === "Dia a dia");
      expect(diaADia?.links.some((l) => l.href === "/dashboard/calendario" && l.label === "Calendário")).toBe(true);
    }
  });

  it("direção: o que não tem seção própria cai em Gestão e nenhum link se perde", () => {
    const links = getNavLinks({ role: "ADMIN", isCoordenacao: false });
    const grupos = agruparLinks(links);
    expect(grupos.map((g) => g.titulo)).toEqual(["Comunicação", "Dia a dia", "Pedagógico", "Gestão", "Secretaria", "Ajuda"]);
    expect(grupos.flatMap((g) => g.links)).toHaveLength(links.length);
    expect(grupos.find((g) => g.titulo === "Gestão")?.links.some((l) => l.label === "Painel")).toBe(true);
  });

  it("professor sem coordenação: Comunicação, Dia a dia, Notas (leitura) e a ficha da matrícula (Secretaria)", () => {
    expect(agruparLinks(getNavLinks({ role: "STAFF", isCoordenacao: false })).map((g) => g.titulo)).toEqual([
      "Comunicação",
      "Dia a dia",
      "Pedagógico",
      "Secretaria",
      "Ajuda",
    ]);
  });
});
