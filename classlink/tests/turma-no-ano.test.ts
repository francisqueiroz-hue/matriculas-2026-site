import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Aluno que passou para a turma de 2027 antes de fechar 2026 (caso Giovanna, 08/12/2026):
 * continua na lista de Notas do 1º ano de 2026, e lá as notas, a prova final e o boletim são de 2026.
 */
const prismaMock = vi.hoisted(() => ({
  student: { findFirst: vi.fn(), findMany: vi.fn() },
  class: { findFirst: vi.fn() },
  alunoTurmaAno: { findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  disciplina: { findMany: vi.fn(), findFirst: vi.fn() },
  nota: { findMany: vi.fn(), upsert: vi.fn() },
  resultadoProvaFinal: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  attendance: { findMany: vi.fn(), count: vi.fn(), createMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
const acesso = vi.hoisted(() => ({ leciona: true, podeVer: vi.fn(async () => {}) }));
vi.mock("@/lib/turmas-acesso", async () => {
  const { ErroDeUsuario } = await import("@/lib/erros");
  return {
    exigirPodeVerAluno: acesso.podeVer,
    exigirLecionaNaTurma: vi.fn(async (_s: unknown, _c: string, msg = "Você não leciona nesta turma.") => {
      if (!acesso.leciona) throw new ErroDeUsuario(msg, 403);
    }),
  };
});

const atual = vi.hoisted(() => ({ sessao: { sub: "u-dir", role: "ADMIN", schoolId: "s1" } }));
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return {
    ...real,
    requireSession: vi.fn(async () => atual.sessao),
    requireRole: vi.fn(async () => atual.sessao),
    requireLancarNotas: vi.fn(async () => atual.sessao),
  };
});

import { GET as boletimDoAluno, PUT as lancarNota } from "@/app/api/notas/[studentId]/route";
import { PUT as provaFinal } from "@/app/api/notas/[studentId]/prova-final/route";
import { GET as alunosDaTurma } from "@/app/api/notas/turma/[classId]/alunos/route";
import { registrarTrocaDeTurma, turmasVigentes } from "@/lib/turma-no-ano";
import { GET as chamada, POST as marcarChamada } from "@/app/api/attendance/route";

const T2026 = { id: "t1-2026", name: "1º Ano A (2026)", year: 2026 };
const T2027 = { id: "t2-2027", name: "2º Ano A (2027)", year: 2027 };
const GIOVANNA = { id: "gi", name: "Giovanna", classId: T2027.id, class: T2027 };
const ctxAluno = { params: Promise.resolve({ studentId: "gi" }) } as never;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  atual.sessao = { sub: "u-dir", role: "ADMIN", schoolId: "s1" };
  acesso.leciona = true;
  prismaMock.student.findFirst.mockResolvedValue(GIOVANNA);
  prismaMock.alunoTurmaAno.findFirst.mockImplementation(async ({ where }: { where: { classId: string } }) =>
    where.classId === T2026.id ? { class: T2026 } : null,
  );
  // Registro por ano: em 2026 a Giovanna estava no 1º Ano A (2026).
  prismaMock.alunoTurmaAno.findMany.mockImplementation(async ({ where }: { where: { anoLetivo: number } }) =>
    where.anoLetivo === 2026 ? [{ studentId: "gi", class: T2026 }] : [],
  );
  prismaMock.disciplina.findMany.mockResolvedValue([{ id: "d1", nome: "Matemática" }]);
  prismaMock.disciplina.findFirst.mockResolvedValue({ id: "d1", nome: "Matemática" });
  prismaMock.nota.findMany.mockResolvedValue([]);
  prismaMock.nota.upsert.mockResolvedValue({});
  prismaMock.resultadoProvaFinal.findMany.mockResolvedValue([]);
});

describe("tela de Notas na turma de 2026 de quem já está em 2027", () => {
  it("lista quem estudou na turma, avisando a turma atual de quem já mudou", async () => {
    prismaMock.class.findFirst.mockResolvedValue({ name: T2026.name, year: 2026 });
    prismaMock.student.findMany.mockResolvedValue([
      { id: "br", name: "Bruno", classId: T2026.id, class: { name: T2026.name, year: 2026 } },
      { id: "gi", name: "Giovanna", classId: T2027.id, class: { name: T2027.name, year: 2027 } },
    ]);
    const r = await alunosDaTurma(new NextRequest("http://t"), { params: Promise.resolve({ classId: T2026.id }) } as never);
    expect(r.status).toBe(200);
    expect((await r.json()).students).toEqual([
      { id: "br", name: "Bruno", turmaAtual: null },
      { id: "gi", name: "Giovanna", turmaAtual: "2º Ano A (2027)" },
    ]);
    // A consulta pega a turma atual OU o registro da turma no ano.
    expect(prismaMock.student.findMany.mock.calls[0][0].where).toMatchObject({
      schoolId: "s1",
      deletedAt: null,
      OR: [{ classId: T2026.id }, { turmasPorAno: { some: { classId: T2026.id } } }],
    });
  });

  it("boletim com ?turma da turma de 2026 traz as notas de 2026", async () => {
    const r = await boletimDoAluno(new NextRequest(`http://t?turma=${T2026.id}`), ctxAluno);
    expect(r.status).toBe(200);
    expect((await r.json()).student.class).toEqual(T2026);
    expect(prismaMock.nota.findMany.mock.calls[0][0].where).toEqual({ studentId: "gi", anoLetivo: 2026 });
  });

  it("família: ano corrente — 2026 até 31/12 (mesmo já na turma de 2027), só 2027 a partir de 1º/01", async () => {
    atual.sessao = { sub: "fam", role: "GUARDIAN", schoolId: "s1" };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-08T12:00:00-03:00"));
      // ?turma é ignorado para a família.
      expect((await boletimDoAluno(new NextRequest("http://t?turma=outra"), ctxAluno)).status).toBe(200);
      expect(prismaMock.nota.findMany.mock.calls[0][0].where).toEqual({ studentId: "gi", anoLetivo: 2026 });
      vi.setSystemTime(new Date("2027-01-01T00:30:00-03:00"));
      expect((await boletimDoAluno(new NextRequest("http://t"), ctxAluno)).status).toBe(200);
      expect(prismaMock.nota.findMany.mock.calls[1][0].where).toEqual({ studentId: "gi", anoLetivo: 2027 });
    } finally {
      vi.useRealTimers();
    }
    expect(acesso.podeVer).toHaveBeenCalled();
  });

  it("turma em que o aluno não estudou: 404", async () => {
    const r = await boletimDoAluno(new NextRequest("http://t?turma=outra"), ctxAluno);
    expect(r.status).toBe(404);
  });

  it("professor que não leciona na turma antiga: 403", async () => {
    atual.sessao = { sub: "prof", role: "STAFF", schoolId: "s1" };
    acesso.leciona = false;
    expect((await boletimDoAluno(new NextRequest(`http://t?turma=${T2026.id}`), ctxAluno)).status).toBe(403);
  });

  it("lançar nota com ?turma grava em 2026, não em 2027", async () => {
    const r = await lancarNota(
      new NextRequest(`http://t?disciplinaId=d1&turma=${T2026.id}`, { method: "PUT", body: JSON.stringify({ trimestre: "TERCEIRO", prova: 9 }) }),
      ctxAluno,
    );
    expect(r.status).toBe(200);
    expect(prismaMock.nota.upsert.mock.calls[0][0].where.studentId_disciplinaId_trimestre_anoLetivo.anoLetivo).toBe(2026);
  });

  it("prova final com turmaId vale para 2026", async () => {
    const r = await provaFinal(
      new NextRequest("http://t", { method: "PUT", body: JSON.stringify({ disciplinaId: "d1", aprovado: false, turmaId: T2026.id }) }),
      ctxAluno,
    );
    expect(r.status).toBe(200);
    expect(prismaMock.resultadoProvaFinal.deleteMany.mock.calls[0][0].where).toEqual({ studentId: "gi", disciplinaId: "d1", anoLetivo: 2026 });
  });
});

