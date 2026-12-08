import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findFirst: vi.fn(), findMany: vi.fn() },
  student: { findFirst: vi.fn(), findMany: vi.fn() },
  visibilidadeArea: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  classTeacher: { findFirst: vi.fn() },
  relatorioInfantil: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    upsert: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
const pushMock = vi.hoisted(() => ({ notifyUsers: vi.fn() }));
vi.mock("@/lib/push", () => pushMock);
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
type Sessao = { sub: string; role: string; schoolId: string; name: string };
const sessaoMock = vi.hoisted(() => ({ atual: {} as Sessao }));
vi.mock("@/lib/session", () => {
  class AuthError extends Error {
    constructor(
      message: string,
      readonly status = 401,
    ) {
      super(message);
    }
  }
  return { AuthError, requireSession: vi.fn(async () => sessaoMock.atual) };
});

import { DELETE, GET, PATCH, PUT } from "@/app/api/alunos/[id]/relatorio/route";
import { GET as pdf } from "@/app/api/alunos/[id]/relatorio/pdf/route";
import { GET as entrada } from "@/app/api/relatorio/route";
import {
  anoAtualNaEscola,
  avisoRelatorioFamilia,
  conteudoInicial,
  conteudoRelatorioSchema,
  pendenciasParaLiberar,
  trechosRepetidos,
  turmaDaEducacaoInfantil,
  turmaDoFundamentalI,
  type ConteudoRelatorio,
} from "@/lib/relatorio-infantil";
import { gerarRelatorioPdf } from "@/lib/relatorio-pdf";
import { getNavLinks } from "@/lib/nav-links";

const ctx = { params: Promise.resolve({ id: "a1" }) } as never;
const DIRECAO: Sessao = { sub: "d1", role: "ADMIN", schoolId: "s1", name: "Direção" };
const SECRETARIA: Sessao = { sub: "s9", role: "ADMIN", schoolId: "s1", name: "Secretaria" };
const COORDENACAO: Sessao = { sub: "c1", role: "STAFF", schoolId: "s1", name: "Coord" };
const PROFESSORA: Sessao = { sub: "p1", role: "STAFF", schoolId: "s1", name: "Prof" };
const MAE: Sessao = { sub: "g1", role: "GUARDIAN", schoolId: "s1", name: "Ana Souza" };
const ANO = anoAtualNaEscola();

const PERFIS: Record<string, { role: string; funcao: string | null; isCoordenacao: boolean }> = {
  d1: { role: "ADMIN", funcao: "DIRECAO", isCoordenacao: false },
  s9: { role: "ADMIN", funcao: "SECRETARIA", isCoordenacao: false },
  c1: { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true },
  p1: { role: "STAFF", funcao: "PROFESSOR", isCoordenacao: false },
};

const texto = (n: string) =>
  `${n} participa das propostas com alegria, interage com os colegas e com os adultos e avança no seu ritmo, com curiosidade e autonomia.`;
function completo(nome = "Lia"): ConteudoRelatorio {
  const c = conteudoInicial({ name: nome, turma: "Pré I" }, "Tatiana");
  c.campos = { euOutroNos: texto(nome), corpoGestos: "Corre e pula.", tracosSons: "Pinta.", escutaFala: "Conta histórias.", espacosTempos: "Conta até 10." };
  c.consideracoes = "Foi um semestre de muitas conquistas.";
  return c;
}
const linha = (extra: Record<string, unknown> = {}) => ({
  ano: ANO,
  semestre: 2,
  conteudo: completo(),
  lancadoPorNome: "Direção",
  liberadoEm: null,
  liberadoPorNome: null,
  atualizadoEm: new Date(),
  ...extra,
});
const req = (metodo = "GET", corpo?: unknown, qs = "") =>
  new NextRequest(`http://t/api/alunos/a1/relatorio${qs}`, { method: metodo, ...(corpo !== undefined && { body: JSON.stringify(corpo) }) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessaoMock.atual = DIRECAO;
  prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => PERFIS[where.id] ?? null);
  prismaMock.visibilidadeArea.findUnique.mockResolvedValue(null);
  prismaMock.guardianStudent.findFirst.mockResolvedValue({ id: "v1" });
  prismaMock.classTeacher.findFirst.mockResolvedValue({ id: "ct1" });
  prismaMock.guardianStudent.findMany.mockResolvedValue([{ guardianId: "g1" }]);
  prismaMock.student.findFirst.mockResolvedValue({ id: "a1", name: "Lia Souza", classId: "t1", class: { name: "Pré I", year: ANO } });
  prismaMock.relatorioInfantil.findMany.mockResolvedValue([]);
  prismaMock.relatorioInfantil.findUnique.mockResolvedValue(null);
  prismaMock.relatorioInfantil.upsert.mockResolvedValue(linha());
  prismaMock.relatorioInfantil.update.mockResolvedValue(linha({ liberadoEm: new Date(), liberadoPorNome: "Direção" }));
  prismaMock.relatorioInfantil.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.relatorioInfantil.deleteMany.mockResolvedValue({ count: 1 });
  pushMock.notifyUsers.mockResolvedValue({ aparelhos: 1, enviados: 1, erros: [] });
});

