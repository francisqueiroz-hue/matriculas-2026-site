import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Trava de renovação (Francis, 07/12/2026): aluno que não quitar o contrato do ano
// anterior não renova para 2027. "Quitado" = contrato mais recente de cada ano anterior
// COMPLETO (quando há contrato) E nenhum boleto anterior em aberto
// (PENDENTE/VENCIDO/ERRO). Sem registro anterior (aluno novo), renova normalmente.

const tx = vi.hoisted(() => ({
  $queryRaw: vi.fn(async () => []),
  student: { findFirst: vi.fn(), update: vi.fn() },
  alteracaoCadastro: { createMany: vi.fn() },
  alunoTurmaAno: { upsert: vi.fn(), deleteMany: vi.fn() },
  contrato: { findMany: vi.fn(async () => [] as unknown[]) },
  boleto: { findMany: vi.fn(async () => [] as unknown[]) },
}));
const prismaMock = vi.hoisted(() => ({
  $transaction: vi.fn(),
  user: { findUnique: vi.fn() },
  solicitacaoMatricula: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  guardianStudent: { findMany: vi.fn() },
  class: { findFirst: vi.fn() },
  student: { findFirst: vi.fn() },
  contrato: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  boleto: { findMany: vi.fn(async () => [] as unknown[]) },
}));
const sessao = vi.hoisted(() => ({ atual: { sub: "g1", role: "GUARDIAN", schoolId: "s1", name: "Maria" } }));

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", () => ({
  requireRole: vi.fn(async () => sessao.atual),
  requireDirecao: vi.fn(async () => sessao.atual),
  exigirDirecaoSeAdmin: vi.fn(async () => undefined),
  AuthError: class AuthError extends Error {
    constructor(
      m: string,
      readonly status = 401,
    ) {
      super(m);
    }
  },
}));
vi.mock("@/lib/http", () => ({
  handleApiError: (e: unknown) => {
    throw e;
  },
}));
vi.mock("@/lib/exclusao", () => ({ excluirAluno: vi.fn() }));
vi.mock("@/lib/push", () => ({ notifyUsers: vi.fn(async () => undefined) }));
vi.mock("@/lib/contratos-server", () => ({
  destinoDoAluno: vi.fn(async () => ({ situacao: "UNICO", ids: ["g1"] })),
  sha256Hex: () => "hash",
}));

import { avaliarPendenciaRenovacao } from "@/lib/renovacao-pendencia-server";
import { POST as confirmarRematricula } from "@/app/api/account/rematricula/route";
import { PATCH as editarAluno } from "@/app/api/admin/students/[id]/route";
import { PATCH as atualizarSolicitacao } from "@/app/api/admin/matriculas/[id]/route";
import { POST as enviarContrato } from "@/app/api/admin/contratos/route";

const contrato = (anoLetivo: number, status: string, dia = 10) => ({
  studentId: "a1",
  anoLetivo,
  status,
  createdAt: new Date(anoLetivo, 0, dia),
});
const boleto = (mesReferencia: string, status: string) => ({ studentId: "a1", mesReferencia, status });

