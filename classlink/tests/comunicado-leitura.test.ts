import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  comunicado: { findFirst: vi.fn() },
  guardianStudent: { findMany: vi.fn() },
  respostaComunicado: { findMany: vi.fn(), count: vi.fn() },
  comunicadoLeitura: { upsert: vi.fn(), findMany: vi.fn() },
}));
// Visibilidade por perfil (Configurações) testada em visibilidade.test.ts; aqui, tudo liberado.
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: {} }));
const sessaoMock = vi.hoisted(() => ({ atual: { sub: "g1", role: "GUARDIAN", schoolId: "s1" } as { sub: string; role: string; schoolId: string } }));
vi.mock("@/lib/session", () => ({ requireSession: vi.fn(async () => sessaoMock.atual), AuthError: class extends Error {} }));
const publicoMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/comunicados", () => ({ getPublicoAlvo: publicoMock }));

import { GET } from "@/app/api/comunicados/[id]/route";
import { separarAbertura } from "@/lib/comunicado-leitura";

const ctx = { params: Promise.resolve({ id: "c1" }) } as never;
const req = () => new NextRequest("http://t/api/comunicados/c1");
const comunicado = {
  id: "c1", tipo: "CIRCULAR", titulo: "Aviso", descricao: "x", audience: "CLASS", classId: "5ano", alunoId: null,
  class: { id: "5ano", name: "5º Ano" }, aluno: null, criadoPor: { id: "d1", name: "Dir", role: "ADMIN", funcao: null, nomeParaFamilias: null },
};

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessaoMock.atual = { sub: "g1", role: "GUARDIAN", schoolId: "s1" };
  prismaMock.comunicado.findFirst.mockResolvedValue(comunicado);
  // Mesmo mock serve à visibilidade (alunosDaFamilia) e aos filhos elegíveis do detalhe.
  prismaMock.guardianStudent.findMany.mockResolvedValue([
    { studentId: "a1", student: { id: "a1", name: "Aluno", classId: "5ano", class: { year: 2027 } } },
  ]);
  prismaMock.respostaComunicado.findMany.mockResolvedValue([]);
});

describe("abertura de comunicado pela família", () => {
  it("abrir registra a leitura (upsert, 1ª abertura vale) e devolve o horário", async () => {
    const quando = new Date("2026-10-14T17:05:00Z");
    prismaMock.comunicadoLeitura.upsert.mockResolvedValue({ lidoEm: quando });
    const res = await GET(req(), ctx);
    const json = await res.json();
    expect(prismaMock.comunicadoLeitura.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { comunicadoId_userId: { comunicadoId: "c1", userId: "g1" } }, update: {} }),
    );
    expect(json.leituraEm).toBe(quando.toISOString());
  });

  it("falha ao gravar não impede a leitura", async () => {
    prismaMock.comunicadoLeitura.upsert.mockRejectedValue(new Error("db"));
    const res = await GET(req(), ctx);
    expect(res.status).toBe(200);
    expect((await res.json()).leituraEm).toBeNull();
  });

  it("responsável sem filho ativo não abre comunicado nenhum (404) e não gera leitura", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    prismaMock.comunicado.findFirst.mockResolvedValue(null);
    const res = await GET(req(), ctx);
    expect(res.status).toBe(404);
    // A busca leva a condição vazia: nem comunicado da escola toda aparece.
    expect(prismaMock.comunicado.findFirst.mock.calls[0][0].where.OR).toEqual([{ audience: "CLASS", classId: { in: [] } }]);
    expect(prismaMock.comunicadoLeitura.upsert).not.toHaveBeenCalled();
  });

  it("família com filho na turma de 2027 não abre comunicado da escola toda de 2026 (404)", async () => {
    prismaMock.comunicado.findFirst.mockResolvedValue(null);
    const res = await GET(req(), ctx);
    expect(res.status).toBe(404);
    const where = prismaMock.comunicado.findFirst.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ audience: "SCHOOL", anoLetivo: { in: [2027] } });
    expect(where.OR[1]).toEqual({ audience: "CLASS", classId: { in: ["5ano"] }, anoLetivo: { gte: 2027 } });
    expect(prismaMock.comunicadoLeitura.upsert).not.toHaveBeenCalled();
  });

  it("equipe que abre não registra leitura e vê quem abriu e quem não abriu", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    publicoMock.mockResolvedValue([
      { guardian: { id: "g1", name: "Ana" }, student: { id: "a1" } },
      { guardian: { id: "g1", name: "Ana" }, student: { id: "a2" } },
      { guardian: { id: "g2", name: "Bruno" }, student: { id: "a3" } },
    ]);
    prismaMock.respostaComunicado.count.mockResolvedValue(0);
    prismaMock.comunicadoLeitura.findMany.mockResolvedValue([{ userId: "g1", lidoEm: new Date("2026-10-14T17:05:00Z") }]);
    const res = await GET(req(), ctx);
    const json = await res.json();
    // Equipe não fecha ano: a busca do detalhe não leva condição de público.
    expect(prismaMock.comunicado.findFirst.mock.calls[0][0].where.OR).toBeUndefined();
    expect(prismaMock.comunicadoLeitura.upsert).not.toHaveBeenCalled();
    expect(json.abertura.abriram).toHaveLength(1);
    expect(json.abertura.naoAbriram).toEqual([{ id: "g2", name: "Bruno" }]);
  });
});

describe("separarAbertura", () => {
  it("uma linha por responsável, mesmo com vários filhos; ordenado", () => {
    const r = separarAbertura(
      [{ guardian: { id: "g2", name: "Zeca" } }, { guardian: { id: "g3", name: "Ana" } }, { guardian: { id: "g3", name: "Ana" } }],
      [],
    );
    expect(r.abriram).toEqual([]);
    expect(r.naoAbriram.map((p) => p.name)).toEqual(["Ana", "Zeca"]);
  });
});
