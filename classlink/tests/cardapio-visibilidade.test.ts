import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findMany: vi.fn() },
  classTeacher: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: {} }));
vi.mock("@/lib/push", () => ({ notifyUsers: vi.fn() }));
vi.mock("@/lib/firebase-storage", () => ({ getSignedMediaUrl: vi.fn() }));
vi.mock("@/lib/permissoes-mensagens", () => ({ perfilDoUsuario: vi.fn(async () => "familia") }));

import { escopoVisivelCardapios, turmasVisiveis } from "@/lib/cardapios-acesso";

beforeEach(() => vi.clearAllMocks());

describe("cardápio por turma", () => {
  it("família só enxerga as turmas dos filhos (5º ano nunca vê o berçário)", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([{ studentId: "a1", student: { classId: "5ano", class: { year: 2027 } } }]);
    expect(await turmasVisiveis({ sub: "pai1", role: "GUARDIAN" })).toEqual(["5ano"]);
  });

  it("família com filhos em duas turmas vê as duas, sem repetir", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "a1", student: { classId: "bercario", class: { year: 2027 } } },
      { studentId: "a2", student: { classId: "5ano", class: { year: 2027 } } },
      { studentId: "a3", student: { classId: "5ano", class: { year: 2027 } } },
    ]);
    expect(await turmasVisiveis({ sub: "pai2", role: "GUARDIAN" })).toEqual(["bercario", "5ano"]);
  });
});

describe("cardápio: fechamento do ano anterior para a família", () => {
  it("família com filho na turma de 2027: escola toda só de 2027 em diante (só-data UTC)", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "a1", student: { classId: "2ano", class: { year: 2027 } } },
    ]);
    expect(await escopoVisivelCardapios({ sub: "pai1", role: "GUARDIAN" })).toEqual({
      turmas: ["2ano"],
      desdeEscola: new Date(Date.UTC(2027, 0, 1)),
      semFilhoAtivo: false,
    });
  });

  it("família sem filho ativo não vê cardápio nenhum, nem o da escola toda", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    expect(await escopoVisivelCardapios({ sub: "pai1", role: "GUARDIAN" })).toEqual({
      turmas: [],
      desdeEscola: null,
      semFilhoAtivo: true,
    });
  });

  it("professor continua sem corte de ano, só nas turmas em que dá aula", async () => {
    prismaMock.classTeacher.findMany.mockResolvedValue([{ classId: "3ano" }]);
    expect(await escopoVisivelCardapios({ sub: "p1", role: "STAFF" })).toEqual({
      turmas: ["3ano"],
      desdeEscola: null,
      semFilhoAtivo: false,
    });
  });
});