describe("critério de contrato quitado", () => {
  it("aluno novo, sem contrato nem boleto anterior: renova", () => {
    expect(avaliarPendenciaRenovacao("a1", 2027, [], [])).toBeNull();
  });

  it("contrato anterior completo e boletos pagos/cancelados: renova", () => {
    expect(
      avaliarPendenciaRenovacao("a1", 2027, [contrato(2026, "COMPLETO")], [boleto("2026-12", "PAGO"), boleto("2026-11", "CANCELADO")]),
    ).toBeNull();
  });

  it("contrato anterior não completo bloqueia, mesmo sem boleto em aberto", () => {
    for (const status of ["AGUARDANDO_ASSINATURA", "EM_CONFERENCIA", "AGUARDANDO_ORIGINAL", "DEVOLVIDO"]) {
      const p = avaliarPendenciaRenovacao("a1", 2027, [contrato(2026, status)], []);
      expect(p).toMatchObject({ anosPendentes: [2026], contratoNaoCompleto: true, boletosAbertos: 0 });
    }
  });

  it("boleto anterior em aberto bloqueia, mesmo com contrato completo (ou sem contrato)", () => {
    for (const status of ["PENDENTE", "VENCIDO", "ERRO"]) {
      expect(avaliarPendenciaRenovacao("a1", 2027, [contrato(2026, "COMPLETO")], [boleto("2026-12", status)])).toMatchObject({
        anosPendentes: [2026],
        contratoNaoCompleto: false,
        boletosAbertos: 1,
      });
      expect(avaliarPendenciaRenovacao("a1", 2027, [], [boleto("2026-12", status)])).not.toBeNull();
    }
  });

  it("vale o contrato mais recente do ano: devolvido refeito e completado não bloqueia", () => {
    expect(avaliarPendenciaRenovacao("a1", 2027, [contrato(2026, "DEVOLVIDO", 5), contrato(2026, "COMPLETO", 20)], [])).toBeNull();
    expect(avaliarPendenciaRenovacao("a1", 2027, [contrato(2026, "COMPLETO", 5), contrato(2026, "DEVOLVIDO", 20)], [])).not.toBeNull();
  });

  it("pendência de ano mais antigo também bloqueia; registro do ano de destino/futuro, não", () => {
    expect(avaliarPendenciaRenovacao("a1", 2027, [contrato(2025, "COMPLETO"), contrato(2026, "COMPLETO")], [boleto("2025-12", "PENDENTE")])).toMatchObject({
      anosPendentes: [2025],
    });
    expect(avaliarPendenciaRenovacao("a1", 2027, [contrato(2027, "AGUARDANDO_ASSINATURA")], [boleto("2027-01", "PENDENTE")])).toBeNull();
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  sessao.atual = { sub: "g1", role: "GUARDIAN", schoolId: "s1", name: "Maria" };
  prismaMock.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));
  prismaMock.contrato.findMany.mockResolvedValue([]);
  prismaMock.boleto.findMany.mockResolvedValue([]);
  tx.contrato.findMany.mockResolvedValue([]);
  tx.boleto.findMany.mockResolvedValue([]);
});

describe("família: POST /api/account/rematricula", () => {
  beforeEach(() => {
    prismaMock.user.findUnique.mockResolvedValue({
      name: "Maria",
      phone: "21999999999",
      schoolId: "s1",
      studentLinks: [{ student: { id: "a1", name: "Ana Souza", class: { name: "Maternal I", year: 2026 } } }],
    });
    prismaMock.solicitacaoMatricula.findFirst.mockResolvedValue(null);
    prismaMock.solicitacaoMatricula.create.mockResolvedValue({ id: "sol1" });
  });

  it("ano anterior não quitado: 409 com mensagem clara e nenhuma solicitação criada", async () => {
    prismaMock.boleto.findMany.mockResolvedValue([boleto("2026-12", "PENDENTE")]);
    const res = await confirmarRematricula();
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.error).toMatch(/Ana Souza/);
    expect(json.error).toMatch(/quitar o contrato do ano anterior com a secretaria/);
    expect(json.codigo).toBe("CONTRATO_ANTERIOR_NAO_QUITADO");
    expect(prismaMock.solicitacaoMatricula.create).not.toHaveBeenCalled();
  });

  it("quitado (ou aluno novo): registra a rematrícula normalmente", async () => {
    prismaMock.contrato.findMany.mockResolvedValue([contrato(2026, "COMPLETO")]);
    const res = await confirmarRematricula();
    expect(res.status).toBe(201);
    expect(prismaMock.solicitacaoMatricula.create).toHaveBeenCalledTimes(1);
  });
});

