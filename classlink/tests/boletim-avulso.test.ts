import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  disciplina: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  boletimModelo: { findUnique: vi.fn(), upsert: vi.fn() },
  student: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
  nota: { findMany: vi.fn(), create: vi.fn(), upsert: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));

type Perfil = { role: "ADMIN" | "STAFF" | "GUARDIAN"; funcao: string | null; isCoordenacao: boolean };
const PERFIS: Record<string, Perfil> = {
  dir: { role: "ADMIN", funcao: "DIRECAO", isCoordenacao: false },
  sec: { role: "ADMIN", funcao: "SECRETARIA", isCoordenacao: false },
  coord: { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true },
  prof: { role: "STAFF", funcao: "PROFESSOR", isCoordenacao: false },
  fam: { role: "GUARDIAN", funcao: null, isCoordenacao: false },
};
const atual = vi.hoisted(() => ({ sub: "dir" }));
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return {
    ...real,
    requireRole: vi.fn(async (...roles: string[]) => {
      const role = PERFIS[atual.sub].role;
      if (!roles.includes(role)) throw new real.AuthError("Acesso negado", 403);
      return { sub: atual.sub, role, schoolId: "s1" };
    }),
  };
});

import { GET, POST } from "@/app/api/notas/boletim-avulso/route";
import { MODELO_PADRAO, errosDoBoletimAvulso, type BoletimAvulso } from "@/lib/boletim-modelo";

const post = (corpo: unknown) =>
  POST(new NextRequest("http://t/api/notas/boletim-avulso", { method: "POST", body: JSON.stringify(corpo), headers: { "Content-Type": "application/json" } }));

const boletim = (aluno: string): BoletimAvulso => ({
  aluno,
  turma: "5º ano",
  linhas: [
    { disciplina: "Matemática", trimestres: [{ nota: "8,5", faltas: "1" }, { nota: "7", faltas: "" }, { nota: "9", faltas: "0" }] },
    { disciplina: "Língua Portuguesa", trimestres: [{ nota: "6", faltas: "" }, { nota: "", faltas: "" }, { nota: "", faltas: "" }] },
  ],
  aulasDadas: ["60", "60", "60"],
  observacoes: "",
  localData: "Niterói, 30 de novembro de 2026.",
  professor: "Prof. Fictícia",
  coordenacao: "",
  responsavelPedagogico: "",
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  atual.sub = "dir";
  prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => PERFIS[where.id] ?? null);
  prismaMock.boletimModelo.findUnique.mockResolvedValue(null);
  prismaMock.disciplina.findMany.mockResolvedValue([{ id: "d1", nome: "Matemática" }, { id: "d2", nome: "Português" }]);
});

describe("boletim avulso (aluno sem cadastro)", () => {
  it("GET devolve modelo, disciplinas da escola e local/data, sem consultar alunos", async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.disciplinas).toEqual(["Matemática", "Português"]);
    expect(d.modelo.cabecalho).toEqual(MODELO_PADRAO.cabecalho);
    expect(d.localData).toMatch(/^Niterói, \d+ de \w+ de \d{4}\.$/);
    expect(prismaMock.student.findMany).not.toHaveBeenCalled();
  });

  it("direção e coordenação geram o PDF com o nome digitado; nada é gravado", async () => {
    for (const sub of ["dir", "coord"]) {
      atual.sub = sub;
      const r = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [boletim("Aluno Fictício Um"), boletim("Aluna Fictícia Dois")] });
      expect(r.status).toBe(200);
      expect(r.headers.get("Content-Type")).toBe("application/pdf");
      expect(r.headers.get("Cache-Control")).toContain("no-store");
      const doc = await PDFDocument.load(new Uint8Array(await r.arrayBuffer()));
      expect(doc.getPageCount()).toBe(2);
      expect(doc.getTitle()).toBe("Boletins 2026");
    }
    const um = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [boletim("Aluno Fictício Um")] });
    expect(um.headers.get("Content-Disposition")).toContain("boletim-2026-aluno-ficticio-um.pdf");
    expect(prismaMock.student.findMany).not.toHaveBeenCalled();
    expect(prismaMock.student.create).not.toHaveBeenCalled();
    expect(prismaMock.nota.create).not.toHaveBeenCalled();
    expect(prismaMock.nota.upsert).not.toHaveBeenCalled();
    expect(prismaMock.boletimModelo.upsert).not.toHaveBeenCalled();
  });

  it("secretaria, professor e família não usam", async () => {
    for (const sub of ["sec", "prof", "fam"]) {
      atual.sub = sub;
      expect((await GET()).status).toBe(403);
      expect((await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [boletim("X")] })).status).toBe(403);
    }
  });

  it("recusa sem nome, sem disciplina ou com nota inválida", async () => {
    expect((await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [boletim("  ")] })).status).toBe(400);
    expect((await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [{ ...boletim("Fulano"), linhas: [] }] })).status).toBe(400);
    const ruim = boletim("Fulano");
    ruim.linhas[0].trimestres[0].nota = "11";
    const r = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [ruim] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("Matemática, 1º trimestre");
  });

  it("errosDoBoletimAvulso aponta nome, disciplina sem nome e notas", () => {
    expect(errosDoBoletimAvulso(boletim("Fulano"))).toEqual([]);
    const b = boletim("");
    b.linhas[1].disciplina = " ";
    b.linhas[0].trimestres[2].faltas = "abc";
    const e = errosDoBoletimAvulso(b);
    expect(e[0]).toBe("Informe o nome do aluno.");
    expect(e).toContain("Há disciplina sem nome.");
    expect(e.some((x) => x.includes("faltas"))).toBe(true);
  });
});
