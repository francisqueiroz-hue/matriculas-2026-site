import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  class: { findFirst: vi.fn() },
  student: { findMany: vi.fn() },
  classTeacher: { findFirst: vi.fn() },
  user: { findUnique: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { listarAlunosDaTurma } from "@/lib/alunos-da-turma-server";

const admin = { sub: "a1", role: "ADMIN" as const, schoolId: "e1" };
const professor = { sub: "p1", role: "STAFF" as const, schoolId: "e1" };

beforeEach(() => vi.resetAllMocks());

describe("alunos matriculados na turma (aba Turmas)", () => {
  it("direção vê nome e nascimento, ordenados por nome, com o total", async () => {
    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "t2027", name: "1º Ano A", year: 2027 });
    prismaMock.student.findMany.mockResolvedValueOnce([
      { id: "s1", name: "Ana Clara Souza", birthDate: new Date("2020-03-10T00:00:00Z") },
      { id: "s2", name: "João Pedro Conceição", birthDate: null },
    ]);

    const resultado = await listarAlunosDaTurma(admin, "t2027");

    expect(resultado.turma).toEqual({ id: "t2027", name: "1º Ano A", year: 2027 });
    expect(resultado.total).toBe(2);
    expect(resultado.alunos.map((a) => a.name)).toEqual(["Ana Clara Souza", "João Pedro Conceição"]);
    expect(prismaMock.student.findMany).toHaveBeenCalledWith({
      where: {
        schoolId: "e1",
        deletedAt: null,
        OR: [
          { turmasPorAno: { some: { classId: "t2027", anoLetivo: 2027 } } },
          { classId: "t2027", turmasPorAno: { none: { anoLetivo: 2027 } } },
        ],
      },
      select: { id: true, name: true, birthDate: true, turno: true },
      orderBy: { name: "asc" },
    });
    // Direção não precisa de vínculo de professor com a turma.
    expect(prismaMock.classTeacher.findFirst).not.toHaveBeenCalled();
  });

  it("turma de outro ano não mistura: mesmo nome, anos diferentes, listas separadas", async () => {
    // Banco de mentira: a consulta filtra pelo classId, como o Prisma faria.
    const alunosNoBanco = [
      { id: "s26", name: "Aluno de 2026", birthDate: null, turno: null, classId: "t2026", schoolId: "e1", deletedAt: null },
      { id: "s27", name: "Aluno de 2027", birthDate: null, turno: null, classId: "t2027", schoolId: "e1", deletedAt: null },
      { id: "sExcluido", name: "Aluno excluído", birthDate: null, turno: null, classId: "t2027", schoolId: "e1", deletedAt: new Date() },
    ];
    prismaMock.student.findMany.mockImplementation(
      async ({ where }: { where: { schoolId: string; OR: { classId?: string }[] } }) => {
        const classId = where.OR.find((c) => c.classId)?.classId;
        return alunosNoBanco
          .filter((a) => a.classId === classId && a.schoolId === where.schoolId && a.deletedAt === null)
          .map(({ id, name, birthDate, turno }) => ({ id, name, birthDate, turno: turno ?? null }));
      },
    );

    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "t2027", name: "1º Ano A", year: 2027 });
    const de2027 = await listarAlunosDaTurma(admin, "t2027");
    expect(de2027.alunos.map((a) => a.name)).toEqual(["Aluno de 2027"]);
    expect(de2027.total).toBe(1);

    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "t2026", name: "1º Ano A", year: 2026 });
    const de2026 = await listarAlunosDaTurma(admin, "t2026");
    expect(de2026.alunos.map((a) => a.name)).toEqual(["Aluno de 2026"]);
  });

  it("quem já passou para 2027 continua na turma de 2026; sem registro entra pela atual; excluído não entra; sem duplicar", async () => {
    // Banco de mentira interpretando a condição da consulta como o Prisma faria.
    type AlunoBanco = {
      id: string; name: string; birthDate: null; turno: null; classId: string; schoolId: string;
      deletedAt: Date | null; turmasPorAno: { classId: string; anoLetivo: number }[];
    };
    const alunosNoBanco: AlunoBanco[] = [
      // Já passou para o 2º ano de 2027, mas em 2026 era do 1º Ano A.
      { id: "movida", name: "Aluna Movida", birthDate: null, turno: null, classId: "t2-2027", schoolId: "e1", deletedAt: null,
        turmasPorAno: [{ classId: "t1-2026", anoLetivo: 2026 }, { classId: "t2-2027", anoLetivo: 2027 }] },
      // Sem registro de 2026: entra pela turma atual.
      { id: "semRegistro", name: "Aluno Sem Registro", birthDate: null, turno: null, classId: "t1-2026", schoolId: "e1", deletedAt: null, turmasPorAno: [] },
      // Nos dois critérios (atual e registro de 2026 na mesma turma): uma vez só.
      { id: "ambos", name: "Aluno Nos Dois", birthDate: null, turno: null, classId: "t1-2026", schoolId: "e1", deletedAt: null,
        turmasPorAno: [{ classId: "t1-2026", anoLetivo: 2026 }] },
      // Registro de 2026 em outra turma: o registro manda, não entra nesta.
      { id: "outra", name: "Aluno De Outra", birthDate: null, turno: null, classId: "t1-2026", schoolId: "e1", deletedAt: null,
        turmasPorAno: [{ classId: "t1b-2026", anoLetivo: 2026 }] },
      { id: "excluido", name: "Aluno Excluído", birthDate: null, turno: null, classId: "t1-2026", schoolId: "e1", deletedAt: new Date(),
        turmasPorAno: [{ classId: "t1-2026", anoLetivo: 2026 }] },
    ];
    const casa = (a: AlunoBanco, cond: Record<string, unknown>): boolean => {
      if ("turmasPorAno" in cond && !("classId" in cond)) {
        const some = (cond.turmasPorAno as { some: { classId: string; anoLetivo: number } }).some;
        return a.turmasPorAno.some((r) => r.classId === some.classId && r.anoLetivo === some.anoLetivo);
      }
      const none = (cond.turmasPorAno as { none: { anoLetivo: number } }).none;
      return a.classId === cond.classId && !a.turmasPorAno.some((r) => r.anoLetivo === none.anoLetivo);
    };
    prismaMock.student.findMany.mockImplementation(
      async ({ where }: { where: { schoolId: string; OR: Record<string, unknown>[] } }) =>
        alunosNoBanco
          .filter((a) => a.schoolId === where.schoolId && a.deletedAt === null && where.OR.some((c) => casa(a, c)))
          .sort((x, y) => x.name.localeCompare(y.name))
          .map(({ id, name, birthDate, turno }) => ({ id, name, birthDate, turno })),
    );

    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "t1-2026", name: "1º Ano A", year: 2026 });
    const de2026 = await listarAlunosDaTurma(admin, "t1-2026");
    expect(de2026.alunos.map((a) => a.name)).toEqual(["Aluna Movida", "Aluno Nos Dois", "Aluno Sem Registro"]);
    expect(de2026.total).toBe(3);

    // E ela também aparece na turma dela de 2027.
    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "t2-2027", name: "2º Ano A", year: 2027 });
    const de2027 = await listarAlunosDaTurma(admin, "t2-2027");
    expect(de2027.alunos.map((a) => a.name)).toEqual(["Aluna Movida"]);
    expect(de2027.total).toBe(1);
  });

  it("turma sem alunos devolve lista vazia e total zero", async () => {
    prismaMock.class.findFirst.mockResolvedValueOnce({ id: "tVazia", name: "Berçário", year: 2027 });
    prismaMock.student.findMany.mockResolvedValueOnce([]);

    const resultado = await listarAlunosDaTurma(admin, "tVazia");
    expect(resultado.alunos).toEqual([]);
    expect(resultado.total).toBe(0);
  });

  it("turma de outra escola (ou inexistente) dá 404 e não busca alunos", async () => {
    prismaMock.class.findFirst.mockResolvedValueOnce(null);

    await expect(listarAlunosDaTurma(admin, "tOutraEscola")).rejects.toMatchObject({ status: 404 });
    expect(prismaMock.class.findFirst).toHaveBeenCalledWith({
      where: { id: "tOutraEscola", schoolId: "e1" },
      select: { id: true, name: true, year: true },
    });
    expect(prismaMock.student.findMany).not.toHaveBeenCalled();
  });

  it("professor só vê a turma em que leciona; coordenação vê todas", async () => {
    prismaMock.class.findFirst.mockResolvedValue({ id: "t2027", name: "Pré I", year: 2027 });
    prismaMock.student.findMany.mockResolvedValue([]);

    // Professor sem vínculo e sem coordenação: 403.
    prismaMock.classTeacher.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.findUnique.mockResolvedValueOnce({ role: "STAFF", isCoordenacao: false });
    await expect(listarAlunosDaTurma(professor, "t2027")).rejects.toMatchObject({ status: 403 });

    // Professor da turma: passa.
    prismaMock.classTeacher.findFirst.mockResolvedValueOnce({ id: "v1" });
    await expect(listarAlunosDaTurma(professor, "t2027")).resolves.toMatchObject({ total: 0 });

    // Coordenação (STAFF com isCoordenacao): passa sem lecionar na turma.
    prismaMock.classTeacher.findFirst.mockResolvedValueOnce(null);
    prismaMock.user.findUnique.mockResolvedValueOnce({ role: "STAFF", isCoordenacao: true });
    await expect(listarAlunosDaTurma(professor, "t2027")).resolves.toMatchObject({ total: 0 });
  });
});
