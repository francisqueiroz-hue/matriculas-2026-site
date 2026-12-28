import { describe, expect, it } from "vitest";
import {
  montarCardapios2027,
  montarEventosAgenda2027,
  segmentoDaTurma,
  semanasLetivas2027,
  visualizacaoAgenda2027,
  type EventoCalendarioSemeadura,
  type ModeloCardapio2026,
  type SegmentoCardapio,
} from "@/lib/semear-2027";
import { conteudoCardapioSchema } from "@/lib/cardapios";

/**
 * Semeadura programada de 2027 (Francis, 08/12/2026): datas do Calendário Escolar
 * 2027 na Agenda liberadas no dia 28 do mês anterior e cardápio AGENDADO de
 * cada semana de aula, em rodízio dos dois conteúdos reais de out/2026.
 */

// Recorte fiel do Calendário 2027 gravado (01/02 a 10/12, 200 dias letivos).
const CALENDARIO: EventoCalendarioSemeadura[] = [
  { inicio: "2027-01-01", fim: "2027-01-01", descricao: "Confraternização Universal", tipo: "FERIADO", contaLetivo: false },
  { inicio: "2027-01-04", fim: "2027-01-29", descricao: "Início das atividades escolares", tipo: "FERIAS", contaLetivo: false },
  { inicio: "2027-02-01", fim: "2027-02-01", descricao: "Início do ano letivo (Educação Infantil e Fundamental I)", tipo: "AULAS", contaLetivo: true },
  { inicio: "2027-02-08", fim: "2027-02-08", descricao: "Recesso escolar (Carnaval)", tipo: "RECESSO", contaLetivo: false },
  { inicio: "2027-02-09", fim: "2027-02-09", descricao: "Carnaval", tipo: "FERIADO", contaLetivo: false },
  { inicio: "2027-02-10", fim: "2027-02-12", descricao: "Recesso escolar", tipo: "RECESSO", contaLetivo: false },
  { inicio: "2027-03-26", fim: "2027-03-26", descricao: "Sexta-feira Santa", tipo: "FERIADO", contaLetivo: false },
  { inicio: "2027-05-19", fim: "2027-05-19", descricao: "Conselho de classe do Fundamental I (recesso)", tipo: "CONSELHO", contaLetivo: false },
  { inicio: "2027-07-05", fim: "2027-07-16", descricao: "Férias escolares", tipo: "FERIAS", contaLetivo: false },
  { inicio: "2027-10-11", fim: "2027-10-11", descricao: "Dia letivo normal", tipo: "OUTRO", contaLetivo: true },
  { inicio: "2027-10-12", fim: "2027-10-12", descricao: "Dia da Padroeira do Brasil", tipo: "FERIADO", contaLetivo: false },
  { inicio: "2027-12-10", fim: "2027-12-10", descricao: "Encerramento do ano letivo", tipo: "AULAS", contaLetivo: true },
  { inicio: "2027-12-11", fim: "2027-12-11", descricao: "Festa de encerramento (sábado letivo)", tipo: "FESTA", contaLetivo: true },
];

const TURMAS_2027 = [
  { id: "t1", name: "Berçário" },
  { id: "t2", name: "Maternalzinho" },
  { id: "t3", name: "Maternal I" },
  { id: "t4", name: "Maternal II" },
  { id: "t5", name: "Pré I" },
  { id: "t6", name: "Pré II" },
  { id: "t7", name: "1º Ano A (2027)" },
  { id: "t8", name: "2º Ano A (2027)" },
];

function modelo(rotulo: string): ModeloCardapio2026 {
  const dia = ["Frutas frescas", `Almoço ${rotulo}`, "Frutas frescas", `Lanche ${rotulo}`, `Jantar ${rotulo}`];
  return {
    conteudo: {
      refeicoes: ["Colação", "Almoço", "Sobremesa", "Lanche", "Jantar"],
      itens: { seg: dia, ter: dia, qua: dia, qui: dia, sex: dia },
    },
    observacoes: "Observações padrão de 2026.",
  };
}

