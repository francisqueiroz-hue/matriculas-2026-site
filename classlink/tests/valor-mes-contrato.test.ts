import { beforeEach, describe, expect, it, vi } from "vitest";
import { condicoesDeCobranca, valorDoMesPeloContrato, type ContratoParaValor } from "@/lib/boletos-do-ano";
import { MODELO_CONTRATO_2027 } from "@/lib/contrato-modelo/tipos";

const base: ContratoParaValor = {
  anoLetivo: 2027,
  status: "COMPLETO",
  atualizadoEm: new Date("2026-11-20"),
  valores: { parcelas: 12, vencimentoDia: 5, parcelaBruta: 1638, parcelaLiquida: 1638, bolsista: false },
  primeiroUltimo: "05/01/2027 a 05/12/2027",
};

describe("valorDoMesPeloContrato", () => {
  it("contrato assinado: vale a parcela do contrato em todos os meses das parcelas", () => {
    expect(valorDoMesPeloContrato([base], "2027-01")).toEqual({ tipo: "VALOR", valor: 1638, origem: "CONTRATO_ASSINADO" });
    expect(valorDoMesPeloContrato([base], "2027-12")).toEqual({ tipo: "VALOR", valor: 1638, origem: "CONTRATO_ASSINADO" });
  });

  it("só contrato completo (renovado) gera valor: enviado aguardando assinatura não lança", () => {
    const enviado = { ...base, status: "AGUARDANDO_ASSINATURA", atualizadoEm: new Date("2026-11-25"), valores: { ...base.valores!, parcelaBruta: 1700, parcelaLiquida: 1700 } };
    expect(valorDoMesPeloContrato([enviado, base], "2027-03")).toMatchObject({ valor: 1638, origem: "CONTRATO_ASSINADO" });
    expect(valorDoMesPeloContrato([enviado], "2027-03")).toEqual({ tipo: "SEM_VALOR", motivo: "contrato de 2027 ainda não assinado" });
    for (const status of ["EM_CONFERENCIA", "AGUARDANDO_ORIGINAL", "DEVOLVIDO"]) {
      expect(valorDoMesPeloContrato([{ ...base, status }], "2027-03").tipo).toBe("SEM_VALOR");
    }
  });

  it("isento pelo contrato", () => {
    expect(valorDoMesPeloContrato([{ ...base, valores: { ...base.valores!, bolsista: true, parcelaBruta: 0, parcelaLiquida: 0 } }], "2027-01")).toEqual({ tipo: "ISENTO" });
  });

  it("sem contrato do ano, sem valor ou mês fora das parcelas: não lança (nunca usa o cadastro)", () => {
    expect(valorDoMesPeloContrato([], "2027-01")).toMatchObject({ tipo: "SEM_VALOR", motivo: "sem contrato de 2027" });
    expect(valorDoMesPeloContrato([{ ...base, anoLetivo: 2026 }], "2027-01").tipo).toBe("SEM_VALOR");
    expect(valorDoMesPeloContrato([{ ...base, valores: null }], "2027-01")).toMatchObject({ tipo: "SEM_VALOR", motivo: /sem valor/ });
    const fevADez = { ...base, valores: { ...base.valores!, parcelas: 11 }, primeiroUltimo: "05/02/2027 a 05/12/2027" };
    expect(valorDoMesPeloContrato([fevADez], "2027-01")).toMatchObject({ tipo: "SEM_VALOR", motivo: /fora das parcelas/ });
    expect(valorDoMesPeloContrato([fevADez], "2027-02").tipo).toBe("VALOR");
  });

  it("com desconto de pontualidade lança a parcela com desconto (nunca cobra a mais de quem paga em dia)", () => {
    expect(valorDoMesPeloContrato([{ ...base, valores: { ...base.valores!, parcelaBruta: 1800, parcelaLiquida: 1620 } }], "2027-05")).toMatchObject({ valor: 1620 });
  });
});

