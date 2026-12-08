import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  student: { findFirst: vi.fn() },
  disciplina: { findMany: vi.fn(), findFirst: vi.fn() },
  nota: { findMany: vi.fn(), upsert: vi.fn() },
  resultadoProvaFinal: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
vi.mock("@/lib/turmas-acesso", () => ({ exigirPodeVerAluno: async () => {} }));

const atual = vi.hoisted(() => ({ pode: true, sessao: { sub: "u-dir", role: "ADMIN", schoolId: "s1" } }));
vi.mock("@/lib/session", async (orig) => {
  const real = await orig<typeof import("@/lib/session")>();
  return {
    ...real,
    requireSession: vi.fn(async () => atual.sessao),
    requireLancarNotas: vi.fn(async () => {
      if (!atual.pode) throw new real.AuthError("Somente a direção ou a coordenação lança notas.", 403);
      return { sub: "u-dir", role: "ADMIN", schoolId: "s1" };
    }),
  };
});

import { PUT } from "@/app/api/notas/[studentId]/prova-final/route";
import { GET as boletimDoAluno, PUT as lancarNota } from "@/app/api/notas/[studentId]/route";
import { linhasDoBoletim } from "@/lib/boletim";
import { calcularLinhas } from "@/lib/boletim-modelo";
import { gerarBoletimPdf } from "@/lib/boletim-pdf";
import { MODELO_PADRAO } from "@/lib/boletim-modelo";

const ctx = { params: Promise.resolve({ studentId: "al1" }) } as never;
const put = (corpo: unknown) => PUT(new NextRequest("http://t", { method: "PUT", body: JSON.stringify(corpo) }), ctx);
const DISC = [{ id: "d1", nome: "Matemática" }, { id: "d2", nome: "Português" }];
// Matemática: 4 + 5 + 5,5 → média final 4,83 (prova final). Português: 8, 7, 9 → 8 (aprovado).
const nota = (disciplinaId: string, trimestre: string, t: number, te: number, p: number) => ({ disciplinaId, trimestre, trabalho: t, teste: te, prova: p });
const NOTAS = [
  nota("d1", "PRIMEIRO", 1, 3, 4), // 4
  nota("d1", "SEGUNDO", 1, 4, 5), // 5
  nota("d1", "TERCEIRO", 1.5, 4, 5.5), // 5,5
  nota("d2", "PRIMEIRO", 2, 6, 8), // 8
  nota("d2", "SEGUNDO", 2, 5, 7), // 7
  nota("d2", "TERCEIRO", 3, 6, 9), // 9
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  atual.pode = true;
  atual.sessao = { sub: "u-dir", role: "ADMIN", schoolId: "s1" };
  prismaMock.student.findFirst.mockResolvedValue({ id: "al1", name: "Lia", class: { id: "t1", name: "3º Ano A", year: 2026 } });
  prismaMock.disciplina.findFirst.mockResolvedValue({ id: "d1", nome: "Matemática" });
  prismaMock.nota.upsert.mockResolvedValue({});
  prismaMock.disciplina.findMany.mockResolvedValue(DISC);
  prismaMock.nota.findMany.mockResolvedValue(NOTAS);
  prismaMock.resultadoProvaFinal.findMany.mockResolvedValue([]);
});

