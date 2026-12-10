import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { vencimentoDaReemissao } from "@/lib/baixa-boleto";

const tx = vi.hoisted(() => ({
  boleto: { updateMany: vi.fn() },
  boletoBaixaLog: { create: vi.fn() },
}));
const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  boleto: { findFirst: vi.fn(), findUniqueOrThrow: vi.fn(), update: vi.fn() },
  student: { findFirst: vi.fn() },
}));
const emitirMock = vi.hoisted(() => vi.fn());
const avisarMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", () => ({
  requireDirecao: async () => ({ sub: "u1", role: "ADMIN", schoolId: "s1", name: "Direção" }),
  AuthError: class AuthError extends Error {
    status = 401;
  },
}));
vi.mock("@/lib/billing", async (orig) => ({
  ...(await orig<typeof import("@/lib/billing")>()),
  agoraNoFusoDaEscola: () => new Date(2026, 11, 10, 10), // 10/12/2026
}));
vi.mock("@/lib/boleto-emissao", () => ({ emitirBoletoNoInter: emitirMock }));
vi.mock("@/lib/boleto-aviso", () => ({ avisarNovoBoleto: avisarMock }));
vi.mock("@/lib/banco-inter", () => ({ isBancoInterConfigured: () => true, alunoLiberadoNoInter: () => true }));
vi.mock("@/lib/contratos-server", () => ({ destinosDosAlunos: async () => new Map([["a1", { ids: ["g1"] }]]) }));
vi.mock("@/lib/escola-demonstracao", () => ({ escolaEhDemonstracao: async () => false }));
vi.mock("@/lib/push", () => ({ origemPublica: () => "https://app" }));

import { PATCH } from "@/app/api/admin/billing/boletos/[id]/route";

const req = (corpo: unknown) =>
  new NextRequest("http://t/api/admin/billing/boletos/b1", { method: "PATCH", body: JSON.stringify(corpo) });
const ctx = { params: Promise.resolve({ id: "b1" }) } as never;

const boletoCancelado = {
  id: "b1",
  studentId: "a1",
  schoolId: "s1",
  mesReferencia: "2027-02",
  valor: "1500.00",
  vencimento: new Date(2027, 1, 5, 12),
  status: "CANCELADO",
  codigoSolicitacao: "cod-antigo",
  nossoNumero: "123",
  linhaDigitavel: "linha",
  pixCopiaCola: "pix",
  erroDetalhe: null,
  pagoEm: null,
  valorPago: null,
  porResponsavelFinanceiro: true,
  destinatarioId: "g1",
  updatedAt: new Date(2026, 11, 9),
};

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  prismaMock.boleto.findFirst.mockResolvedValue({ ...boletoCancelado });
  prismaMock.boleto.findUniqueOrThrow.mockResolvedValue({ status: "PENDENTE" });
  prismaMock.student.findFirst.mockResolvedValue({
    name: "Ana",
    diaVencimento: 15,
    guardians: [
      {
        guardianId: "g1",
        guardian: { id: "g1", name: "Mãe", cpf: "123", enderecoCobranca: {}, active: true, phone: null, whatsappUltimaMensagemEm: null },
      },
    ],
  });
  tx.boleto.updateMany.mockResolvedValue({ count: 1 });
  emitirMock.mockResolvedValue({ ok: true });
  avisarMock.mockResolvedValue({ push: true, whatsapp: "indisponivel" });
});

describe("vencimentoDaReemissao", () => {
  const hoje = new Date(2026, 11, 10);
  it("recalcula pelo dia do aluno no mês de referência", () => {
    const v = vencimentoDaReemissao({ status: "CANCELADO", pagoEm: null, mesReferencia: "2027-02" }, 15, hoje);
    expect(v.getDate()).toBe(15);
    expect(v.getMonth()).toBe(1);
  });
  it("sem dia escolhido usa o padrão 05", () => {
    expect(vencimentoDaReemissao({ status: "CANCELADO", pagoEm: null, mesReferencia: "2027-02" }, null, hoje).getDate()).toBe(5);
  });
  it("bloqueia vencimento no passado, pago e não cancelado", () => {
    expect(() => vencimentoDaReemissao({ status: "CANCELADO", pagoEm: null, mesReferencia: "2026-12" }, 5, hoje)).toThrow(/já passou/);
    expect(() => vencimentoDaReemissao({ status: "PAGO", pagoEm: hoje, mesReferencia: "2027-02" }, 15, hoje)).toThrow(/pago/);
    expect(() => vencimentoDaReemissao({ status: "CANCELADO", pagoEm: hoje, mesReferencia: "2027-02" }, 15, hoje)).toThrow(/pago/);
    expect(() => vencimentoDaReemissao({ status: "PENDENTE", pagoEm: null, mesReferencia: "2027-02" }, 15, hoje)).toThrow(/cancelado/);
  });
});

describe("PATCH REEMITIR", () => {
  it("limpa emissão antiga, recalcula vencimento, emite título novo, avisa e registra histórico", async () => {
    const res = await PATCH(req({ acao: "REEMITIR", motivo: "Troca do dia de vencimento" }), ctx);
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo.emitido).toBe(true);
    expect(new Date(corpo.vencimento).getDate()).toBe(15);
    const dados = tx.boleto.updateMany.mock.calls[0][0].data;
    expect(dados).toMatchObject({
      status: "PENDENTE",
      codigoSolicitacao: null,
      nossoNumero: null,
      linhaDigitavel: null,
      pixCopiaCola: null,
      erroDetalhe: null,
      pagoEm: null,
      valorPago: null,
    });
    expect(dados.vencimento.getDate()).toBe(15);
    const log = tx.boletoBaixaLog.create.mock.calls[0][0].data;
    expect(log.acao).toBe("REEMITIR");
    expect(log.motivo).toContain("05/02/2027 → 15/02/2027");
    expect(emitirMock).toHaveBeenCalledTimes(1);
    expect(emitirMock.mock.calls[0][0].vencimento.getDate()).toBe(15);
    expect(avisarMock).toHaveBeenCalledTimes(1);
  });

  it("cancelado nunca emitido também reemite (reativar + emitir)", async () => {
    prismaMock.boleto.findFirst.mockResolvedValue({ ...boletoCancelado, codigoSolicitacao: null, nossoNumero: null, linhaDigitavel: null, pixCopiaCola: null });
    const res = await PATCH(req({ acao: "REEMITIR", motivo: "Reemissão" }), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).emitido).toBe(true);
  });

  it("dia já passado no mês bloqueia sem tocar no boleto", async () => {
    prismaMock.boleto.findFirst.mockResolvedValue({ ...boletoCancelado, mesReferencia: "2026-12", vencimento: new Date(2026, 11, 5, 12) });
    prismaMock.student.findFirst.mockResolvedValue({ name: "Ana", diaVencimento: 5, guardians: [] });
    const res = await PATCH(req({ acao: "REEMITIR", motivo: "Reemissão" }), ctx);
    expect(res.status).toBe(409);
    expect(tx.boleto.updateMany).not.toHaveBeenCalled();
    expect(emitirMock).not.toHaveBeenCalled();
  });
});
