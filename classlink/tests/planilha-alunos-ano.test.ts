import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Quem já passou para a turma de 2027 continua na lista da turma de 2026 dele
 * (Francis, 08/12/2026): vale para a Planilha de Alunos em PDF (ano inteiro e
 * turma só) e para o contador da lista de turmas, na mesma regra do painel.
 */
const prismaMock = vi.hoisted(() => ({
  class: { findFirst: vi.fn(), findMany: vi.fn() },
  student: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/turmas-acesso", () => ({
  ehCoordenacaoNoBanco: vi.fn(async () => false),
  exigirLecionaNaTurma: vi.fn(async () => {}),
}));
vi.mock("@/lib/session", () => ({
  requireRole: vi.fn(async () => ({ sub: "a1", role: "ADMIN", schoolId: "e1" })),
}));

import { buscarPlanilha } from "@/lib/planilha-alunos-server";
import { GET as listarTurmas } from "@/app/api/admin/classes/route";

const admin = { sub: "a1", role: "ADMIN" as const, schoolId: "e1" };

const T1_2026 = { id: "t1-2026", name: "1º Ano A", year: 2026 };
const T2_2027 = { id: "t2-2027", name: "2º Ano A", year: 2027 };

type AlunoBanco = {
  name: string; birthDate: null; turno: string | null; classId: string; schoolId: string;
  deletedAt: Date | null; turmasPorAno: { classId: string; anoLetivo: number }[];
};
const alunosNoBanco: AlunoBanco[] = [
  // Já passou para 2027; em 2026 era do 1º Ano A.
  { name: "Aluna Movida", birthDate: null, turno: "INTEGRAL", classId: T2_2027.id, schoolId: "e1", deletedAt: null,
    turmasPorAno: [{ classId: T1_2026.id, anoLetivo: 2026 }, { classId: T2_2027.id, anoLetivo: 2027 }] },
  // Sem registro de 2026: entra pela turma atual.
  { name: "Aluno Sem Registro", birthDate: null, turno: null, classId: T1_2026.id, schoolId: "e1", deletedAt: null, turmasPorAno: [] },
  { name: "Aluno Excluído", birthDate: null, turno: null, classId: T1_2026.id, schoolId: "e1", deletedAt: new Date(),
    turmasPorAno: [{ classId: T1_2026.id, anoLetivo: 2026 }] },
];

/** Banco de mentira: interpreta a busca ampla (turma atual ou registro) como o Prisma. */
function buscarAlunos({ where }: { where: { schoolId: string; OR: Record<string, unknown>[] } }) {
  const ids = new Set<string>();
  for (const cond of where.OR) {
    const direto = (cond.classId as { in?: string[] } | undefined)?.in;
    const registro = (cond.turmasPorAno as { some?: { classId: { in: string[] } } } | undefined)?.some?.classId.in;
    for (const id of direto ?? registro ?? []) ids.add(id);
  }
  return Promise.resolve(
    alunosNoBanco
      .filter(
        (a) =>
          a.schoolId === where.schoolId &&
          a.deletedAt === null &&
          (ids.has(a.classId) || a.turmasPorAno.some((r) => ids.has(r.classId))),
      )
      .sort((x, y) => x.name.localeCompare(y.name)),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.student.findMany.mockImplementation(buscarAlunos);
});

describe("planilha de alunos com quem já passou para 2027", () => {
  it("ano de 2026: a página do 1º Ano A traz a aluna movida e o sem registro, sem o excluído", async () => {
    prismaMock.class.findMany.mockResolvedValueOnce([T1_2026]);

    const planilha = await buscarPlanilha(admin, { ano: 2026 });

    expect(planilha.paginas).toHaveLength(1);
    expect(planilha.paginas[0].turma).toBe("1º Ano A");
    expect(planilha.paginas[0].alunos.map((a) => a.nome)).toEqual(["Aluna Movida", "Aluno Sem Registro"]);
    expect(planilha.paginas[0].alunos[0].horario).toBe("Integral");
  });

  it("turma só de 2026: mesma lista, sem página de corte", async () => {
    prismaMock.class.findFirst.mockResolvedValueOnce({ id: T1_2026.id, year: 2026 });
    prismaMock.class.findMany.mockResolvedValueOnce([T1_2026]);

    const planilha = await buscarPlanilha(admin, { turmaId: T1_2026.id });

    expect(planilha.datasDeCorte).toEqual([]);
    expect(planilha.paginas[0].alunos.map((a) => a.nome)).toEqual(["Aluna Movida", "Aluno Sem Registro"]);
  });

  it("ano de 2027 não muda: ela aparece na turma de 2027", async () => {
    prismaMock.class.findMany.mockResolvedValueOnce([T2_2027]);

    const planilha = await buscarPlanilha(admin, { ano: 2027 });

    expect(planilha.paginas[0].alunos.map((a) => a.nome)).toEqual(["Aluna Movida"]);
  });
});

describe("contador da lista de turmas", () => {
  it("bate com a lista: 2026 conta a movida e o sem registro (não o excluído); 2027 conta a movida", async () => {
    prismaMock.class.findMany.mockResolvedValueOnce([
      { ...T2_2027, schoolId: "e1" },
      { ...T1_2026, schoolId: "e1" },
    ]);

    const r = await listarTurmas();
    expect(r.status).toBe(200);
    const { classes } = await r.json();
    const porId = Object.fromEntries(classes.map((c: { id: string; _count: { students: number } }) => [c.id, c._count.students]));
    expect(porId).toEqual({ [T1_2026.id]: 2, [T2_2027.id]: 1 });
  });
});
