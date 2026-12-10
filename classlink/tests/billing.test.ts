import { describe, expect, it, vi } from "vitest";
import {
  mesReferenciaAtual,
  calcularVencimento,
  formatarDataISO,
  agoraNoFusoDaEscola,
  diaVencimentoDoAluno,
  valorProporcionalPrimeiroMes,
  valorDoBoletoDoMes,
  ajustarVencimentosFuturos,
  type BoletoParaAjusteVencimento,
} from "@/lib/billing";

describe("mesReferenciaAtual", () => {
  it("formata como AAAA-MM com zero à esquerda", () => {
    expect(mesReferenciaAtual(new Date(2026, 0, 15))).toBe("2026-01");
    expect(mesReferenciaAtual(new Date(2026, 10, 3))).toBe("2026-11");
  });
});

describe("agoraNoFusoDaEscola", () => {
  it("usa o dia/mês de Brasília (America/Sao_Paulo), não o de UTC", () => {
    vi.useFakeTimers();
    try {
      // 01/10 02:30 UTC == 30/09 23:30 em Brasília (UTC-3): para a escola, ainda é 30/09.
      vi.setSystemTime(new Date("2026-10-01T02:30:00.000Z"));
      const hoje = agoraNoFusoDaEscola();
      expect(hoje.getDate()).toBe(30);
      expect(hoje.getMonth()).toBe(8); // setembro (0-indexado)
      expect(hoje.getFullYear()).toBe(2026);
      expect(mesReferenciaAtual(hoje)).toBe("2026-09");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("calcularVencimento", () => {
  it("usa o dia informado dentro do mês de referência", () => {
    const vencimento = calcularVencimento(10, new Date(2026, 6, 1));
    expect(vencimento.getDate()).toBe(10);
    expect(vencimento.getMonth()).toBe(6);
  });

  it("nunca ultrapassa o último dia do mês (ex: fevereiro)", () => {
    const vencimento = calcularVencimento(31, new Date(2026, 1, 1)); // fevereiro/2026 (não bissexto) tem 28 dias
    expect(vencimento.getDate()).toBe(28);
    expect(vencimento.getMonth()).toBe(1);
  });
});

describe("diaVencimentoDoAluno", () => {
  it("usa o dia escolhido; sem escolha, o padrão dia 05", () => {
    expect(diaVencimentoDoAluno(10)).toBe(10);
    expect(diaVencimentoDoAluno(15, 5)).toBe(15);
    expect(diaVencimentoDoAluno(null)).toBe(5);
    expect(diaVencimentoDoAluno(undefined, null)).toBe(5);
    expect(diaVencimentoDoAluno(31)).toBe(5);
    expect(diaVencimentoDoAluno(0)).toBe(5);
  });
});

describe("proporcional do primeiro mês", () => {
  it("entra dia 15/03: 17/31 da mensalidade", () => {
    expect(valorProporcionalPrimeiroMes(3100, 15, "2027-03")).toBe(1700);
    expect(valorProporcionalPrimeiroMes(1500, 15, "2027-03")).toBe(822.58);
  });
  it("entra dia 01: mensalidade cheia; último dia: 1 dia", () => {
    expect(valorProporcionalPrimeiroMes(1500, 1, "2027-02")).toBe(1500);
    expect(valorProporcionalPrimeiroMes(2800, 28, "2027-02")).toBe(100);
  });
  it("só no mês configurado; nos seguintes, cheia", () => {
    const base = { valorCheio: 3100, diaVencimento: 15, primeiroMesProporcional: "2027-03" };
    expect(valorDoBoletoDoMes({ ...base, mesReferencia: "2027-03" })).toBe(1700);
    expect(valorDoBoletoDoMes({ ...base, mesReferencia: "2027-04" })).toBe(3100);
    expect(valorDoBoletoDoMes({ ...base, primeiroMesProporcional: null, mesReferencia: "2027-03" })).toBe(3100);
  });
});

describe("formatarDataISO", () => {
  it("retorna apenas a parte da data (YYYY-MM-DD)", () => {
    const data = new Date(Date.UTC(2026, 5, 20, 15, 30));
    expect(formatarDataISO(data)).toBe("2026-06-20");
  });
});

describe("ajustarVencimentosFuturos", () => {
  const boleto = (parcial: Partial<BoletoParaAjusteVencimento>): BoletoParaAjusteVencimento => ({
    id: "b1",
    mesReferencia: "2027-01",
    vencimento: new Date(2027, 0, 5, 12),
    status: "PENDENTE",
    codigoSolicitacao: null,
    nossoNumero: null,
    linhaDigitavel: null,
    pixCopiaCola: null,
    pagoEm: null,
    ...parcial,
  });
  const hoje = new Date(2026, 11, 28, 10); // 28/12/2026: janeiro já lançado, vencendo dia 05

  it("recalcula futuro não emitido para o novo dia, no mesmo mês de referência", () => {
    const r = ajustarVencimentosFuturos([boleto({})], 10, hoje);
    expect(r.mantidosNovoDiaPassado).toBe(0);
    expect(r.ajustes).toHaveLength(1);
    expect(r.ajustes[0].vencimento.getDate()).toBe(10);
    expect(r.ajustes[0].vencimento.getMonth()).toBe(0);
    expect(r.ajustes[0].vencimento.getFullYear()).toBe(2027);
  });

  it("não toca emitidos, pagos, vencidos, cancelados, em erro nem o que vence hoje", () => {
    const r = ajustarVencimentosFuturos(
      [
        boleto({ id: "emitido", codigoSolicitacao: "abc" }),
        boleto({ id: "linha", linhaDigitavel: "123" }),
        boleto({ id: "pago", status: "PAGO", pagoEm: new Date(2026, 11, 20) }),
        boleto({ id: "vencido", mesReferencia: "2026-12", vencimento: new Date(2026, 11, 5, 12) }),
        boleto({ id: "hoje", mesReferencia: "2026-12", vencimento: new Date(2026, 11, 28, 12) }),
        boleto({ id: "cancelado", status: "CANCELADO" }),
        boleto({ id: "erro", status: "ERRO" }),
      ],
      10,
      hoje,
    );
    expect(r.ajustes).toEqual([]);
    expect(r.mantidosNovoDiaPassado).toBe(0);
  });

  it("novo dia já passou no mês: mantém o vencimento atual e conta", () => {
    // Hoje 28/12, boleto de dezembro vencendo dia 30; trocar para dia 10 cairia no passado.
    const r = ajustarVencimentosFuturos(
      [boleto({ mesReferencia: "2026-12", vencimento: new Date(2026, 11, 30, 12) })],
      10,
      hoje,
    );
    expect(r.ajustes).toEqual([]);
    expect(r.mantidosNovoDiaPassado).toBe(1);
  });

  it("novo dia igual ao atual não conta como ajuste", () => {
    expect(ajustarVencimentosFuturos([boleto({})], 5, hoje)).toEqual({ ajustes: [], mantidosNovoDiaPassado: 0, emitidosDiaAntigo: [] });
  });
});

describe("ajustarVencimentosFuturos — já emitidos no Inter (ano todo)", () => {
  it("reporta futuros emitidos com dia antigo sem ajustar; emitido já no novo dia não entra", () => {
    const base = {
      status: "PENDENTE",
      nossoNumero: null,
      pixCopiaCola: null,
      pagoEm: null,
    } as const;
    const r = ajustarVencimentosFuturos(
      [
        { ...base, id: "jan", mesReferencia: "2027-01", vencimento: new Date(2027, 0, 5, 12), codigoSolicitacao: "x1", linhaDigitavel: "1" },
        { ...base, id: "fev", mesReferencia: "2027-02", vencimento: new Date(2027, 1, 5, 12), codigoSolicitacao: "x2", linhaDigitavel: "2" },
        { ...base, id: "mar", mesReferencia: "2027-03", vencimento: new Date(2027, 2, 10, 12), codigoSolicitacao: "x3", linhaDigitavel: "3" },
      ],
      10,
      new Date(2026, 11, 28, 10),
    );
    expect(r.ajustes).toEqual([]);
    expect(r.emitidosDiaAntigo.map((b) => b.mesReferencia)).toEqual(["2027-01", "2027-02"]);
  });
});
