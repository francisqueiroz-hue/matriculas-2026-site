import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  student: { findFirst: vi.fn(), update: vi.fn() },
  boleto: { findMany: vi.fn(), update: vi.fn() },
  alteracaoCadastro: { createMany: vi.fn() },
}));
const prismaMock = vi.hoisted(() => ({ $transaction: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", () => ({
  requireDirecao: async () => ({ sub: "u1", role: "ADMIN", schoolId: "s1", name: "Direção" }),
}));
vi.mock("@/lib/billing", async (orig) => ({
  ...(await orig<typeof import("@/lib/billing")>()),
  // Hoje fixo: 28/12/2026, janeiro/2027 já lançado vencendo dia 05.
  agoraNoFusoDaEscola: () => new Date(2026, 11, 28, 10),
}));

import { PUT as salvarMensalidade } from "@/app/api/admin/students/[id]/billing/route";

const req = (corpo: unknown) =>
  new NextRequest("http://t/api/admin/students/a1/billing", { method: "PUT", body: JSON.stringify(corpo) });
const ctx = { params: Promise.resolve({ id: "a1" }) } as never;

const boleto = (parcial: Record<string, unknown>) => ({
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

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  tx.student.findFirst.mockResolvedValue({
    mensalidadeValor: "1500.00",
    bolsista: false,
    diaVencimento: 5,
    primeiroMesProporcional: null,
  });
  tx.student.update.mockImplementation(async ({ data }: { data: object }) => ({ id: "a1", ...data }));
});

describe("troca do dia de vencimento ajusta boletos futuros", () => {
  it("ajusta não emitido, reporta emitido no Inter e grava no histórico", async () => {
    tx.boleto.findMany.mockResolvedValue([
      boleto({ id: "jan" }),
      boleto({ id: "fev", mesReferencia: "2027-02", vencimento: new Date(2027, 1, 5, 12), codigoSolicitacao: "x", linhaDigitavel: "123" }),
    ]);
    const res = await salvarMensalidade(req({ mensalidadeValor: 1500, diaVencimento: 10 }), ctx);
    expect(res.status).toBe(200);
    const corpo = await res.json();
    expect(corpo.boletosAjustados).toBe(1);
    expect(corpo.boletosEmitidosDiaAntigo).toEqual([{ mesReferencia: "2027-02", vencimento: "2027-02-05" }]);
    expect(tx.boleto.update).toHaveBeenCalledTimes(1);
    const chamada = tx.boleto.update.mock.calls[0][0];
    expect(chamada.where).toEqual({ id: "jan" });
    expect(chamada.data.vencimento.getDate()).toBe(10);
    const linhas = tx.alteracaoCadastro.createMany.mock.calls[0][0].data;
    expect(linhas.map((l: { campo: string }) => l.campo)).toEqual(["diaVencimento", "boletosVencimentoAjustados"]);
    expect(linhas[1].valorNovo).toContain("1 já emitido(s) no Inter com dia antigo (2027-02)");
  });

  it("sem troca de dia, não consulta nem ajusta boletos", async () => {
    const res = await salvarMensalidade(req({ mensalidadeValor: 1500, diaVencimento: 5 }), ctx);
    const corpo = await res.json();
    expect(corpo.boletosAjustados).toBe(0);
    expect(corpo.boletosEmitidosDiaAntigo).toEqual([]);
    expect(tx.boleto.findMany).not.toHaveBeenCalled();
  });
});
