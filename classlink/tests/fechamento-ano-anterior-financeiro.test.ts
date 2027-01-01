import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Fechamento do ano anterior para a família no Financeiro/Contratos (Francis, 07/12/2026):
// contrato e boleto de ano anterior ao da turma atual de cada filho ficam bloqueados em
// qualquer status (inclusive boleto em aberto e contrato pendente). Ano futuro
// (rematrícula) não fecha e a equipe (ADMIN) não é afetada. Filtro sempre por aluno.

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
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
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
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
  it("filtro por aluno: só ano da turma em diante, sem exceção para boleto em aberto", async () => {
    await listarBoletos();
    const where = prismaMock.boleto.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ not: "CANCELADO" });
    expect(where.OR).toEqual([
      { studentId: "a1", mesReferencia: { gte: "2027-01" } },
      { studentId: "a2", mesReferencia: { gte: "2026-01" } },
    ]);
  });
});

describe("GET /api/contratos (lista da família)", () => {
  it("filtro por aluno: só ano da turma em diante, sem exceção para contrato pendente", async () => {
    await listarContratos(new NextRequest("http://t/api/contratos"));
    const where = prismaMock.contrato.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { studentId: "a1", anoLetivo: { gte: 2027 } },
      { studentId: "a2", anoLetivo: { gte: 2026 } },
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

  it("boleto 2026 com turma 2027: 404 para a família em qualquer status, sem buscar o PDF", async () => {
    for (const status of ["PAGO", "CANCELADO", "PENDENTE", "VENCIDO", "ERRO"]) {
      prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", status, 2027));
      expect((await pedir()).status).toBe(404);
    }
    expect(baixarPdf).not.toHaveBeenCalled();
  });

  it("boleto 2026 em aberto com turma 2026: acesso normal continua", async () => {
    prismaMock.boleto.findFirst.mockResolvedValue(boleto("2026-12", "PENDENTE", 2026));
    expect((await pedir()).status).toBe(200);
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

  it("contrato 2026 com turma 2027: fecha para a família em qualquer status (null → 404 nas rotas)", async () => {
    for (const status of ["COMPLETO", "AGUARDANDO_ASSINATURA", "DEVOLVIDO", "EM_CONFERENCIA", "AGUARDANDO_ORIGINAL"]) {
      prismaMock.contrato.findFirst.mockResolvedValue(contrato(2026, status, 2027));
      expect(await carregarContratoComAcesso("c1", familia)).toBeNull();
    }
  });

  it("contrato 2026 pendente com turma 2026: acesso normal continua", async () => {
    prismaMock.contrato.findFirst.mockResolvedValue(contrato(2026, "AGUARDANDO_ASSINATURA", 2026));
    expect(await carregarContratoComAcesso("c1", familia)).toMatchObject({ id: "c1", anoLetivo: 2026 });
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
