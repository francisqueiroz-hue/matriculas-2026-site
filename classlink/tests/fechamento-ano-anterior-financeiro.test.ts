import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Fechamento do ano anterior para a família no Financeiro/Contratos (Francis, 07/12/2026):
// fecha histórico concluído de ano anterior ao da turma atual de cada filho (boleto
// pago/cancelado, contrato completo), mas NÃO fecha obrigação pendente (boleto em aberto
// continua pagável; contrato pendente continua acessível até completar). Ano futuro
// (rematrícula) não fecha e a equipe (ADMIN) não é afetada. Filtro sempre por aluno.

const prismaMock = vi.hoisted(() => ({
  guardianStudent: { findMany: vi.fn(), findUnique: vi.fn() },
  boleto: { findMany: vi.fn(), findFirst: vi.fn() },
  contrato: { findMany: vi.fn(), findFirst: vi.fn() },
}));
const sessao = vi.hoisted(() => ({ atual: { sub: "g1", role: "GUARDIAN", schoolId: "s1" } }));
const baixarPdf = vi.hoisted(() => vi.fn(async () => Buffer.from("%PDF-1.7")));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", () => ({
  requireRole: vi.fn(async () => sessao.atual),
  exigirDirecaoSeAdmin: vi.fn(async () => undefined),
}));
vi.mock("@/lib/http", () => ({
  handleApiError: (e: unknown) => {
    throw e;
  },
}));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: vi.fn(async () => undefined) }));
vi.mock("@/lib/inter-completar", () => ({ completarDadosDoInter: vi.fn(async () => new Map()) }));
vi.mock("@/lib/escola-demonstracao", () => ({
  escolaEhDemonstracao: vi.fn(async () => false),
  MENSAGEM_BOLETO_DEMONSTRACAO: "demonstração",
}));
vi.mock("@/lib/banco-inter", () => ({ baixarPdfCobranca: baixarPdf }));
vi.mock("@/lib/blob-storage", () => ({ juntarPartes: vi.fn(), lerDoBlob: vi.fn(async () => null) }));

import { GET as listarBoletos } from "@/app/api/billing/boletos/route";
import { GET as baixarPdfBoleto } from "@/app/api/billing/boletos/[id]/pdf/route";
import { GET as listarContratos } from "@/app/api/contratos/route";
import { carregarContratoComAcesso } from "@/lib/contratos-server";

beforeEach(() => {
  vi.clearAllMocks();
  sessao.atual = { sub: "g1", role: "GUARDIAN", schoolId: "s1" };
  // Irmãos em anos distintos: Ana já na turma de 2027, Beto ainda na de 2026.
  prismaMock.guardianStudent.findMany.mockResolvedValue([
    { studentId: "a1", student: { classId: "t2027", class: { year: 2027 } } },
    { studentId: "a2", student: { classId: "t2026", class: { year: 2026 } } },
  ]);
  prismaMock.guardianStudent.findUnique.mockResolvedValue({ id: "v1" });
  prismaMock.boleto.findMany.mockResolvedValue([]);
  prismaMock.contrato.findMany.mockResolvedValue([]);
});

describe("GET /api/billing/boletos (lista da família)", () => {
  it("filtro por aluno: ano da turma em diante, ou ano anterior ainda em aberto", async () => {
    await listarBoletos();
    const where = prismaMock.boleto.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: "CANCELADO" });
    expect(where.OR).toEqual([
      {
        studentId: "a1",
        OR: [
          { mesReferencia: { gte: "2027-01" } },
          { mesReferencia: { lt: "2027-01" }, status: { in: ["PENDENTE", "VENCIDO", "ERRO"] } },
        ],
      },
      {
        studentId: "a2",
        OR: [
          { mesReferencia: { gte: "2026-01" } },
          { mesReferencia: { lt: "2026-01" }, status: { in: ["PENDENTE", "VENCIDO", "ERRO"] } },
        ],
      },
    ]);
  });
});

describe("GET /api/contratos (lista da família)", () => {
  it("filtro por aluno: ano da turma em diante, ou contrato ainda pendente", async () => {
    await listarContratos(new NextRequest("http://t/api/contratos"));
    const where = prismaMock.contrato.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { studentId: "a1", OR: [{ anoLetivo: { gte: 2027 } }, { status: { not: "COMPLETO" } }] },
      { studentId: "a2", OR: [{ anoLetivo: { gte: 2026 } }, { status: { not: "COMPLETO" } }] },
    ]);
  });
});

