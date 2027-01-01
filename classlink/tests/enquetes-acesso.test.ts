import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({ enquete: { findFirst: vi.fn() }, user: { findMany: vi.fn() }, guardianStudent: { findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: {} }));
const perfis = vi.hoisted(() => new Map<string, { role: string; funcao: string | null; isCoordenacao: boolean }>());
vi.mock("@/lib/session", () => ({
  perfilDaSessao: vi.fn(async (s: { sub: string }) => perfis.get(s.sub)),
}));
const visibilidadeMock = vi.hoisted(() =>
  vi.fn(async () => ({ condicoes: [{ audience: "SCHOOL" }] as unknown[], vinculos: [] as unknown[] })),
);
vi.mock("@/lib/escopo-acesso", () => ({ visibilidadePorPublico: visibilidadeMock }));

import { carregarEnqueteVisivel, filtroDeVisibilidadeEnquetes, publicoDaEnquete, respondeEstaEnquete } from "@/lib/enquetes-acesso";

const s = (sub: string, role: string) => ({ sub, role, schoolId: "s1" }) as never;

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  visibilidadeMock.mockResolvedValue({ condicoes: [{ audience: "SCHOOL" }], vinculos: [] });
  perfis.clear();
  perfis.set("dir", { role: "ADMIN", funcao: "DIRECAO", isCoordenacao: false });
  perfis.set("sec", { role: "ADMIN", funcao: "SECRETARIA", isCoordenacao: false });
  perfis.set("coord", { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true });
  perfis.set("prof", { role: "STAFF", funcao: "PROFESSOR", isCoordenacao: false });
  perfis.set("aux", { role: "STAFF", funcao: "AUXILIAR", isCoordenacao: false });
  perfis.set("antigo", { role: "STAFF", funcao: null, isCoordenacao: false });
});

describe("quem vê quais enquetes", () => {
  it("família: só as enquetes às famílias, nunca as internas", async () => {
    expect(await filtroDeVisibilidadeEnquetes(s("g1", "GUARDIAN"))).toEqual({ interna: false, OR: [{ audience: "SCHOOL" }] });
  });

  it("professor, auxiliar e cadastro antigo sem função: só as internas", async () => {
    for (const sub of ["prof", "aux", "antigo"]) expect(await filtroDeVisibilidadeEnquetes(s(sub, "STAFF"))).toEqual({ interna: true, anoLetivo: { gte: 2026 } });
  });

  it("direção, secretaria e coordenação: todas", async () => {
    expect(await filtroDeVisibilidadeEnquetes(s("dir", "ADMIN"))).toEqual({});
    expect(await filtroDeVisibilidadeEnquetes(s("sec", "ADMIN"))).toEqual({});
    expect(await filtroDeVisibilidadeEnquetes(s("coord", "STAFF"))).toEqual({});
  });

  it("família com filho na turma de 2027: o fechamento do ano anterior passa pelo filtro (lista, detalhe e responder)", async () => {
    // Condições como visibilidadePorPublico devolve para turma de 2027: escola toda só de
    // 2027 em diante — enquete da escola toda de 2026 fica fora da lista e do detalhe.
    const condicoes = [
      { audience: "SCHOOL", anoLetivo: { in: [2027] } },
      { audience: "CLASS", classId: { in: ["2ano"] }, anoLetivo: { gte: 2027 } },
    ];
    visibilidadeMock.mockResolvedValue({ condicoes, vinculos: [] });
    expect(await filtroDeVisibilidadeEnquetes(s("g1", "GUARDIAN"))).toEqual({ interna: false, OR: condicoes });
    prismaMock.enquete.findFirst.mockResolvedValue(null);
    expect(await carregarEnqueteVisivel(s("g1", "GUARDIAN"), "e2026")).toBeNull();
    expect(prismaMock.enquete.findFirst.mock.calls[0][0].where).toEqual({
      AND: [{ id: "e2026", schoolId: "s1" }, { interna: false, OR: condicoes }],
    });
  });

  it("família sem filho ativo não vê enquete nenhuma, nem da escola toda", async () => {
    visibilidadeMock.mockResolvedValue({ condicoes: [{ audience: "CLASS", classId: { in: [] } }], vinculos: [] });
    expect(await filtroDeVisibilidadeEnquetes(s("g1", "GUARDIAN"))).toEqual({
      interna: false,
      OR: [{ audience: "CLASS", classId: { in: [] } }],
    });
  });

  it("a consulta da enquete aplica o filtro junto com a escola", async () => {
    prismaMock.enquete.findFirst.mockResolvedValue(null);
    await carregarEnqueteVisivel(s("prof", "STAFF"), "e1");
    expect(prismaMock.enquete.findFirst.mock.calls[0][0].where).toEqual({
      AND: [{ id: "e1", schoolId: "s1" }, { interna: true, anoLetivo: { gte: 2026 } }],
    });
  });
});

describe("quem responde", () => {
  it("família responde a das famílias; na interna respondem professor, auxiliar, coordenação e secretaria, menos quem criou", async () => {
    expect(await respondeEstaEnquete(s("g1", "GUARDIAN"), { interna: false })).toBe(true);
    expect(await respondeEstaEnquete(s("g1", "GUARDIAN"), { interna: true })).toBe(false);
    expect(await respondeEstaEnquete(s("prof", "STAFF"), { interna: true })).toBe(true);
    expect(await respondeEstaEnquete(s("aux", "STAFF"), { interna: true })).toBe(true);
    expect(await respondeEstaEnquete(s("prof", "STAFF"), { interna: false })).toBe(false);
    expect(await respondeEstaEnquete(s("coord", "STAFF"), { interna: true, criadoPorId: "dir" })).toBe(true);
    expect(await respondeEstaEnquete(s("sec", "ADMIN"), { interna: true, criadoPorId: "dir" })).toBe(true);
    expect(await respondeEstaEnquete(s("coord", "STAFF"), { interna: true, criadoPorId: "coord" })).toBe(false); // a própria
    expect(await respondeEstaEnquete(s("dir", "ADMIN"), { interna: true, criadoPorId: "coord" })).toBe(false);
    expect(await respondeEstaEnquete(s("sec", "ADMIN"), { interna: false })).toBe(false);
  });

  it("público da interna: equipe ativa menos a direção, com a secretaria, sem quem criou (sem famílias)", async () => {
    prismaMock.user.findMany.mockResolvedValue([{ id: "prof", name: "P" }]);
    await publicoDaEnquete({ schoolId: "s1", audience: "SCHOOL", classId: null, alunoId: null, interna: true, criadoPorId: "coord" });
    const where = prismaMock.user.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ schoolId: "s1", active: true, deletedAt: null, id: { not: "coord" } });
    expect(where.OR).toEqual([
      { role: "STAFF", funcao: null },
      { role: "STAFF", funcao: { not: "DIRECAO" } },
      { role: "ADMIN", funcao: "SECRETARIA" },
    ]);
    expect(prismaMock.guardianStudent.findMany).not.toHaveBeenCalled();
  });
});
