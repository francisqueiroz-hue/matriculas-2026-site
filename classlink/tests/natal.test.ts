import { describe, expect, it } from "vitest";
import { ehEpocaDeNatal, mesNoFusoDaEscola } from "@/lib/natal";

describe("gorro de Natal nas logos", () => {
  it("aparece durante dezembro", () => {
    expect(ehEpocaDeNatal(new Date("2026-12-01T12:00:00-03:00"))).toBe(true);
    expect(ehEpocaDeNatal(new Date("2026-12-25T12:00:00-03:00"))).toBe(true);
  });

  it("começa à meia-noite de 01/12 no horário de Brasília (03h UTC)", () => {
    expect(ehEpocaDeNatal(new Date("2026-12-01T02:59:59Z"))).toBe(false);
    expect(ehEpocaDeNatal(new Date("2026-12-01T03:00:00Z"))).toBe(true);
  });

  it("some sozinho em 01/01, mesmo quando em UTC já é janeiro antes", () => {
    // 31/12 às 22h em Brasília = 01/01 01h UTC: ainda é Natal na escola.
    expect(ehEpocaDeNatal(new Date("2027-01-01T01:00:00Z"))).toBe(true);
    expect(ehEpocaDeNatal(new Date("2027-01-01T02:59:59Z"))).toBe(true);
    expect(ehEpocaDeNatal(new Date("2027-01-01T03:00:00Z"))).toBe(false);
  });

  it("não aparece nos outros meses", () => {
    for (let mes = 1; mes <= 11; mes++) {
      const data = new Date(Date.UTC(2027, mes - 1, 15, 15));
      expect(mesNoFusoDaEscola(data)).toBe(mes);
      expect(ehEpocaDeNatal(data)).toBe(false);
    }
  });
});