describe("condicoesDeCobranca", () => {
  const emBranco = { modelo: MODELO_CONTRATO_2027, anoLetivo: 2027, condicoes: { parcelaBruta: 0, parcelaLiquida: 0, config: { parcelas: { quantidade: 12, vencimentoDia: 10, primeiroUltimo: "" } } } };

  it("contrato da renovação assinado em branco: valor corrigido da tela de Contratos (cadastro + 9,2%), jan a dez, dia 05", () => {
    const c = condicoesDeCobranca(emBranco, { mensalidadeValor: 2074, bolsista: false });
    // 2.074,00 × 1,092 = 2.264,808 → 2.264,81; 12 × 2.264,81 = 27.177,72 (o que a tela mostra).
    expect(c).toEqual({
      anoLetivo: 2027,
      valores: { parcelas: 12, vencimentoDia: 5, parcelaBruta: 2264.81, parcelaLiquida: 2264.81, bolsista: false },
      primeiroUltimo: "05/01/2027 a 05/12/2027",
      corrigidoPeloCadastro: true,
    });
    expect(Math.round(c.valores!.parcelaBruta * 12 * 100) / 100).toBe(27177.72);
    const meses = ["2027-01", "2027-12"].map((m) => valorDoMesPeloContrato([{ ...c, status: "COMPLETO", atualizadoEm: new Date() }], m));
    expect(meses).toEqual([
      { tipo: "VALOR", valor: 2264.81, origem: "CONTRATO_ASSINADO" },
      { tipo: "VALOR", valor: 2264.81, origem: "CONTRATO_ASSINADO" },
    ]);
  });

  it("contrato com valor: vale o do contrato; bolsista, sem cadastro ou outro modelo: nunca inventa valor", () => {
    const comValor = { ...emBranco, condicoes: { parcelaBruta: 1310.4, parcelaLiquida: 1310.4, config: { parcelas: { quantidade: 12, vencimentoDia: 5, primeiroUltimo: "05/01/2027 a 05/12/2027" } } } };
    expect(condicoesDeCobranca(comValor, { mensalidadeValor: 2074, bolsista: false })).toMatchObject({ valores: { parcelaBruta: 1310.4 }, corrigidoPeloCadastro: false });
    expect(condicoesDeCobranca(emBranco, { mensalidadeValor: 2074, bolsista: true }).valores).toBeNull();
    expect(condicoesDeCobranca(emBranco, { mensalidadeValor: null, bolsista: false }).valores).toBeNull();
    expect(condicoesDeCobranca({ ...emBranco, modelo: null }, { mensalidadeValor: 2074, bolsista: false }).valores).toBeNull();
    expect(condicoesDeCobranca({ ...emBranco, anoLetivo: 2028 }, { mensalidadeValor: 2074, bolsista: false }).valores).toBeNull();
  });
});

