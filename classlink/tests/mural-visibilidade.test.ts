import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findMany: vi.fn() },
  classTeacher: { findMany: vi.fn() },
  post: { findMany: vi.fn(), findFirst: vi.fn() },
  postRead: { upsert: vi.fn(), findMany: vi.fn() },
  user: { findMany: vi.fn(), findUnique: vi.fn(async () => ({ role: "STAFF", isCoordenacao: false })) },
}));
// Visibilidade por perfil (Configurações) testada em visibilidade.test.ts; aqui, tudo liberado.
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
const sessaoMock = vi.hoisted(() => ({ atual: { sub: "u1", role: "GUARDIAN", schoolId: "s1" } as { sub: string; role: string; schoolId: string } }));
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => sessaoMock.atual),
  requireRole: vi.fn(async () => sessaoMock.atual),
  AuthError: class extends Error {},
}));
vi.mock("@prisma/client", () => ({ Prisma: { PrismaClientKnownRequestError: class extends Error {} } }));
vi.mock("@/lib/firebase-storage", () => ({ getSignedMediaUrl: vi.fn() }));
vi.mock("@/lib/push", () => ({ notifyUsers: vi.fn() }));

import { GET } from "@/app/api/posts/route";
import { POST as marcarLido } from "@/app/api/posts/[id]/read/route";
import { GET as quemLeu } from "@/app/api/posts/[id]/reads/route";
import { filtroDeVisibilidade } from "@/lib/visibilidade-posts";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const req = () => new NextRequest("http://t/api/posts");

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  sessaoMock.atual = { sub: "u1", role: "GUARDIAN", schoolId: "s1" };
  prismaMock.post.findMany.mockResolvedValue([]);
});

describe("filtroDeVisibilidade", () => {
  it("direção (null) não restringe; senão, escola toda + só as turmas informadas", () => {
    expect(filtroDeVisibilidade(null)).toEqual({});
    expect(filtroDeVisibilidade(["A"])).toEqual({ OR: [{ audience: "SCHOOL" }, { audience: "CLASS", classId: { in: ["A"] } }] });
  });
});

