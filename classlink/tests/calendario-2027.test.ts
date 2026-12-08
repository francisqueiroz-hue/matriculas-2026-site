import { describe, expect, it } from "vitest";
import { CALENDARIO_2027 } from "@/lib/calendario-2027";

describe("calendário escolar 2027", () => {
  it("tem os 12 meses e os dias letivos somam o total anunciado, acima de 200", () => {
    expect(CALENDARIO_2027.meses).toHaveLength(12);
    const soma = CALENDARIO_2027.meses.reduce((total, mes) => total + mes.diasLetivos, 0);
    expect(soma).toBe(CALENDARIO_2027.totalDiasLetivos);
    expect(CALENDARIO_2027.totalDiasLetivos).toBe(200);
    const porMes = Object.fromEntries(CALENDARIO_2027.meses.map((m) => [m.nome, m.diasLetivos]));
    expect(porMes["Fevereiro"]).toBe(15);
    expect(porMes["Outubro"]).toBe(19);
    expect(porMes["Novembro"]).toBe(19);
    expect(porMes["Dezembro"]).toBe(9);
  });

  it("traz as datas-base de 2027 (início, Carnaval, feriados, férias e encerramento)", () => {
    const textos = CALENDARIO_2027.meses.flatMap((mes) => mes.datas.map((d) => `${mes.nome} ${d.dias} ${d.descricao}`));
    for (const trecho of [
      "Fevereiro 01 Início do ano letivo (Educação Infantil e Fundamental I)",
      "Fevereiro 09 Carnaval",
      "Março 26 Sexta-feira Santa",
      "Abril 21 Tiradentes",
      "Maio 27 Corpus Christi",
      "Junho 24 São João",
      "Julho 05 a 16 Férias escolares",
      "Julho 19 Reinício das atividades escolares",
      "Setembro 07 Independência",
      "Outubro 12 Dia da Padroeira",
      "Novembro 02 Finados",
      "Dezembro 10 Encerramento do ano letivo",
      "Dezembro 11 Festa de encerramento (sábado letivo)",
      "Dezembro 25 Natal",
    ]) {
      expect(textos.some((t) => t.includes(trecho))).toBe(true);
    }
  });

  it("não tem início escalonado nem encerramento antigo", () => {
    const textos = CALENDARIO_2027.meses.flatMap((mes) => mes.datas.map((d) => `${mes.nome} ${d.dias} ${d.descricao}`)).join("\n");
    expect(textos).not.toContain("até o Maternal II");
    expect(textos).not.toContain("Pré I ao Fundamental I");
    expect(textos).not.toContain("17 Encerramento");
    expect(textos).not.toContain("18 Festa de encerramento");
  });

  it("avisa que as datas podem sofrer ajustes", () => {
    expect(CALENDARIO_2027.observacao).toContain("podem sofrer ajustes");
  });
});
