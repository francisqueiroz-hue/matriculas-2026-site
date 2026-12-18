import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Cancelar o envio do contrato (não irá se rematricular): direção/secretaria, sem apagar nada.

const banco = vi.hoisted(() => {
  const tx = {
    contrato: {
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(async () => ({ id: "c1", status: "CANCELADO", canceladoEm: new Date(), motivoCancelamento: null })),
    },
    contratoEvento: { create: vi.fn() },
  };
  return {
    tx,
    prisma: {
      contrato: { findFirst: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: banco.prisma }));
vi.mock("@/lib/erros-servidor", () => ({ registrarErroServidor: vi.fn() }));
const push = vi.hoisted(() => ({ notifyUsers: vi.fn(async () => undefined) }));
vi.mock("@/lib/push", () => push);
vi.mock("@/lib/contratos-server", () => ({ avisadosDoContrato: vi.fn(async () => ["resp1"]) }));
const sessao = vi.hoisted(() => ({ funcao: "SECRETARIA" as string | null }));
vi.mock("@/lib/session", () => ({
  requireRole: vi.fn(async () => ({ sub: "sec1", role: "ADMIN", schoolId: "escola1", name: "Secretaria" })),
  perfilDaSessao: vi.fn(async () => ({ role: "ADMIN", funcao: sessao.funcao, isCoordenacao: false })),
  AuthError: class extends Error {
    status: number;
    constructor(message: string, status = 401) {
      super(message);
      this.status = status;
    }
  },
}));

import { PATCH } from "@/app/api/admin/contratos/[id]/cancelamento/route";
import { podeCancelarEnvioContrato, podeEnviarAssinado, proximoStatus } from "@/lib/contratos";
import { contaComoRematriculado, etapaDoAluno, mensagemCobranca } from "@/lib/rematricula-funil";

const ctx = { params: Promise.resolve({ id: "c1" }) } as never;
const req = (corpo: unknown) =>
  new NextRequest("http://t/api/admin/contratos/c1/cancelamento", { method: "PATCH", body: JSON.stringify(corpo) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessao.funcao = "SECRETARIA";
  banco.tx.contrato.updateMany.mockResolvedValue({ count: 1 });
  banco.prisma.contrato.findFirst.mockResolvedValue({
    id: "c1",
    status: "AGUARDANDO_ASSINATURA",
    statusAntesCancelamento: null,
    student: { name: "Ravi Exemplo" },
  });
});

describe("regras de cancelamento", () => {
  it("só cancela aguardando a família; assinado/completo não", () => {
    expect(podeCancelarEnvioContrato("AGUARDANDO_ASSINATURA")).toBe(true);
    expect(podeCancelarEnvioContrato("DEVOLVIDO")).toBe(true);
    for (const s of ["EM_CONFERENCIA", "AGUARDANDO_ORIGINAL", "COMPLETO", "CANCELADO"] as const) {
      expect(podeCancelarEnvioContrato(s)).toBe(false);
      expect(() => proximoStatus(s, "CANCELAR")).toThrow();
    }
  });

  it("cancelado não pode ser preenchido nem assinado; reativar volta ao status anterior", () => {
    expect(podeEnviarAssinado("CANCELADO")).toBe(false);
    expect(() => proximoStatus("CANCELADO", "ENVIAR_ASSINADO")).toThrow(/não irá se rematricular/);
    expect(() => proximoStatus("CANCELADO", "PREENCHER_DADOS")).toThrow(/não irá se rematricular/);
    expect(proximoStatus("CANCELADO", "REATIVAR", null, "DEVOLVIDO")).toBe("DEVOLVIDO");
    expect(proximoStatus("CANCELADO", "REATIVAR", null, null)).toBe("AGUARDANDO_ASSINATURA");
  });

  it("funil: cancelado é não rematrícula, não conta e não cobra", () => {
    const etapa = etapaDoAluno({ confirmou: true, contratoStatus: "CANCELADO" });
    expect(etapa).toBe("NAO_REMATRICULA");
    expect(contaComoRematriculado(etapa)).toBe(false);
    expect(mensagemCobranca("Ana", "Ravi", 2027, etapa)).toBeNull();
  });
});

describe("rota de cancelamento", () => {
  it("secretaria cancela com motivo opcional e registra quem/quando na auditoria", async () => {
    const res = await PATCH(req({ acao: "CANCELAR", motivo: "mudou de cidade" }), ctx);
    expect(res.status).toBe(200);
    const dados = banco.tx.contrato.updateMany.mock.calls[0][0];
    expect(dados.where).toEqual({ id: "c1", status: "AGUARDANDO_ASSINATURA" });
    expect(dados.data).toMatchObject({
      status: "CANCELADO",
      motivoCancelamento: "mudou de cidade",
      statusAntesCancelamento: "AGUARDANDO_ASSINATURA",
    });
    expect(dados.data.canceladoEm).toBeInstanceOf(Date);
    expect(banco.tx.contratoEvento.create.mock.calls[0][0].data).toMatchObject({
      tipo: "CANCELADO",
      usuarioId: "sec1",
    });
    expect(banco.tx.contratoEvento.create.mock.calls[0][0].data.detalhe).toMatch(/mudou de cidade/);
  });

  it("reativa contrato cancelado devolvido", async () => {
    banco.prisma.contrato.findFirst.mockResolvedValue({
      id: "c1",
      status: "CANCELADO",
      statusAntesCancelamento: "DEVOLVIDO",
      student: { name: "Ravi Exemplo" },
    });
    const res = await PATCH(req({ acao: "REATIVAR" }), ctx);
    expect(res.status).toBe(200);
    expect(banco.tx.contrato.updateMany.mock.calls[0][0].data).toMatchObject({
      status: "DEVOLVIDO",
      canceladoEm: null,
      motivoCancelamento: null,
      statusAntesCancelamento: null,
    });
    expect(banco.tx.contratoEvento.create.mock.calls[0][0].data.tipo).toBe("REATIVADO");
    expect(banco.tx.contratoEvento.create.mock.calls[0][0].data.detalhe).toMatch(/dados já guardados/);
    // Reenvio avisa a família; o contrato/dados são os mesmos (nada redigitado).
    expect(push.notifyUsers).toHaveBeenCalledWith(["resp1"], expect.objectContaining({ url: "/dashboard/contratos" }));
  });

  it("não cancela contrato completo (prova)", async () => {
    banco.prisma.contrato.findFirst.mockResolvedValue({
      id: "c1",
      status: "COMPLETO",
      statusAntesCancelamento: null,
      student: { name: "Ravi Exemplo" },
    });
    const res = await PATCH(req({ acao: "CANCELAR" }), ctx);
    expect(res.status).toBe(409);
    expect(banco.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("função fora de direção/secretaria é recusada", async () => {
    sessao.funcao = "COORDENACAO";
    const res = await PATCH(req({ acao: "CANCELAR" }), ctx);
    expect(res.status).toBe(403);
    expect(banco.prisma.$transaction).not.toHaveBeenCalled();
  });
});
