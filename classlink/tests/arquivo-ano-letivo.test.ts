import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findMany: vi.fn() },
  classTeacher: { findMany: vi.fn(async () => []) },
  user: { findUnique: vi.fn(async () => ({ role: "STAFF", isCoordenacao: false })) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: {} }));

import { anosDoSeletorArquivo, anosDoSeletorConteudo, filtrarAnosReais, resolverAnoConteudo } from "@/lib/ano-letivo";
import { visibilidadePorPublico } from "@/lib/escopo-acesso";
import { publicoDoItem } from "@/lib/publico-ano";

const familia = { sub: "g1", role: "GUARDIAN" };
const dez2026 = new Date("2026-12-18T15:00:00-03:00");
const jan2027 = new Date("2027-01-05T09:00:00-03:00");

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.alunoTurmaAno.findMany.mockResolvedValue([]);
});
afterEach(() => vi.useRealTimers());

describe("ano letivo do conteúdo novo", () => {
  it("dez/2026: prepara 2027, publica 2026 e recusa ano arquivado ou distante", () => {
    expect(resolverAnoConteudo(2027, null, dez2026)).toBe(2027);
    expect(resolverAnoConteudo(undefined, 2026, dez2026)).toBe(2026);
    expect(() => resolverAnoConteudo(2025, null, dez2026)).toThrow(/já está arquivado/);
    expect(() => resolverAnoConteudo(undefined, 2025, dez2026)).toThrow(/já está arquivado/);
    expect(() => resolverAnoConteudo(2028, null, dez2026)).toThrow(/ano corrente ou do ano seguinte/);
  });

  it("jan/2027: 2028 ainda não liberado em nenhum local (Francis, 01/01/2027)", () => {
    expect(resolverAnoConteudo(2027, null, jan2027)).toBe(2027);
    expect(() => resolverAnoConteudo(2028, null, jan2027)).toThrow(/ainda não foi liberado/);
    expect(() => resolverAnoConteudo(undefined, 2028, jan2027)).toThrow(/ainda não foi liberado/);
    expect(anosDoSeletorConteudo([2026, 2027, 2028], jan2027)).toEqual([2027]);
    expect(anosDoSeletorConteudo([2026, 2027], dez2026)).toEqual([2026, 2027]);
  });
});

describe("seletor de ano: sem arquivado inventado", () => {
  it("dez/2026 e jan/2027 mostram só 2027 e 2026 arquivado, sem 2028", () => {
    expect(anosDoSeletorArquivo(dez2026)).toEqual([2027, 2026]);
    expect(anosDoSeletorArquivo(jan2027)).toEqual([2027, 2026]);
  });

  it("anos vindos de dados: 2025/2024 fora, duplicados fora, ordem decrescente", () => {
    expect(filtrarAnosReais([2025, 2026, 2024, 2027, 2026, 2028], jan2027)).toEqual([2027, 2026]);
  });
});

describe("arquivo na virada: família", () => {
  it("jan/2027, aluno ainda na turma de 2026 (não renovou): sem escola/turma, só individual de 2027+", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(jan2027);
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "a1", student: { classId: "t2026", class: { year: 2026 } } },
    ]);
    const { condicoes, vinculos } = await visibilidadePorPublico(familia);
    expect(vinculos[0]).toMatchObject({ vigenteNoAno: false, anoAcesso: 2027 });
    expect(condicoes).toEqual([{ audience: "STUDENT", alunoId: "a1", anoLetivo: { gte: 2027 } }]);
  });

  it("jan/2027, irmão antigo não reabre 2026: escola/turma só do vínculo vigente", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(jan2027);
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "velho", student: { classId: "t2026", class: { year: 2026 } } },
      { studentId: "novo", student: { classId: "t2027", class: { year: 2027 } } },
    ]);
    const { condicoes } = await visibilidadePorPublico(familia);
    expect(condicoes).toEqual([
      { audience: "SCHOOL", anoLetivo: { in: [2027] } },
      { audience: "CLASS", classId: { in: ["t2027"] }, anoLetivo: { gte: 2027 } },
      { audience: "STUDENT", alunoId: "velho", anoLetivo: { gte: 2027 } },
      { audience: "STUDENT", alunoId: "novo", anoLetivo: { gte: 2027 } },
    ]);
  });
});

describe("público por ano (push, pendentes, lembretes)", () => {
  const vinculo = (guardianId: string, studentId: string, classId: string, year: number, anos: number[] = []) => ({
    guardianId,
    studentId,
    guardian: { id: guardianId, name: guardianId, email: null },
    student: {
      id: studentId,
      name: studentId,
      classId,
      class: { id: classId, name: classId, year },
      turmasPorAno: anos.map((anoLetivo) => ({ classId: `t${anoLetivo}`, anoLetivo })),
    },
  });

  beforeEach(() => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      vinculo("renovou", "a1", "t2027", 2027, [2026, 2027]),
      vinculo("saiu", "a2", "t2026", 2026, [2026]),
    ]);
    // Quem renovou continua na turma vigente de 2026 até 31/12/2026.
    prismaMock.alunoTurmaAno.findMany.mockResolvedValue([
      { studentId: "a1", class: { id: "t2026", name: "t2026", year: 2026 } },
    ]);
  });

  it("dez/2026: escola toda de 2027 só alcança quem já está matriculado em 2027; a de 2026, todos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(dez2026);
    const ids = async (anoLetivo: number) =>
      (await publicoDoItem({ schoolId: "s1", audience: "SCHOOL", anoLetivo })).map((p) => p.guardianId);
    expect(await ids(2027)).toEqual(["renovou"]);
    expect(await ids(2026)).toEqual(["renovou", "saiu"]);
  });

  it("jan/2027: escola toda de 2027 não alcança quem ficou na turma de 2026", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(jan2027);
    prismaMock.alunoTurmaAno.findMany.mockResolvedValue([]);
    const publico = await publicoDoItem({ schoolId: "s1", audience: "SCHOOL", anoLetivo: 2027 });
    expect(publico.map((p) => p.guardianId)).toEqual(["renovou"]);
  });
});