describe("etapas", () => {
  it("Fundamental I é 'Nº Ano'; o resto é Educação Infantil", () => {
    expect(turmaDoFundamentalI("3º Ano A")).toBe(true);
    expect(turmaDoFundamentalI("Berçário")).toBe(false);
    expect(turmaDaEducacaoInfantil("Berçário")).toBe(true);
    expect(turmaDaEducacaoInfantil("Pré I")).toBe(true);
    expect(turmaDaEducacaoInfantil("1º Ano")).toBe(false);
    expect(turmaDaEducacaoInfantil(null)).toBe(false);
  });
});

describe("quem acessa o relatório (LGPD)", () => {
  it("direção e coordenação lançam; secretaria: 403, sem ler nada", async () => {
    expect((await GET(req(), ctx)).status).toBe(200);
    sessaoMock.atual = COORDENACAO;
    expect((await GET(req(), ctx)).status).toBe(200);
    sessaoMock.atual = SECRETARIA;
    expect((await GET(req(), ctx)).status).toBe(403);
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx)).status).toBe(403);
    expect((await entrada(new NextRequest("http://t/api/relatorio"))).status).toBe(403);
    expect(prismaMock.relatorioInfantil.findMany).toHaveBeenCalledTimes(2);
  });

  it("professora digita o rascunho só dos alunos da própria turma", async () => {
    sessaoMock.atual = PROFESSORA;
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx)).status).toBe(200);
    expect(prismaMock.classTeacher.findFirst.mock.calls[0][0].where).toEqual({ classId: { in: ["t1"] }, teacherId: "p1" });
    prismaMock.classTeacher.findFirst.mockResolvedValue(null);
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx)).status).toBe(403);
    expect((await GET(req(), ctx)).status).toBe(403);
    expect(prismaMock.relatorioInfantil.upsert).toHaveBeenCalledTimes(1);
  });

  it("professora não libera, não recolhe, não apaga e não corrige o que já foi liberado", async () => {
    sessaoMock.atual = PROFESSORA;
    expect((await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "LIBERAR" }), ctx)).status).toBe(403);
    expect((await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "RECOLHER" }), ctx)).status).toBe(403);
    expect((await DELETE(req("DELETE", undefined, `?ano=${ANO}&semestre=2`), ctx)).status).toBe(403);
    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ liberadoEm: new Date() });
    const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx);
    expect(r.status).toBe(403);
    expect((await r.json()).error).toContain("direção ou pela coordenação");
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();
    expect(prismaMock.relatorioInfantil.update).not.toHaveBeenCalled();
  });

  it("auxiliar não acessa", async () => {
    sessaoMock.atual = { sub: "x1", role: "STAFF", schoolId: "s1", name: "Aux" };
    prismaMock.user.findUnique.mockResolvedValue({ role: "STAFF", funcao: "AUXILIAR", isCoordenacao: false });
    expect((await GET(req(), ctx)).status).toBe(403);
  });

  it("família vê só os liberados do próprio filho; outro aluno: 404", async () => {
    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls[0][0].where).toEqual({ studentId: "a1", liberadoEm: { not: null }, ano: ANO });
    prismaMock.guardianStudent.findFirst.mockResolvedValue(null);
    expect((await GET(req(), ctx)).status).toBe(404);
  });

  it("família não lança nem libera", async () => {
    sessaoMock.atual = MAE;
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx)).status).toBe(403);
    expect((await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "LIBERAR" }), ctx)).status).toBe(403);
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();
  });

  it("coordenação com a área desligada em Configurações: 403", async () => {
    sessaoMock.atual = COORDENACAO;
    prismaMock.visibilidadeArea.findUnique.mockResolvedValue({ liberado: false });
    expect((await GET(req(), ctx)).status).toBe(403);
  });

  it("aluno do Fundamental I não tem relatório (400)", async () => {
    prismaMock.student.findFirst.mockResolvedValue({ id: "a1", name: "Lia Souza", classId: "t1", class: { name: "2º Ano" } });
    const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toContain("Educação Infantil");
  });
});

