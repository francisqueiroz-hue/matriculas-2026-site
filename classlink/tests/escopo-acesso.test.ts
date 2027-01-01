import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findMany: vi.fn() },
  classTeacher: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: {} }));

import { alunosDaFamilia, anosDaFamilia, turmasDaFamilia, turmasQueAcompanha, visibilidadePorPublico } from "@/lib/escopo-acesso";

const familia = { sub: "g1", role: "GUARDIAN" };
const professor = { sub: "p1", role: "STAFF" };
const direcao = { sub: "d1", role: "ADMIN" };

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  prismaMock.guardianStudent.findMany.mockResolvedValue([
    { studentId: "a1", student: { classId: "5ano", class: { year: 2027 } } },
    { studentId: "a2", student: { classId: "5ano", class: { year: 2027 } } },
    { studentId: "a3", student: { classId: "2ano", class: { year: 2026 } } },
  ]);
  prismaMock.classTeacher.findMany.mockResolvedValue([{ classId: "3ano" }, { classId: "3ano" }, { classId: "4ano" }]);
  // Coordenação é lida do banco: c1 é coordenadora; os demais não.
  prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === "c1" ? { role: "STAFF", isCoordenacao: true } : { role: "STAFF", isCoordenacao: false },
  );
});

describe("coordenação acompanha a escola toda, como a direção", () => {
  it("turmasQueAcompanha e visibilidadePorPublico sem restrição", async () => {
    const coordenacao = { sub: "c1", role: "STAFF" };
    expect(await turmasQueAcompanha(coordenacao)).toBeNull();
    expect((await visibilidadePorPublico(coordenacao)).condicoes).toBeUndefined();
    expect(prismaMock.classTeacher.findMany).not.toHaveBeenCalled();
  });
});

describe("alunos e turmas da família", () => {
  it("só considera filhos não excluídos e devolve a turma de cada um", async () => {
    expect(await alunosDaFamilia("g1")).toEqual([
      { studentId: "a1", classId: "5ano", anoTurma: 2027, vigenteNoAno: true, anoAcesso: 2027 },
      { studentId: "a2", classId: "5ano", anoTurma: 2027, vigenteNoAno: true, anoAcesso: 2027 },
      { studentId: "a3", classId: "2ano", anoTurma: 2026, vigenteNoAno: true, anoAcesso: 2026 },
    ]);
    expect(prismaMock.guardianStudent.findMany.mock.calls[0][0].where).toEqual({
      guardianId: "g1",
      student: { deletedAt: null },
    });
  });

  it("turmas da família saem sem repetição", async () => {
    expect(await turmasDaFamilia("g1")).toEqual(["5ano", "2ano"]);
  });

  it("anos da família saem sem repetição e em ordem", async () => {
    expect(await anosDaFamilia("g1")).toEqual([2026, 2027]);
  });
});

describe("turmasQueAcompanha (Mural e Agenda)", () => {
  it("família → turmas dos filhos; professor → onde dá aula; direção → todas (null)", async () => {
    expect(await turmasQueAcompanha(familia)).toEqual(["5ano", "2ano"]);
    expect(await turmasQueAcompanha(professor)).toEqual(["3ano", "4ano"]);
    expect(await turmasQueAcompanha(direcao)).toBeNull();
  });
});

describe("visibilidadePorPublico (comunicados e enquetes)", () => {
  it("família vê escola, turmas dos filhos e só os individuais dos próprios filhos, fechando o ano anterior", async () => {
    const { condicoes, vinculos } = await visibilidadePorPublico(familia);
    const individual = (alunoId: string, ano: number) => ({ audience: "STUDENT", alunoId, anoLetivo: { gte: ano } });
    expect(condicoes).toEqual([
      // Escola toda: ano corrente e preparação do próximo (2026 e 2027 em dezembro).
      { audience: "SCHOOL", anoLetivo: { in: [2026, 2027] } },
      { audience: "CLASS", classId: { in: ["5ano", "2ano"] }, anoLetivo: { gte: 2026 } },
      // Individuais: cada filho fecha o ano anterior ao da própria turma.
      individual("a1", 2027),
      individual("a2", 2027),
      individual("a3", 2026),
    ]);
    expect(vinculos).toHaveLength(3);
  });

  it("família sem filho ativo não vê nada, nem item da escola toda", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    const { condicoes, vinculos } = await visibilidadePorPublico(familia);
    expect(vinculos).toEqual([]);
    expect(condicoes).toEqual([{ audience: "CLASS", classId: { in: [] } }]);
  });

  it("professor vê escola, suas turmas e individuais de alunos dessas turmas", async () => {
    const { condicoes, vinculos } = await visibilidadePorPublico(professor);
    expect(condicoes).toEqual([
      { audience: "SCHOOL" },
      { audience: "CLASS", classId: { in: ["3ano", "4ano"] } },
      { audience: "STUDENT", classId: { in: ["3ano", "4ano"] } },
    ]);
    expect(vinculos).toEqual([]);
  });

  it("direção não tem restrição e não consulta vínculos", async () => {
    expect(await visibilidadePorPublico(direcao)).toEqual({ condicoes: undefined, vinculos: [] });
    expect(prismaMock.guardianStudent.findMany).not.toHaveBeenCalled();
    expect(prismaMock.classTeacher.findMany).not.toHaveBeenCalled();
  });
});
