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
import { MODELO_PADRAO, avisosDoBoletimAvulso, avulsoParaEditavel, calcularLinhas, errosDoBoletimAvulso, notaDoTrimestreAvulso, type BoletimAvulso } from "@/lib/boletim-modelo";

const post = (corpo: unknown) =>
  POST(new NextRequest("http://t/api/notas/boletim-avulso", { method: "POST", body: JSON.stringify(corpo), headers: { "Content-Type": "application/json" } }));

const t = (trabalho: string, teste: string, prova: string, faltas: string) => ({ trabalho, teste, prova, faltas });

const boletim = (aluno: string): BoletimAvulso => ({
  aluno,
  turma: "5º ano",
  linhas: [
    // 1º: (2,5 + 6 + 8,5) ÷ 2 = 8,5 · 2º: (2 + 5,5 + 7) ÷ 2 = 7,25 · 3º: (1 + 3 + 4) ÷ 2 = 4
    { disciplina: "Matemática", trimestres: [t("2,5", "6", "8,5", "1"), t("2", "5,5", "7", ""), t("1", "3", "4", "0")] },
    { disciplina: "Língua Portuguesa", trimestres: [t("3", "7", "10", ""), t("", "", "", ""), t("", "", "", "")] },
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
    ruim.linhas[0].trimestres[0].trabalho = "4"; // trabalho vale até 3
    const r = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [ruim] });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toBe('Matemática, 1º trimestre: trabalho "4" inválido (use 0 a 3,0).');
  });

  it("aceita a nota do trimestre direto quando trabalho, teste e prova estão em branco", async () => {
    const direto = (nota: string, faltas = "0") => ({ ...t("", "", "", faltas), nota });
    expect(notaDoTrimestreAvulso(direto("6,6"))).toBe(6.6);
    expect(notaDoTrimestreAvulso(direto("10"))).toBe(10);
    expect(notaDoTrimestreAvulso(direto("9,75"))).toBe(9.75); // 2 casas, sem arredondar
    expect(notaDoTrimestreAvulso(direto(""))).toBeNull();
    // com as partes preenchidas, a nota direta é ignorada (vale a regra do app)
    expect(notaDoTrimestreAvulso({ ...t("3", "7", "10", ""), nota: "5" })).toBe(10);
    const b = boletim("Fulano");
    b.linhas[1].trimestres[0] = direto("6,6");
    expect(errosDoBoletimAvulso(b)).toEqual([]);
    expect(avulsoParaEditavel(b).linhas[1].trimestres[0]).toEqual({ nota: "6,6", faltas: "0" });
    const ruim = boletim("Fulano");
    ruim.linhas[1].trimestres[0] = direto("11");
    expect(errosDoBoletimAvulso(ruim)).toContain('Língua Portuguesa, 1º trimestre: nota "11" inválida (use 0 a 10,0).');
    const r = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [b] });
    expect(r.status).toBe(200);
  });

  it("nota do trimestre = (trabalho + teste + prova) ÷ 2; média final = média dos 3; aprovação com 6", () => {
    const b = boletim("Fulano");
    expect(b.linhas[0].trimestres.map(notaDoTrimestreAvulso)).toEqual([8.5, 7.25, 4]);
    expect(notaDoTrimestreAvulso(t("3", "7", "10", ""))).toBe(10);
    expect(notaDoTrimestreAvulso(t("3", "7", "", ""))).toBeNull();
    const [mat, por] = calcularLinhas(avulsoParaEditavel(b));
    expect(mat.media).toBe(6.58); // (8,5 + 7,25 + 4) ÷ 3 = 6,583…
    expect(mat.situacao).toBe("Aprovado");
    expect(por.media).toBeNull();
    expect(por.situacao).toBe("Em andamento");
    const baixo = boletim("Fulano");
    baixo.linhas[0].trimestres[0] = t("1", "3", "4", ""); // 4
    const [m2] = calcularLinhas(avulsoParaEditavel(baixo));
    expect(m2.media).toBe(5.08); // (4 + 7,25 + 4) ÷ 3 = 5,083…
    expect(m2.situacao).toBe("Prova final");
    baixo.linhas[0].aprovadoProvaFinal = true; // resultado da prova final lançado
    expect(calcularLinhas(avulsoParaEditavel(baixo))[0].situacao).toBe("Aprovado");
    const alto = boletim("Fulano");
    alto.linhas[0].aprovadoProvaFinal = true; // com média ≥ 6 a marcação não muda nada
    expect(calcularLinhas(avulsoParaEditavel(alto))[0].situacao).toBe("Aprovado");
  });

  it("errosDoBoletimAvulso aponta nome, disciplina sem nome e notas", () => {
    expect(errosDoBoletimAvulso(boletim("Fulano"))).toEqual([]);
    const b = boletim("");
    b.linhas[1].disciplina = " ";
    b.linhas[0].trimestres[2].faltas = "abc";
    b.linhas[0].trimestres[1].prova = "";
    const e = errosDoBoletimAvulso(b);
    expect(e[0]).toBe("Informe o nome do aluno.");
    expect(e).toContain("Há disciplina sem nome.");
    expect(e.some((x) => x.includes("faltas"))).toBe(true);
    // trimestre incompleto não bloqueia: vira aviso e a nota sai em branco
    expect(e.some((x) => x.includes("2º trimestre"))).toBe(false);
    expect(avisosDoBoletimAvulso(b)).toEqual(["Matemática, 2º trimestre: falta lançar prova (a nota sai em branco)."]);
    expect(avulsoParaEditavel(b).linhas[0].trimestres[1].nota).toBe("");
    const teste8 = boletim("Fulano");
    teste8.linhas[0].trimestres[0].teste = "8"; // teste vale até 7
    expect(errosDoBoletimAvulso(teste8)[0]).toContain('teste "8" inválido');
  });
});

describe("PDF com 3º trimestre ainda em lançamento", () => {
  it("gera o PDF mesmo com trimestre incompleto", async () => {
    const b = boletim("Fulano");
    b.linhas[0].trimestres[2] = t("2", "", "", ""); // só trabalho lançado
    expect(errosDoBoletimAvulso(b)).toEqual([]);
    expect(avisosDoBoletimAvulso(b)).toEqual(["Matemática, 3º trimestre: falta lançar teste e prova (a nota sai em branco)."]);
    const r = await post({ modelo: MODELO_PADRAO, ano: 2026, boletins: [b, boletim("Beltrano")] });
    expect(r.status).toBe(200);
  });
});
