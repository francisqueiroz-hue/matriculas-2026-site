import { NextRequest } from "next/server";
import { PDFDocument } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  student: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  user: { findUnique: vi.fn() },
  historicoModelo: { findUnique: vi.fn(), upsert: vi.fn() },
  historicoEscolar: { findUnique: vi.fn(), upsert: vi.fn(), create: vi.fn() },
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

import { GET, POST } from "@/app/api/historico/avulso/route";
import { MODELO_HISTORICO_PADRAO, historicoAvulsoInicial, historicoAvulsoSchema, type HistoricoAvulso } from "@/lib/historico-escolar";

const post = (corpo: unknown) =>
  POST(new NextRequest("http://t/api/historico/avulso", { method: "POST", body: JSON.stringify(corpo), headers: { "Content-Type": "application/json" } }));

/** Histórico avulso de exemplo (dados fictícios, aluno sem cadastro). */
function exemplo(): HistoricoAvulso {
  const base = historicoAvulsoInicial(MODELO_HISTORICO_PADRAO, new Date("2026-12-08T12:00:00-03:00"));
  return {
    ...base,
    aluno: {
      nome: "Maria Teste Avulsa",
      codigoInep: "123456789012",
      naturalidade: "Niterói/RJ",
      nacionalidade: "Brasileira",
      nascimento: "03/09/2015",
      filiacao: "Ana Teste e Bruno Teste",
    },
    disciplinas: base.disciplinas.map((d, i) => ({ ...d, notas: i < 7 ? ["8,0", "8,5", "8,8", "9,0", "9,2"] : ["X", "X", "X", "X", "X"] })),
    cargaHoraria: ["800", "800", "800", "800", "800"],
    frequencia: ["99%", "98%", "100%", "99%", "97%"],
    resultado: ["Aprovado", "Aprovado", "Aprovado", "Aprovado", "Aprovado"],
    estudos: MODELO_HISTORICO_PADRAO.series.map((serie, i) => ({
      serie,
      ano: String(2022 + i),
      estabelecimento: "Instituto Fokus",
      municipio: "Niterói",
    })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  atual.sub = "dir";
  prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => PERFIS[where.id] ?? null);
  prismaMock.historicoModelo.findUnique.mockResolvedValue(null);
});

describe("histórico escolar avulso (aluno sem cadastro)", () => {
  it("GET devolve o modelo da escola e o histórico em branco, sem consultar alunos", async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.modelo.cabecalho).toEqual(MODELO_HISTORICO_PADRAO.cabecalho);
    expect(d.historico.aluno.nome).toBe("");
    expect(d.historico.series).toEqual(MODELO_HISTORICO_PADRAO.series);
    expect(d.historico.disciplinas.map((x: { nome: string }) => x.nome)).toEqual(MODELO_HISTORICO_PADRAO.disciplinas);
    expect(d.historico.localData).toMatch(/^Niterói, \d+ de \w+ de \d{4}\.$/);
    expect(prismaMock.student.findMany).not.toHaveBeenCalled();
    expect(prismaMock.student.findFirst).not.toHaveBeenCalled();
  });

  it("direção e coordenação geram o PDF com os dados digitados; nada é gravado", async () => {
    for (const sub of ["dir", "coord"]) {
      atual.sub = sub;
      const r = await post({ modelo: MODELO_HISTORICO_PADRAO, historico: exemplo() });
      expect(r.status).toBe(200);
      expect(r.headers.get("content-type")).toContain("application/pdf");
      expect(r.headers.get("content-disposition")).toContain("historico-escolar-maria-teste-avulsa.pdf");
      const pdf = await PDFDocument.load(await r.arrayBuffer());
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    }
    expect(prismaMock.historicoEscolar.upsert).not.toHaveBeenCalled();
    expect(prismaMock.historicoEscolar.create).not.toHaveBeenCalled();
    expect(prismaMock.student.create).not.toHaveBeenCalled();
  });

  it("secretaria, professor e família não acessam o avulso (403 no GET e no PDF)", async () => {
    for (const sub of ["sec", "prof", "fam"]) {
      atual.sub = sub;
      expect((await GET()).status).toBe(403);
      expect((await post({ modelo: MODELO_HISTORICO_PADRAO, historico: exemplo() })).status).toBe(403);
    }
  });

  it("sem nome do aluno, recusa com mensagem legível", async () => {
    const h = exemplo();
    h.aluno.nome = "  ";
    const r = await post({ modelo: MODELO_HISTORICO_PADRAO, historico: h });
    expect(r.status).toBe(400);
    const d = await r.json();
    expect(JSON.stringify(d)).toContain("Informe o nome do aluno");
  });

  it("schema do avulso não exige studentId e confere as colunas de anos", () => {
    expect(historicoAvulsoSchema.safeParse(exemplo()).success).toBe(true);
    const quebrado = exemplo();
    quebrado.frequencia = ["99%"];
    expect(historicoAvulsoSchema.safeParse(quebrado).success).toBe(false);
  });
});