describe("registro da turma por ano ao trocar de turma", () => {
  const tx = () => prismaMock as never;

  it("de 2026 para 2027: guarda a turma de 2026 e grava a de 2027", async () => {
    await registrarTrocaDeTurma(tx(), "gi", T2026, T2027);
    expect(prismaMock.alunoTurmaAno.upsert.mock.calls.map((c) => c[0].create)).toEqual([
      { studentId: "gi", classId: T2026.id, anoLetivo: 2026 },
      { studentId: "gi", classId: T2027.id, anoLetivo: 2027 },
    ]);
    expect(prismaMock.alunoTurmaAno.deleteMany.mock.calls[0][0].where).toEqual({ studentId: "gi", anoLetivo: { gt: 2027 } });
  });

  it("no mesmo ano: só troca a turma daquele ano", async () => {
    const outra = { id: "t1b-2026", name: "1º Ano B", year: 2026 };
    await registrarTrocaDeTurma(tx(), "gi", T2026, outra);
    expect(prismaMock.alunoTurmaAno.upsert).toHaveBeenCalledTimes(1);
    expect(prismaMock.alunoTurmaAno.upsert.mock.calls[0][0]).toMatchObject({ update: { classId: outra.id } });
  });

  it("voltando para 2026: apaga o registro de 2027", async () => {
    await registrarTrocaDeTurma(tx(), "gi", T2027, T2026);
    expect(prismaMock.alunoTurmaAno.deleteMany.mock.calls[0][0].where).toEqual({ studentId: "gi", anoLetivo: { gt: 2026 } });
  });

  it("mesma turma: nada a gravar", async () => {
    await registrarTrocaDeTurma(tx(), "gi", T2026, T2026);
    expect(prismaMock.alunoTurmaAno.upsert).not.toHaveBeenCalled();
  });
});