describe("lançamento individual, sem lançamento em grupo", () => {
  it("salva um aluno por vez", async () => {
    const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo() }), ctx);
    expect(r.status).toBe(200);
    expect(prismaMock.relatorioInfantil.upsert.mock.calls[0][0].where).toEqual({ studentId_ano_semestre: { studentId: "a1", ano: ANO, semestre: 2 } });
  });

  it("recusa lista de alunos ou campos a mais no corpo", async () => {
    const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo(), alunos: ["a1", "a2"] }), ctx);
    expect(r.status).toBe(400);
    const r2 = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: { ...completo(), studentIds: ["a2"] } }), ctx);
    expect(r2.status).toBe(400);
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();
  });

  it("texto igual ao de outro aluno no semestre (mesmo trocando o nome) é recusado (409)", async () => {
    prismaMock.relatorioInfantil.findMany.mockResolvedValue([{ conteudo: completo("Bia"), student: { name: "Bia Lima" } }]);
    const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo("Lia") }), ctx);
    expect(r.status).toBe(409);
    expect((await r.json()).error).toContain("Bia Lima");
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();
  });

  it("nome composto trocado por nome simples também é cópia", () => {
    const a = completo("Maria Clara");
    const b = completo("Bento");
    expect(trechosRepetidos({ nome: "Maria Clara Souza", conteudo: a }, { nome: "Bento Lima", conteudo: b })).toEqual(["O eu, o outro e o nós"]);
  });

  it("frases curtas iguais não contam como cópia", () => {
    const a = completo("Lia");
    const b = completo("Bia");
    b.campos.euOutroNos = "Texto diferente e próprio da Bia, escrito pela professora sobre a convivência dela com a turma.";
    expect(trechosRepetidos({ nome: "Lia", conteudo: a }, { nome: "Bia", conteudo: b })).toEqual([]);
  });

  it("recusa relatório sem texto e ano fora do permitido", async () => {
    const vazio = conteudoInicial({ name: "Lia", turma: "Pré I" });
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: vazio }), ctx)).status).toBe(400);
    expect((await PUT(req("PUT", { ano: ANO - 5, semestre: 2, conteudo: completo() }), ctx)).status).toBe(400);
    expect((await PUT(req("PUT", { ano: ANO, semestre: 3, conteudo: completo() }), ctx)).status).toBe(400);
  });

  it("limita o tamanho dos textos", () => {
    const c = completo();
    c.campos.euOutroNos = "x".repeat(4001);
    expect(conteudoRelatorioSchema.safeParse(c).success).toBe(false);
  });
});

describe("liberar para a família", () => {
  it("só libera completo; avisa a família uma vez, sem conteúdo no aviso", async () => {
    const incompleto = completo();
    incompleto.consideracoes = "";
    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ conteudo: incompleto, liberadoEm: null, familiaAvisadaEm: null });
    expect((await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "LIBERAR" }), ctx)).status).toBe(400);

    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ conteudo: completo(), liberadoEm: null, familiaAvisadaEm: null });
    const r = await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "LIBERAR" }), ctx);
    expect(r.status).toBe(200);
    expect((await r.json()).familiaAvisada).toBe(true);
    const aviso = pushMock.notifyUsers.mock.calls[0][1];
    expect(aviso.body).not.toContain("participa");
    expect(aviso.url).toBe("/dashboard/relatorio?aluno=a1");

    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ conteudo: completo(), liberadoEm: new Date(), familiaAvisadaEm: new Date() });
    await PATCH(req("PATCH", { ano: ANO, semestre: 2, acao: "LIBERAR" }), ctx);
    expect(pushMock.notifyUsers).toHaveBeenCalledTimes(1);
  });

  it("relatório liberado não pode ser esvaziado; rascunho pode ser apagado, liberado não", async () => {
    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ liberadoEm: new Date() });
    const c = completo();
    c.campos.tracosSons = "";
    expect((await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: c }), ctx)).status).toBe(400);

    expect((await DELETE(req("DELETE", undefined, `?ano=${ANO}&semestre=2`), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.deleteMany.mock.calls[0][0].where).toMatchObject({ liberadoEm: null });
  });

  it("pendências listam o que falta", () => {
    const c = conteudoInicial({ name: "Lia", turma: "" });
    expect(pendenciasParaLiberar(c)).toContain("Professor(a)");
    expect(pendenciasParaLiberar(completo())).toEqual([]);
    expect(avisoRelatorioFamilia("Lia Souza", 2026, 2).body).toBe("O relatório de Lia do 2º semestre de 2026 está disponível no app.");
  });
});