describe("GET /api/billing/boletos/[id]/pdf", () => {
  const pedir = () =>
    baixarPdfBoleto(new NextRequest("http://t/api/billing/boletos/b1/pdf"), { params: Promise.resolve({ id: "b1" }) } as never);
  const boleto = (mesReferencia: string, status: string, anoTurma: number) => ({
    id: "b1",
    studentId: "a1",
    schoolId: "s1",
    mesReferencia,
    status,
    codigoSolicitacao: "cod1",
    linhaDigitavel: "123",
    porResponsavelFinanceiro: false,
    destinatarioId: null,
    student: { class: { year: anoTurma } },
  });

  it("boleto 2026 pago ou cancelado com turma 2027: 404 para a família, sem buscar o PDF", async () => {
    prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", "PAGO", 2027));
    expect((await pedir()).status).toBe(404);
    prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", "CANCELADO", 2027));
    expect((await pedir()).status).toBe(404);
    expect(baixarPdf).not.toHaveBeenCalled();
  });

  it("boleto 2026 em aberto com turma 2027: continua pagável (PDF sai)", async () => {
    for (const status of ["PENDENTE", "VENCIDO", "ERRO"]) {
      prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", status, 2027));
      expect((await pedir()).status).toBe(200);
    }
  });

  it("boleto 2027 pago com turma 2026 (rematrícula): acessível", async () => {
    prismaMock.boleto.findFirst.mockResolvedValue(boleto("2027-01", "PAGO", 2026));
    expect((await pedir()).status).toBe(200);
  });

  it("ADMIN inalterado: boleto 2026 pago com turma 2027 continua acessível", async () => {
    sessao.atual = { sub: "adm1", role: "ADMIN", schoolId: "s1" };
    prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", "PAGO", 2027));
    expect((await pedir()).status).toBe(200);
  });
});

describe("carregarContratoComAcesso (download/dados/assinado/envio)", () => {
  const contrato = (anoLetivo: number, status: string, anoTurma: number, extra: Record<string, unknown> = {}) => ({
    id: "c1",
    studentId: "a1",
    anoLetivo,
    status,
    porResponsavelFinanceiro: false,
    destinatarioId: null,
    student: { class: { year: anoTurma } },
    ...extra,
  });
  const familia = { sub: "g1", role: "GUARDIAN", schoolId: "s1" } as never;
  const direcao = { sub: "adm1", role: "ADMIN", schoolId: "s1" } as never;

  it("contrato 2026 completo com turma 2027: fecha para a família (null → 404 nas rotas)", async () => {
    prismaMock.contrato.findFirst.mockResolvedValue(contrato(2026, "COMPLETO", 2027));
    expect(await carregarContratoComAcesso("c1", familia)).toBeNull();
  });

  it("contrato 2026 ainda pendente com turma 2027: continua acessível até completar", async () => {
    for (const status of ["AGUARDANDO_ASSINATURA", "DEVOLVIDO", "EM_CONFERENCIA", "AGUARDANDO_ORIGINAL"]) {
      prismaMock.contrato.findFirst.mockResolvedValue(contrato(2026, status, 2027));
      expect(await carregarContratoComAcesso("c1", familia)).toMatchObject({ id: "c1", status });
    }
  });

  it("contrato 2027 completo com turma 2026 (rematrícula): acessível", async () => {
    prismaMock.contrato.findFirst.mockResolvedValue(contrato(2027, "COMPLETO", 2026));
    expect(await carregarContratoComAcesso("c1", familia)).toMatchObject({ id: "c1", anoLetivo: 2027 });
  });

  it("ADMIN inalterado: contrato 2026 completo com turma 2027 continua acessível", async () => {
    prismaMock.contrato.findFirst.mockResolvedValue(contrato(2026, "COMPLETO", 2027));
    const achado = await carregarContratoComAcesso("c1", direcao);
    expect(achado).toMatchObject({ id: "c1", anoLetivo: 2026 });
    expect(achado).not.toHaveProperty("student");
  });

  it("regra do responsável financeiro continua valendo (destinatário é outro: null)", async () => {
    prismaMock.contrato.findFirst.mockResolvedValue(
      contrato(2027, "AGUARDANDO_ASSINATURA", 2026, { porResponsavelFinanceiro: true, destinatarioId: "outro" }),
    );
    expect(await carregarContratoComAcesso("c1", familia)).toBeNull();
  });
});