describe("turma vigente (o que a família enxerga)", () => {
  const aluno = (id: string, turma: { id: string; name: string; year: number }) => ({ id, classId: turma.id, class: turma });

  it("em 2026, quem já está na turma de 2027 conta na de 2026; quem não mudou fica onde está", async () => {
    const v = await turmasVigentes([aluno("gi", T2027), aluno("br", T2026)], 2026);
    expect(v.get("gi")).toEqual(T2026);
    expect(v.get("br")).toEqual(T2026);
    // Só consulta o registro de quem está em turma de ano futuro.
    expect(prismaMock.alunoTurmaAno.findMany.mock.calls[0][0].where).toEqual({ studentId: { in: ["gi"] }, anoLetivo: 2026 });
  });

  it("em 2027, só a turma de 2027 (os dados de 2026 ficam com a escola)", async () => {
    const v = await turmasVigentes([aluno("gi", T2027)], 2027);
    expect(v.get("gi")).toEqual(T2027);
    expect(prismaMock.alunoTurmaAno.findMany).not.toHaveBeenCalled();
  });

  it("aluno novo, só com turma de 2027 (sem turma em 2026): fica na de 2027", async () => {
    const v = await turmasVigentes([aluno("novo", T2027)], 2026);
    expect(v.get("novo")).toEqual(T2027);
  });
});

describe("Frequência da turma de 2026 com quem já foi passado para 2027", () => {
  it("a chamada lista a turma toda (atuais + já passados) e traz os registros deles", async () => {
    prismaMock.class.findFirst.mockResolvedValue({ id: T2026.id, name: T2026.name, year: 2026 });
    prismaMock.student.findMany.mockResolvedValue([{ id: "br", name: "Bruno" }, { id: "gi", name: "Giovanna" }]);
    prismaMock.attendance.findMany.mockResolvedValue([{ studentId: "gi", status: "PRESENT" }]);
    const r = await chamada(new NextRequest(`http://t?classId=${T2026.id}&date=2026-12-08`));
    expect(r.status).toBe(200);
    expect((await r.json()).students).toHaveLength(2);
    expect(prismaMock.student.findMany.mock.calls[0][0].where).toMatchObject({
      OR: [{ classId: T2026.id }, { turmasPorAno: { some: { classId: T2026.id } } }],
    });
    expect(prismaMock.attendance.findMany.mock.calls[0][0].where.studentId).toEqual({ in: ["br", "gi"] });
  });

  it("marcar a chamada aceita o aluno já passado para 2027", async () => {
    prismaMock.class.findFirst.mockResolvedValue({ id: T2026.id, name: T2026.name, year: 2026 });
    prismaMock.student.findMany.mockResolvedValue([{ id: "gi" }]);
    prismaMock.attendance.count.mockResolvedValue(0);
    prismaMock.attendance.createMany.mockResolvedValue({ count: 1 });
    const r = await marcarChamada(
      new NextRequest("http://t", { method: "POST", body: JSON.stringify({ classId: T2026.id, date: "2026-12-08", marks: [{ studentId: "gi", status: "PRESENT" }] }) }),
    );
    expect(r.status).toBe(200);
    expect(prismaMock.student.findMany.mock.calls[0][0].where).toMatchObject({ OR: [{ classId: T2026.id }, { turmasPorAno: { some: { classId: T2026.id } } }] });
  });
});