const MODELOS: Record<SegmentoCardapio, [ModeloCardapio2026, ModeloCardapio2026]> = {
  BERCARIO: [modelo("berçário A"), modelo("berçário B")],
  MATERNAL: [modelo("maternal A"), modelo("maternal B")],
  PRE: [modelo("pré A"), modelo("pré B")],
  FUNDAMENTAL: [modelo("fundamental A"), modelo("fundamental B")],
};

describe("agenda 2027 a partir do calendário", () => {
  it("período vira evento com início/fim, liberado dia 28 do mês anterior; dia letivo normal fica fora", () => {
    const eventos = montarEventosAgenda2027(CALENDARIO);
    expect(eventos).toHaveLength(CALENDARIO.length - 1);
    // Janeiro libera 28/12/2026; fevereiro, 28/01/2027; dezembro, 28/11/2027.
    expect(visualizacaoAgenda2027("2027-01-04").toISOString()).toBe("2026-12-28T03:00:00.000Z");
    expect(visualizacaoAgenda2027("2027-02-01").toISOString()).toBe("2027-01-28T03:00:00.000Z");
    expect(visualizacaoAgenda2027("2027-12-10").toISOString()).toBe("2027-11-28T03:00:00.000Z");
    for (const e of eventos) {
      const inicio = e.startsAt.toISOString().slice(0, 10);
      expect(e.visibleFrom.getTime()).toBe(visualizacaoAgenda2027(inicio).getTime());
    }
    expect(eventos.every((e) => e.description === "Calendário Escolar 2027")).toBe(true);
    const inicioAtividades = eventos.find((e) => e.title === "Início das atividades escolares")!;
    expect(inicioAtividades.startsAt.toISOString()).toBe("2027-01-04T12:00:00.000Z");
    expect(inicioAtividades.endsAt?.toISOString()).toBe("2027-01-29T12:00:00.000Z");
    const inicio = eventos.find((e) => e.title.startsWith("Início do ano letivo"))!;
    expect(inicio.endsAt).toBeNull();
    expect(eventos.some((e) => e.title === "Dia letivo normal")).toBe(false);
  });
});

