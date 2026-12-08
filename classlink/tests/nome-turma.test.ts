import { describe, expect, it } from "vitest";
import { nomeTurmaSemAno } from "@/lib/nome-turma";

/**
 * Exibição do nome da turma sem repetir o ano (Francis, 08/12/2026): na tela
 * de Turmas o seletor de ano letivo é a referência, então "1º Ano A (2027)"
 * aparece só como "1º Ano A" — sem renomear o registro.
 */

describe("nomeTurmaSemAno", () => {
  it("remove o ano da turma no fim do nome cadastrado", () => {
    expect(nomeTurmaSemAno("1º Ano A (2027)", 2027)).toBe("1º Ano A");
    expect(nomeTurmaSemAno("2º Ano A (2027)", 2027)).toBe("2º Ano A");
  });

  it("mantém o nome sem ano como está", () => {
    expect(nomeTurmaSemAno("Berçário", 2027)).toBe("Berçário");
    expect(nomeTurmaSemAno("Maternal I", 2027)).toBe("Maternal I");
  });

  it("mantém ano diferente do ano da turma, pois pode distinguir", () => {
    expect(nomeTurmaSemAno("1º Ano A (2026)", 2027)).toBe("1º Ano A (2026)");
  });

  it("não esvazia o nome se ele for só o ano", () => {
    expect(nomeTurmaSemAno("(2027)", 2027)).toBe("(2027)");
  });
});
