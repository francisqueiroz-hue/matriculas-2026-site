import { describe, expect, it } from "vitest";
import {
  CALENDARIO_2027_SEMENTE,
  OBSERVACAO_CALENDARIO,
  contaLetivoPadrao,
  diasLetivosDoCalendario,
  eventosDoMes,
  rotuloDiasEvento,
  salvarEventoCalendarioSchema,
  semanasDoMes,
  tipoDoDia,
  type EventoCalendario,
} from "@/lib/calendario-2027";

const eventos: EventoCalendario[] = CALENDARIO_2027_SEMENTE.eventos.map((e, i) => ({ id: String(i), ...e }));
const calendario = {
  ano: 2027,
  inicioLetivo: CALENDARIO_2027_SEMENTE.inicioLetivo,
  fimLetivo: CALENDARIO_2027_SEMENTE.fimLetivo,
  eventos,
};

describe("calendário escolar 2027 (datas semeadas)", () => {
  it("fecha 200 dias letivos, mês a mês como no calendário impresso", () => {
    const { porMes, total } = diasLetivosDoCalendario(calendario);
    expect(porMes).toEqual([0, 15, 22, 19, 19, 21, 14, 22, 21, 19, 19, 9]);
    expect(total).toBe(200);
  });

  it("recalcular ao editar: recesso novo tira dia letivo, sábado de festa acrescenta", () => {
    const comRecesso: EventoCalendario[] = [
      ...eventos,
      { id: "x", inicio: "2027-08-20", fim: "2027-08-20", descricao: "Recesso", tipo: "RECESSO", contaLetivo: false },
    ];
    expect(diasLetivosDoCalendario({ ...calendario, eventos: comRecesso }).total).toBe(199);

    const comFesta: EventoCalendario[] = [
      ...eventos,
      { id: "y", inicio: "2027-08-21", fim: "2027-08-21", descricao: "Festa", tipo: "FESTA", contaLetivo: true },
    ];
    expect(diasLetivosDoCalendario({ ...calendario, eventos: comFesta }).total).toBe(201);

    // Sábado dentro de período de provas não vira sábado letivo.
    const provas = eventos.filter((e) => e.descricao === "Provas do Fundamental I" && e.inicio === "2027-08-16");
    expect(provas).toHaveLength(1);
    expect(diasLetivosDoCalendario(calendario).porMes[7]).toBe(22);
  });

  it("traz as datas-base de 2027 (início, Carnaval, feriados, férias e encerramento)", () => {
    const textos = eventos.map((e) => `${e.inicio} ${e.descricao}`);
    for (const trecho of [
      "2027-02-01 Início do ano letivo (Educação Infantil e Fundamental I)",
      "2027-02-09 Carnaval",
      "2027-03-26 Sexta-feira Santa",
      "2027-04-21 Tiradentes",
      "2027-05-27 Corpus Christi",
      "2027-06-24 São João",
      "2027-07-05 Férias escolares",
      "2027-07-19 Reinício das atividades escolares",
      "2027-09-07 Independência",
      "2027-10-12 Dia da Padroeira",
      "2027-11-02 Finados",
      "2027-12-10 Encerramento do ano letivo",
      "2027-12-11 Festa de encerramento (sábado letivo)",
      "2027-12-25 Natal",
    ]) {
      expect(textos.some((t) => t.includes(trecho))).toBe(true);
    }
    expect(calendario.inicioLetivo).toBe("2027-02-01");
    expect(calendario.fimLetivo).toBe("2027-12-10");
  });

  it("11/10 e 01/11 são dias letivos normais (sem recesso de emenda)", () => {
    for (const dia of ["2027-10-11", "2027-11-01"]) {
      const doDia = eventos.filter((e) => e.inicio <= dia && dia <= e.fim);
      expect(doDia.every((e) => e.contaLetivo)).toBe(true);
    }
  });

  it("grade do mês começa na segunda e pinta o dia pelo tipo mais importante", () => {
    const fevereiro = semanasDoMes(2027, 2);
    expect(fevereiro[0]).toEqual([
      "2027-02-01",
      "2027-02-02",
      "2027-02-03",
      "2027-02-04",
      "2027-02-05",
      "2027-02-06",
      "2027-02-07",
    ]);
    // Reunião durante a colônia de férias: cor da reunião, como no modelo impresso.
    expect(tipoDoDia(eventos, "2027-01-28")).toBe("REUNIAO");
    expect(tipoDoDia(eventos, "2027-01-20")).toBe("FERIAS");
    expect(tipoDoDia(eventos, "2027-02-09")).toBe("FERIADO");
    expect(tipoDoDia(eventos, "2027-03-10")).toBeNull();
  });

  it("lista do mês e rótulo dos dias como no modelo", () => {
    expect(eventosDoMes(eventos, 2027, 7).map((e) => e.descricao)).toContain("Testes do Fundamental I");
    expect(rotuloDiasEvento({ inicio: "2027-02-01", fim: "2027-02-01" })).toBe("1");
    expect(rotuloDiasEvento({ inicio: "2027-01-04", fim: "2027-01-29" })).toBe("4 a 29");
    expect(rotuloDiasEvento({ inicio: "2027-01-28", fim: "2027-01-29" })).toBe("28 e 29");
    expect(rotuloDiasEvento({ inicio: "2027-06-28", fim: "2027-07-02" })).toBe("28/06 a 02/07");
  });

  it("padrão de conta como dia letivo por tipo e validação do formulário", () => {
    expect(contaLetivoPadrao("FERIADO")).toBe(false);
    expect(contaLetivoPadrao("RECESSO")).toBe(false);
    expect(contaLetivoPadrao("FERIAS")).toBe(false);
    expect(contaLetivoPadrao("CONSELHO")).toBe(false);
    expect(contaLetivoPadrao("FESTA")).toBe(true);
    expect(contaLetivoPadrao("REUNIAO")).toBe(true);

    const valido = {
      inicio: "2027-06-19",
      fim: "2027-06-19",
      descricao: "Festa Junina (sábado letivo)",
      tipo: "FESTA",
      contaLetivo: true,
    };
    expect(salvarEventoCalendarioSchema.safeParse(valido).success).toBe(true);
    expect(salvarEventoCalendarioSchema.safeParse({ ...valido, fim: "2027-06-18" }).success).toBe(false);
    expect(salvarEventoCalendarioSchema.safeParse({ ...valido, tipo: "OUTRA" }).success).toBe(false);
  });

  it("avisa que as datas podem sofrer ajustes", () => {
    expect(OBSERVACAO_CALENDARIO).toContain("podem sofrer ajustes");
  });
});