describe("semanas de aula e cardápio 2027", () => {
  const semanas = semanasLetivas2027(CALENDARIO, "2027-02-01", "2027-12-10");

  it("pula Carnaval e férias de julho; cobre 01/02 a 06/12", () => {
    const segundas = semanas.map((s) => s.semanaInicio);
    expect(segundas).not.toContain("2027-02-08");
    expect(segundas).not.toContain("2027-07-05");
    expect(segundas).not.toContain("2027-07-12");
    expect(segundas[0]).toBe("2027-02-01");
    expect(segundas.at(-1)).toBe("2027-12-06");
    // Com o calendário completo gravado são 42 semanas; este recorte só tem os
    // recessos acima, então o total aqui é o mesmo (os demais são dias soltos).
    expect(semanas).toHaveLength(42);
  });

  it("dia sem aula dentro da semana vira nota, como em 2026", () => {
    const semanaSanta = semanas.find((s) => s.semanaInicio === "2027-03-22")!;
    expect(semanaSanta.semCardapio).toEqual({ sex: "Feriado" });
    const conselho = semanas.find((s) => s.semanaInicio === "2027-05-17")!;
    expect(conselho.semCardapio).toEqual({ qua: "Conselho de classe (recesso)" });
  });

  it("segmento por nome de turma, como no cardápio da nutricionista", () => {
    expect(segmentoDaTurma("Berçário")).toBe("BERCARIO");
    expect(segmentoDaTurma("Maternalzinho")).toBe("MATERNAL");
    expect(segmentoDaTurma("Maternal I")).toBe("MATERNAL");
    // Maternal II é Educação Infantil (2 a 5 anos): mesmo cardápio do Pré.
    expect(segmentoDaTurma("Maternal II")).toBe("PRE");
    expect(segmentoDaTurma("Maternal 2")).toBe("PRE");
    expect(segmentoDaTurma("Pré I")).toBe("PRE");
    expect(segmentoDaTurma("Pré II")).toBe("PRE");
    expect(segmentoDaTurma("2º Ano A (2027)")).toBe("FUNDAMENTAL");
    expect(segmentoDaTurma("5º Ano A (2026)")).toBe("FUNDAMENTAL");
  });

  it("Maternal II recebe o conteúdo do Pré, não o do Maternal I", () => {
    const cardapios = montarCardapios2027(semanas, TURMAS_2027, MODELOS);
    const maternalII = cardapios.filter((c) => c.turma === "Maternal II");
    const preI = cardapios.filter((c) => c.turma === "Pré I");
    const maternalI = cardapios.filter((c) => c.turma === "Maternal I");
    expect(maternalII).toHaveLength(42);
    maternalII.forEach((c, i) => {
      expect(c.conteudo).toEqual(preI[i].conteudo);
      expect(c.conteudo.itens.seg).not.toEqual(maternalI[i].conteudo.itens.seg);
    });
  });

  it("quinta em branco do modelo A é reposta pelo modelo B em dia de aula", () => {
    // Modelo A com a quinta vazia (feriado na semana de 12/10/2026).
    const modelosComQuintaVazia = structuredClone(MODELOS);
    for (const segmento of Object.keys(modelosComQuintaVazia) as SegmentoCardapio[]) {
      modelosComQuintaVazia[segmento][0].conteudo.itens.qui = ["", "", "", "", ""];
    }
    const cardapios = montarCardapios2027(semanas, TURMAS_2027, modelosComQuintaVazia);
    for (const c of cardapios) {
      for (const dia of ["seg", "ter", "qua", "qui", "sex"] as const) {
        if (c.conteudo.semCardapio?.[dia]) continue;
        expect(c.conteudo.itens[dia].every((item) => item.trim() !== "")).toBe(true);
      }
    }
    // Primeira semana (modelo A): quinta de 04/02/2027 vem do modelo B.
    const primeira = cardapios.find((c) => c.turma === "Berçário" && c.semanaInicio === "2027-02-01")!;
    expect(primeira.conteudo.itens.qui[1]).toBe("Almoço berçário B");
  });

  it("dia de aula em branco nos dois modelos para a semeadura com erro", () => {
    const modelosVazios = structuredClone(MODELOS);
    modelosVazios.BERCARIO[0].conteudo.itens.qui = ["", "", "", "", ""];
    modelosVazios.BERCARIO[1].conteudo.itens.qui = ["", "", "", "", ""];
    expect(() => montarCardapios2027(semanas, TURMAS_2027, modelosVazios)).toThrow(/em branco nos dois modelos/);
  });

  it("336 cardápios (42 semanas × 8 turmas), rodízio A/B e conteúdo válido", () => {
    const cardapios = montarCardapios2027(semanas, TURMAS_2027, MODELOS);
    expect(cardapios).toHaveLength(42 * 8);
    for (const c of cardapios) {
      expect(conteudoCardapioSchema.safeParse(c.conteudo).success).toBe(true);
      expect(c.observacoes).toBe("Observações padrão de 2026.");
    }
    const bercario = cardapios.filter((c) => c.turma === "Berçário");
    expect(bercario[0].conteudo.itens.seg[1]).toBe("Almoço berçário A");
    expect(bercario[1].conteudo.itens.seg[1]).toBe("Almoço berçário B");
    expect(bercario[2].conteudo.itens.seg[1]).toBe("Almoço berçário A");
    // Semana Santa: sexta sem cardápio, itens em branco e nota de feriado.
    const semanaSanta = bercario.find((c) => c.semanaInicio === "2027-03-22")!;
    expect(semanaSanta.conteudo.semCardapio).toEqual({ sex: "Feriado" });
    expect(semanaSanta.conteudo.itens.sex.every((i) => i === "")).toBe(true);
    expect(semanaSanta.conteudo.itens.qui[1]).toContain("Almoço berçário");
  });
});