describe("PDF: família, direção e coordenação", () => {
  it("família baixa só o liberado; direção e coordenação baixam para imprimir; professora e secretaria não", async () => {
    sessaoMock.atual = MAE;
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });
    const r = await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx);
    expect(r.status).toBe(200);
    expect(r.headers.get("Content-Type")).toBe("application/pdf");
    expect(r.headers.get("Cache-Control")).toBe("private, no-store");
    expect(prismaMock.relatorioInfantil.findFirst.mock.calls[0][0].where).toMatchObject({ liberadoEm: { not: null } });

    for (const s of [DIRECAO, COORDENACAO]) {
      sessaoMock.atual = s;
      prismaMock.relatorioInfantil.findFirst.mockClear();
      expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx)).status).toBe(200);
      expect(prismaMock.relatorioInfantil.findFirst.mock.calls[0][0].where).not.toHaveProperty("liberadoEm");
    }
    for (const s of [SECRETARIA, PROFESSORA]) {
      sessaoMock.atual = s;
      expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx)).status).toBe(403);
    }
  });

  it("gera um PDF válido com o texto do modelo", async () => {
    const bytes = await gerarRelatorioPdf({ nomeAluno: "Lia Souza", ano: 2026, semestre: 2, conteudo: completo() });
    expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe("%PDF-");
  });
});

describe("menu", () => {
  const hrefs = (u: Parameters<typeof getNavLinks>[0]) => getNavLinks(u).map((l) => l.href);
  it("Notas e Boletim só com Fundamental I; Relatório só com Educação Infantil", () => {
    const soInfantil = { fundamental: false, infantil: true };
    const soFundamental = { fundamental: true, infantil: false };
    expect(hrefs({ role: "GUARDIAN", isCoordenacao: false, etapas: soInfantil })).toContain("/dashboard/relatorio");
    expect(hrefs({ role: "GUARDIAN", isCoordenacao: false, etapas: soInfantil })).not.toContain("/dashboard/boletim");
    expect(hrefs({ role: "GUARDIAN", isCoordenacao: false, etapas: soFundamental })).not.toContain("/dashboard/relatorio");
    expect(hrefs({ role: "STAFF", isCoordenacao: false, etapas: soInfantil })).not.toContain("/dashboard/notas");
    expect(hrefs({ role: "STAFF", isCoordenacao: true, etapas: { fundamental: true, infantil: true } })).toEqual(
      expect.arrayContaining(["/dashboard/notas", "/dashboard/relatorio"]),
    );
  });

  it("relatório: professora da Educação Infantil vê; secretaria e auxiliares não", () => {
    const ambas = { fundamental: true, infantil: true };
    expect(hrefs({ role: "ADMIN", isCoordenacao: false, funcao: "DIRECAO", etapas: ambas })).toContain("/dashboard/relatorio");
    expect(hrefs({ role: "ADMIN", isCoordenacao: false, funcao: "SECRETARIA", etapas: ambas })).not.toContain("/dashboard/relatorio");
    expect(hrefs({ role: "STAFF", isCoordenacao: false, funcao: "PROFESSOR", etapas: { fundamental: false, infantil: true } })).toContain("/dashboard/relatorio");
    expect(hrefs({ role: "STAFF", isCoordenacao: false, funcao: "PROFESSOR", etapas: { fundamental: true, infantil: false } })).not.toContain("/dashboard/relatorio");
    expect(
      hrefs({ role: "STAFF", isCoordenacao: false, funcao: "AUXILIAR", etapas: ambas, areasBloqueadas: ["RELATORIO", "NOTAS"] }),
    ).not.toContain("/dashboard/relatorio");
  });
});

describe("fechamento do ano anterior para a família (Francis, 07/12/2026)", () => {
  const aluno2027 = { id: "a1", name: "Lia Souza", classId: "t27", class: { name: "Pré I", year: 2027 } };

  it("família com turma de 2027: a lista só pede relatório de 2027; a equipe continua vendo todos os anos", async () => {
    prismaMock.student.findFirst.mockResolvedValue(aluno2027);
    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({
      studentId: "a1",
      liberadoEm: { not: null },
      ano: 2027,
    });

    sessaoMock.atual = DIRECAO;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({ studentId: "a1" });
  });

  it("PDF: família com turma de 2027 não baixa o relatório de 2026 (404 de inexistente); equipe baixa", async () => {
    prismaMock.student.findFirst.mockResolvedValue(aluno2027);
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });

    sessaoMock.atual = MAE;
    const r = await pdf(new NextRequest("http://t/api/alunos/a1/relatorio/pdf?ano=2026&semestre=2"), ctx);
    expect(r.status).toBe(404);
    expect((await r.json()).error).toBe("Relatório não encontrado.");
    expect(prismaMock.relatorioInfantil.findFirst).not.toHaveBeenCalled();

    // No ano da turma atual, a família baixa normalmente.
    expect((await pdf(new NextRequest("http://t/api/alunos/a1/relatorio/pdf?ano=2027&semestre=2"), ctx)).status).toBe(200);

    sessaoMock.atual = DIRECAO;
    expect((await pdf(new NextRequest("http://t/api/alunos/a1/relatorio/pdf?ano=2026&semestre=2"), ctx)).status).toBe(200);
  });
});