describe("equipe: trocar de turma para o ano seguinte", () => {
  const req = (corpo: unknown) =>
    new NextRequest("http://t/api/admin/students/a1", { method: "PATCH", body: JSON.stringify(corpo) });
  const ctx = { params: Promise.resolve({ id: "a1" }) } as never;

  beforeEach(() => {
    sessao.atual = { sub: "adm1", role: "ADMIN", schoolId: "s1", name: "Direção" };
    prismaMock.class.findFirst.mockResolvedValue({ id: "t2027", name: "Maternal II", year: 2027 });
    tx.student.findFirst.mockResolvedValue({
      id: "a1",
      name: "Ana Souza",
      birthDate: new Date(2022, 4, 1),
      codigoInep: null,
      class: { id: "t2026", name: "Maternal I", year: 2026 },
    });
    tx.student.update.mockResolvedValue({ id: "a1", classId: "t2027" });
  });

  it("ano anterior não quitado: 409 e o aluno não muda de turma", async () => {
    tx.contrato.findMany.mockResolvedValue([contrato(2026, "AGUARDANDO_ASSINATURA")]);
    const res = await editarAluno(req({ classId: "t2027" }), ctx);
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/quitar o contrato do ano anterior/);
    expect(tx.student.update).not.toHaveBeenCalled();
  });

  it("quitado: passa para a turma de 2027", async () => {
    tx.contrato.findMany.mockResolvedValue([contrato(2026, "COMPLETO")]);
    const res = await editarAluno(req({ classId: "t2027" }), ctx);
    expect(res.status).toBe(200);
    expect(tx.student.update).toHaveBeenCalledTimes(1);
    // A turma de 2026 fica registrada como a do aluno em 2026 (Notas/boletim de 2026 continuam lá).
    const gravados = tx.alunoTurmaAno.upsert.mock.calls.map((c) => (c as [{ create: unknown }])[0].create);
    expect(gravados).toEqual([
      { studentId: "a1", classId: "t2026", anoLetivo: 2026 },
      { studentId: "a1", classId: "t2027", anoLetivo: 2027 },
    ]);
  });

  it("troca dentro do mesmo ano não passa pela trava", async () => {
    prismaMock.class.findFirst.mockResolvedValue({ id: "t2026b", name: "Maternal I B", year: 2026 });
    tx.boleto.findMany.mockResolvedValue([boleto("2026-12", "PENDENTE")]);
    const res = await editarAluno(req({ classId: "t2026b" }), ctx);
    expect(res.status).toBe(200);
    expect(tx.contrato.findMany).not.toHaveBeenCalled();
  });
});

describe("equipe: marcar rematrícula como matriculado", () => {
  const req = (corpo: unknown) =>
    new NextRequest("http://t/api/admin/matriculas/sol1", { method: "PATCH", body: JSON.stringify(corpo) });
  const ctx = { params: Promise.resolve({ id: "sol1" }) } as never;

  beforeEach(() => {
    sessao.atual = { sub: "adm1", role: "ADMIN", schoolId: "s1", name: "Direção" };
    prismaMock.solicitacaoMatricula.findFirst.mockResolvedValue({
      id: "sol1",
      tipo: "REMATRICULA",
      anoLetivo: 2027,
      responsavelId: "g1",
      status: "EM_ATENDIMENTO",
      primeiroContatoEm: new Date(),
    });
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { student: { id: "a1", name: "Ana Souza", class: { year: 2026 } } },
    ]);
    prismaMock.solicitacaoMatricula.update.mockResolvedValue({ id: "sol1", status: "MATRICULADO" });
  });

  it("ano anterior não quitado: não vira Matriculado", async () => {
    prismaMock.boleto.findMany.mockResolvedValue([boleto("2026-12", "VENCIDO")]);
    const res = await atualizarSolicitacao(req({ status: "MATRICULADO" }), ctx);
    expect(res.status).toBe(409);
    expect(prismaMock.solicitacaoMatricula.update).not.toHaveBeenCalled();
  });

  it("quitado: vira Matriculado; outros status não passam pela trava", async () => {
    expect((await atualizarSolicitacao(req({ status: "MATRICULADO" }), ctx)).status).toBe(200);
    prismaMock.boleto.findMany.mockResolvedValue([boleto("2026-12", "VENCIDO")]);
    expect((await atualizarSolicitacao(req({ status: "VISITA_AGENDADA" }), ctx)).status).toBe(200);
  });
});

describe("equipe: enviar contrato do ano seguinte (individual)", () => {
  function formulario() {
    const form = new FormData();
    form.append("studentId", "a1");
    form.append("anoLetivo", "2027");
    form.append("titulo", "Contrato 2027");
    const bytes = new Uint8Array(2048);
    bytes.set(new TextEncoder().encode("%PDF-1.7"));
    form.append("file", new File([bytes as BlobPart], "contrato.pdf", { type: "application/pdf" }));
    return new NextRequest("http://t/api/admin/contratos", { method: "POST", body: form });
  }

  beforeEach(() => {
    sessao.atual = { sub: "adm1", role: "ADMIN", schoolId: "s1", name: "Direção" };
    prismaMock.student.findFirst.mockResolvedValue({ id: "a1", name: "Ana Souza", class: { year: 2026 } });
  });

  it("ano anterior não quitado: contrato 2027 não é enviado", async () => {
    prismaMock.contrato.findMany.mockResolvedValue([contrato(2026, "DEVOLVIDO")]);
    const res = await enviarContrato(formulario());
    expect(res.status).toBe(409);
    expect((await res.json()).codigo).toBe("CONTRATO_ANTERIOR_NAO_QUITADO");
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
