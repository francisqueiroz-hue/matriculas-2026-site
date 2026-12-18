import { describe, expect, it } from "vitest";
import { precisaAceitarTermos, VERSAO_TERMOS, VIGENCIA_TERMOS } from "@/lib/termos";

describe("precisaAceitarTermos", () => {
  const antes = new Date("2027-01-04T02:59:59.000Z"); // 03/01/2027 23h59 em Brasília
  const depois = new Date("2027-01-04T03:00:00.000Z"); // 04/01/2027 00h00 em Brasília

  it("vigência começa à meia-noite de 04/01/2027 no horário de Brasília", () => {
    expect(VIGENCIA_TERMOS.toISOString()).toBe("2027-01-04T03:00:00.000Z");
  });

  it("não pede nada antes da vigência", () => {
    expect(precisaAceitarTermos(null, antes)).toBe(false);
    expect(precisaAceitarTermos(undefined, antes)).toBe(false);
  });

  it("pede a quem nunca aceitou ou aceitou outra versão, a partir da vigência", () => {
    expect(precisaAceitarTermos(null, depois)).toBe(true);
    expect(precisaAceitarTermos("2026-08-10", depois)).toBe(true);
  });

  it("não pede de novo a quem já aceitou a versão vigente", () => {
    expect(precisaAceitarTermos(VERSAO_TERMOS, depois)).toBe(false);
  });
});