describe("situação: aprovado ou prova final", () => {
  it("média final abaixo de 6 fica em prova final; com 6 ou mais, aprovado", () => {
    const [mat, por] = linhasDoBoletim(DISC, NOTAS as never);
    expect(mat.mediaFinal).toBe(4.83); // (4 + 5 + 5,5) ÷ 3 = 4,833…
    expect(mat.situacao).toBe("PROVA_FINAL");
    expect(por.mediaFinal).toBe(8);
    expect(por.situacao).toBe("APROVADO");
  });

  it("depois do resultado lançado, a disciplina passa a aprovado (a média não muda)", () => {
    const [mat, por] = linhasDoBoletim(DISC, NOTAS as never, ["d1", "d2"]);
    expect(mat).toMatchObject({ mediaFinal: 4.83, situacao: "APROVADO", aprovadoProvaFinal: true });
    expect(por).toMatchObject({ situacao: "APROVADO", aprovadoProvaFinal: false }); // já aprovado pela média
  });

  it("boletim impresso: \"Prova final\" e \"Aprovado\" (nunca \"Reprovado\")", async () => {
    const linha = (aprovadoProvaFinal?: boolean) => ({
      disciplina: "Matemática",
      trimestres: [{ nota: "4", faltas: "" }, { nota: "5", faltas: "" }, { nota: "5,5", faltas: "" }],
      aprovadoProvaFinal,
    });
    const b = { studentId: "x", turma: "5º ano", aulasDadas: ["", "", ""], observacoes: "", localData: "", professor: "", coordenacao: "", responsavelPedagogico: "" };
    expect(calcularLinhas({ ...b, linhas: [linha()] })[0].situacao).toBe("Prova final");
    expect(calcularLinhas({ ...b, linhas: [linha(true)] })[0].situacao).toBe("Aprovado");
    const pdf = await gerarBoletimPdf({ modelo: MODELO_PADRAO, ano: 2026 }, [{ ...b, aluno: "Aluno Fictício", linhas: [linha()] }]);
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe("lançar aprovado depois da prova final", () => {
  it("grava quem lançou e devolve o boletim atualizado", async () => {
    prismaMock.resultadoProvaFinal.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ disciplinaId: "d1" }]);
    const r = await put({ disciplinaId: "d1", aprovado: true });
    expect(r.status).toBe(200);
    expect(prismaMock.resultadoProvaFinal.upsert).toHaveBeenCalledWith({
      where: { studentId_disciplinaId_anoLetivo: { studentId: "al1", disciplinaId: "d1", anoLetivo: 2026 } },
      create: { studentId: "al1", disciplinaId: "d1", anoLetivo: 2026, lancadoPorId: "u-dir" },
      update: { lancadoPorId: "u-dir" },
    });
    const { boletim } = await r.json();
    expect(boletim[0]).toMatchObject({ situacao: "APROVADO", aprovadoProvaFinal: true });
    expect(prismaMock.nota.upsert).not.toHaveBeenCalled();
  });

  it("recusa disciplina já aprovada pela média ou ainda em andamento", async () => {
    const r = await put({ disciplinaId: "d2", aprovado: true });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("abaixo de 6");
    prismaMock.nota.findMany.mockResolvedValue(NOTAS.filter((n) => n.trimestre !== "TERCEIRO"));
    expect((await put({ disciplinaId: "d1", aprovado: true })).status).toBe(400);
    expect(prismaMock.resultadoProvaFinal.upsert).not.toHaveBeenCalled();
  });

  it("desfazer apaga o lançamento", async () => {
    const r = await put({ disciplinaId: "d1", aprovado: false });
    expect(r.status).toBe(200);
    expect(prismaMock.resultadoProvaFinal.deleteMany).toHaveBeenCalledWith({ where: { studentId: "al1", disciplinaId: "d1", anoLetivo: 2026 } });
  });

  it("aluno da Educação Infantil não tem notas (400) e nada é gravado", async () => {
    prismaMock.student.findFirst.mockResolvedValue({ id: "al1", class: { name: "Berçário", year: 2026 } });
    const r = await put({ disciplinaId: "d1", aprovado: true });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("Fundamental I");
    expect(prismaMock.resultadoProvaFinal.upsert).not.toHaveBeenCalled();
  });

  it("quem não lança notas não lança o resultado; aluno de outra escola: 404", async () => {
    atual.pode = false;
    expect((await put({ disciplinaId: "d1", aprovado: true })).status).toBe(403);
    atual.pode = true;
    prismaMock.student.findFirst.mockResolvedValue(null);
    expect((await put({ disciplinaId: "d1", aprovado: true })).status).toBe(404);
    expect(prismaMock.student.findFirst.mock.calls[0][0].where).toMatchObject({ id: "al1", schoolId: "s1", deletedAt: null });
    expect(prismaMock.resultadoProvaFinal.upsert).not.toHaveBeenCalled();
  });
});

describe("ano letivo: fechamento do ano anterior (Francis, 07/12/2026)", () => {
  const aluno2027 = { id: "al1", name: "Lia", class: { id: "t27", name: "4º Ano A", year: 2027 } };

  it("PUT nota na turma de 2027 grava na chave de 2027, sem sobrescrever a linha de 2026", async () => {
    prismaMock.student.findFirst.mockResolvedValue(aluno2027);
    const r = await lancarNota(
      new NextRequest("http://t/api/notas/al1?disciplinaId=d1", {
        method: "PUT",
        body: JSON.stringify({ trimestre: "PRIMEIRO", trabalho: 1, teste: 2, prova: 3 }),
      }),
      ctx,
    );
    expect(r.status).toBe(200);
    const args = prismaMock.nota.upsert.mock.calls[0][0];
    expect(args.where).toEqual({
      studentId_disciplinaId_trimestre_anoLetivo: { studentId: "al1", disciplinaId: "d1", trimestre: "PRIMEIRO", anoLetivo: 2027 },
    });
    expect(args.create).toMatchObject({ studentId: "al1", disciplinaId: "d1", trimestre: "PRIMEIRO", anoLetivo: 2027 });
  });

  it("PUT prova final na turma de 2027 grava e desfaz só o resultado de 2027", async () => {
    prismaMock.student.findFirst.mockResolvedValue(aluno2027);
    expect((await put({ disciplinaId: "d1", aprovado: true })).status).toBe(200);
    expect(prismaMock.resultadoProvaFinal.upsert.mock.calls[0][0].where).toEqual({
      studentId_disciplinaId_anoLetivo: { studentId: "al1", disciplinaId: "d1", anoLetivo: 2027 },
    });
    expect((await put({ disciplinaId: "d1", aprovado: false })).status).toBe(200);
    expect(prismaMock.resultadoProvaFinal.deleteMany).toHaveBeenCalledWith({
      where: { studentId: "al1", disciplinaId: "d1", anoLetivo: 2027 },
    });
  });

  it("família com turma de 2027 não vê nota de 2026 no boletim; equipe vê o boletim do ano da turma", async () => {
    prismaMock.student.findFirst.mockResolvedValue(aluno2027);
    // Banco simulado: só notas de 2026 lançadas; a consulta filtra pelo ano pedido.
    const notas2026 = NOTAS.map((n) => ({ ...n, anoLetivo: 2026 }));
    prismaMock.nota.findMany.mockImplementation(async ({ where }: { where: { anoLetivo: number } }) =>
      notas2026.filter((n) => n.anoLetivo === where.anoLetivo),
    );
    atual.sessao = { sub: "g1", role: "GUARDIAN", schoolId: "s1" };
    const r = await boletimDoAluno(new NextRequest("http://t/api/notas/al1"), ctx);
    expect(r.status).toBe(200);
    const { boletim } = await r.json();
    expect(boletim[0].mediaFinal).toBeNull();
    expect(boletim[0].trimestres.PRIMEIRO).toEqual({ trabalho: null, teste: null, prova: null, media: null });
    expect(prismaMock.nota.findMany).toHaveBeenCalledWith({ where: { studentId: "al1", anoLetivo: 2027 } });
    expect(prismaMock.resultadoProvaFinal.findMany).toHaveBeenCalledWith({
      where: { studentId: "al1", anoLetivo: 2027 },
      select: { disciplinaId: true },
    });

    // Equipe: mesmo boletim do ano da turma atual — com notas de 2027 lançadas, ela as vê.
    atual.sessao = { sub: "u-dir", role: "ADMIN", schoolId: "s1" };
    prismaMock.nota.findMany.mockImplementation(async ({ where }: { where: { anoLetivo: number } }) =>
      NOTAS.map((n) => ({ ...n, anoLetivo: 2027 })).filter((n) => n.anoLetivo === where.anoLetivo),
    );
    const r2 = await boletimDoAluno(new NextRequest("http://t/api/notas/al1"), ctx);
    expect((await r2.json()).boletim[0].mediaFinal).toBe(4.83);
  });
});