describe("gerarBoletosDoMes com o valor do contrato", () => {
  const criar = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: `b-${data.studentId}`, ...data }));
  const alunos = [
    { id: "a1", name: "Ana", mensalidadeValor: 1500, bolsista: false, guardians: [] },
    { id: "a2", name: "Bruno", mensalidadeValor: 1200, bolsista: false, guardians: [] },
    { id: "a3", name: "Caio", mensalidadeValor: null, bolsista: false, guardians: [] },
    { id: "a4", name: "Duda", mensalidadeValor: null, bolsista: false, guardians: [] },
  ];
  const contratos = [
    { studentId: "a1", anoLetivo: 2027, status: "COMPLETO", updatedAt: new Date(), condicoes: { parcelaBruta: 1638, parcelaLiquida: 1638, config: { parcelas: { quantidade: 12, vencimentoDia: 5, primeiroUltimo: "05/01/2027 a 05/12/2027" } } } },
    { studentId: "a3", anoLetivo: 2027, status: "AGUARDANDO_ASSINATURA", updatedAt: new Date(), condicoes: { parcelaBruta: 1400, parcelaLiquida: 1400, config: { parcelas: { quantidade: 12, vencimentoDia: 5, primeiroUltimo: "05/01/2027 a 05/12/2027" } } } },
    { studentId: "a2", anoLetivo: 2027, status: "COMPLETO", modelo: MODELO_CONTRATO_2027, updatedAt: new Date(), condicoes: { parcelaBruta: 0, parcelaLiquida: 0, config: { parcelas: { quantidade: 12, vencimentoDia: 10, primeiroUltimo: "" } } } },
  ];
  const studentFindMany = vi.fn(async (args: { where: Record<string, unknown> }) => (args ? alunos : alunos));
  const contratoFindMany = vi.fn(async () => contratos);

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.doMock("@/lib/prisma", () => ({
      prisma: {
        student: { findMany: studentFindMany },
        contrato: { findMany: contratoFindMany },
        boleto: { findUnique: vi.fn(async () => null), findMany: vi.fn(async () => []), create: criar },
        school: { findUnique: vi.fn(async () => ({ demonstracao: false })) },
      },
    }));
    vi.doMock("@/lib/banco-inter", () => ({ isBancoInterConfigured: () => false, emitirCobranca: vi.fn(), consultarCobranca: vi.fn(), alunoLiberadoNoInter: () => false, seuNumeroDoBoleto: () => "x" }));
    vi.doMock("@/lib/boleto-aviso", () => ({ avisarNovoBoleto: vi.fn() }));
    vi.doMock("@/lib/contratos-server", () => ({ destinosDosAlunos: vi.fn(async () => new Map()) }));
  });

  it("janeiro/2027: valor do contrato completo; assinado em branco usa o corrigido; não assinado fica de fora", async () => {
    const { gerarBoletosDoMes } = await import("@/lib/boleto-emissao");
    const r = await gerarBoletosDoMes({ id: "s1", diaVencimentoPadrao: 5 }, "2027-01");
    const valores = Object.fromEntries(criar.mock.calls.map((c) => [c[0].data.studentId, c[0].data.valor]));
    // Bruno: cadastro 1.200 × 1,092 = 1.310,40 (contrato completo em branco).
    expect(valores).toEqual({ a1: 1638, a2: 1310.4 });
    expect(r.criados).toBe(2);
    // Caio tem contrato só enviado; Duda não tem contrato nem mensalidade (não é avisada).
    expect(r.semValorDoContrato).toEqual([{ aluno: "Caio", motivo: "contrato de 2027 ainda não assinado" }]);
    expect(studentFindMany.mock.calls[0][0].where).not.toHaveProperty("mensalidadeValor");
  });

  it("lançado em 28/12/2026 para janeiro: vence em 05/01/2027", async () => {
    const { gerarBoletosDoMes } = await import("@/lib/boleto-emissao");
    await gerarBoletosDoMes({ id: "s1", diaVencimentoPadrao: 5 }, "2027-01");
    const venc = criar.mock.calls[0][0].data.vencimento as Date;
    expect([venc.getFullYear(), venc.getMonth(), venc.getDate()]).toEqual([2027, 0, 5]);
  });

  it("dezembro/2026: segue o valor do cadastro, sem ler contrato", async () => {
    studentFindMany.mockResolvedValueOnce(alunos.filter((a) => a.mensalidadeValor !== null));
    const { gerarBoletosDoMes } = await import("@/lib/boleto-emissao");
    const r = await gerarBoletosDoMes({ id: "s1", diaVencimentoPadrao: 5 }, "2026-12");
    expect(contratoFindMany).not.toHaveBeenCalled();
    expect(studentFindMany.mock.calls[0][0].where).toMatchObject({ mensalidadeValor: { not: null } });
    expect(criar.mock.calls.map((c) => [c[0].data.studentId, c[0].data.valor])).toEqual([
      ["a1", 1500],
      ["a2", 1200],
    ]);
    expect(r.semValorDoContrato).toEqual([]);
  });
});