describe("Mural: família só vê avisos (e cardápios) da turma dos filhos", () => {
  it("lista: restringe às turmas dos filhos, sem repetir turma, e fecha o ano anterior na escola toda", async () => {
    // Filho na turma de 2027: aviso da escola toda de 2026 não aparece mais.
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "a1", student: { classId: "5ano", class: { year: 2027 } } },
      { studentId: "a2", student: { classId: "5ano", class: { year: 2027 } } },
    ]);
    await GET(req());
    const where = prismaMock.post.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { audience: "SCHOOL", anoLetivo: { in: [2027] } },
      { audience: "CLASS", classId: { in: ["5ano"] }, anoLetivo: { gte: 2027 } },
    ]);
    expect(JSON.stringify(where)).not.toContain("bercario");
  });

  it("família sem filhos ativos não vê aviso nenhum, nem da escola toda", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    await GET(req());
    const where = prismaMock.post.findMany.mock.calls[0][0].where;
    expect(where.OR).toBeUndefined();
    expect(where.id).toEqual({ in: [] });
  });

  it("professor: só as turmas em que dá aula", async () => {
    sessaoMock.atual = { sub: "p1", role: "STAFF", schoolId: "s1" };
    prismaMock.classTeacher.findMany.mockResolvedValue([{ classId: "3ano" }]);
    await GET(req());
    // Equipe não fecha ano: escola toda sem corte de data.
    expect(prismaMock.post.findMany.mock.calls[0][0].where.OR[0]).toEqual({ audience: "SCHOOL" });
    expect(prismaMock.post.findMany.mock.calls[0][0].where.OR[1]).toEqual({ audience: "CLASS", classId: { in: ["3ano"] } });
  });

  it("direção vê tudo da escola", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await GET(req());
    expect(prismaMock.post.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it("equipe sem filtro de ano: mural abre no ano corrente (cardápio de ano anterior não aparece)", async () => {
    // Relógio fixo em dez/2026: ano corrente é 2026.
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await GET(req());
    expect(prismaMock.post.findMany.mock.calls[0][0].where.anoLetivo).toBe(2026);
  });

  it("equipe escolhendo o ano arquivado ou 'todos' no filtro: respeita a escolha", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await GET(new NextRequest("http://t/api/posts?ano=2025"));
    expect(prismaMock.post.findMany.mock.calls[0][0].where.anoLetivo).toBe(2025);
    prismaMock.post.findMany.mockClear();
    await GET(new NextRequest("http://t/api/posts?ano=todos"));
    expect(prismaMock.post.findMany.mock.calls[0][0].where.anoLetivo).toBeUndefined();
  });

  it("família com ?ano= na URL: parâmetro ignorado, vale o fechamento do ano anterior", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([
      { studentId: "a1", student: { classId: "5ano", class: { year: 2027 } } },
    ]);
    await GET(new NextRequest("http://t/api/posts?ano=2026"));
    const where = prismaMock.post.findMany.mock.calls[0][0].where;
    expect(where.anoLetivo).toBeUndefined();
    expect(where.OR[0]).toEqual({ audience: "SCHOOL", anoLetivo: { in: [2027] } });
  });

  it("confirmar leitura de aviso de outra turma: 404 (a busca leva o filtro de visibilidade)", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([{ studentId: "a1", student: { classId: "5ano", class: { year: 2027 } } }]);
    prismaMock.post.findFirst.mockResolvedValue(null);
    const res = await marcarLido(req(), ctx("post-do-bercario"));
    expect(res.status).toBe(404);
    const where = prismaMock.post.findFirst.mock.calls[0][0].where;
    // A confirmação de leitura usa o mesmo filtro da lista (escola toda só de 2027 em diante).
    expect(where.OR[0]).toEqual({ audience: "SCHOOL", anoLetivo: { in: [2027] } });
    expect(where.OR[1]).toEqual({ audience: "CLASS", classId: { in: ["5ano"] }, anoLetivo: { gte: 2027 } });
    expect(prismaMock.postRead.upsert).not.toHaveBeenCalled();
  });

  it("'quem leu' de aviso de turma alheia: 404 para o professor", async () => {
    sessaoMock.atual = { sub: "p1", role: "STAFF", schoolId: "s1" };
    prismaMock.classTeacher.findMany.mockResolvedValue([{ classId: "3ano" }]);
    prismaMock.post.findFirst.mockResolvedValue(null);
    const res = await quemLeu(req(), ctx("post-de-outra-turma"));
    expect(res.status).toBe(404);
    expect(prismaMock.postRead.findMany).not.toHaveBeenCalled();
  });
});

describe("Mural: 'quem leu' mostra também quem ainda não viu", () => {
  it("lista leram (com horário) e pendentes (responsáveis da turma que não abriram)", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    prismaMock.post.findFirst.mockResolvedValue({ id: "p1", audience: "CLASS", anoLetivo: 2026, classId: "5ano" });
    prismaMock.postRead.findMany.mockResolvedValue([{ id: "r1", readAt: new Date("2026-10-14T17:05:00Z"), user: { id: "g1", name: "Ana", role: "GUARDIAN" } }]);
    prismaMock.guardianStudent.findMany.mockResolvedValue(
      ["g1", "g2"].map((id, i) => ({
        guardianId: id,
        studentId: `a${i + 1}`,
        guardian: { id, name: id === "g1" ? "Ana" : "Bruno", email: null },
        student: { id: `a${i + 1}`, name: `Aluno ${i + 1}`, classId: "5ano", class: { id: "5ano", name: "5º ano", year: 2026 }, turmasPorAno: [] },
      })),
    );

    const res = await quemLeu(req(), ctx("p1"));
    const json = await res.json();
    expect(json.reads).toHaveLength(1);
    expect(json.pendentes).toEqual([{ id: "g2", name: "Bruno" }]);
    const where = prismaMock.guardianStudent.findMany.mock.calls[0][0].where;
    expect(where.guardian).toMatchObject({ schoolId: "s1", active: true, deletedAt: null });
  });
});
