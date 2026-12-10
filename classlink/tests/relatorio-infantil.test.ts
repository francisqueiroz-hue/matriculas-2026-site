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
  anoPermitido,
  anoRelatorioDaFamilia,
  anoAnterior,
  anosDoSeletorRelatorio,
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

  it("exceção de 07/12/2026: a direção grava texto igual só confirmando; coordenação e professora não", async () => {
    prismaMock.relatorioInfantil.findMany.mockResolvedValue([{ conteudo: completo("Bia"), student: { name: "Bia Lima" } }]);
    const semConfirmar = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo("Lia") }), ctx);
    expect(semConfirmar.status).toBe(409);
    expect((await semConfirmar.json()).codigo).toBe("TEXTO_IGUAL_CONFIRMAVEL");
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();

    const confirmado = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo("Lia"), confirmarTextoIgual: true }), ctx);
    expect(confirmado.status).toBe(200);
    expect(prismaMock.relatorioInfantil.upsert).toHaveBeenCalledTimes(1);
    // Entra como rascunho: a gravação não libera para a família.
    const gravado = prismaMock.relatorioInfantil.upsert.mock.calls[0][0];
    expect(gravado.create.liberadoEm).toBeUndefined();
    expect(gravado.update.liberadoEm).toBeUndefined();

    for (const s of [COORDENACAO, PROFESSORA, SECRETARIA]) {
      sessaoMock.atual = s;
      const r = await PUT(req("PUT", { ano: ANO, semestre: 2, conteudo: completo("Lia"), confirmarTextoIgual: true }), ctx);
      expect(r.status).toBe(s === SECRETARIA ? 403 : 409);
      expect((await r.json()).codigo).toBeUndefined();
    }
    expect(prismaMock.relatorioInfantil.upsert).toHaveBeenCalledTimes(1);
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

describe("ano corrente para a família, mesmo com aluno já na turma do ano seguinte (Francis, 08/12/2026)", () => {
  const alunoAnoSeguinte = { id: "a1", name: "Lia Souza", classId: "t-seguinte", class: { name: "Pré I", year: ANO + 1 } };

  it("família com turma do ano seguinte: a lista pede o relatório liberado do ano corrente; a equipe continua vendo todos os anos", async () => {
    prismaMock.student.findFirst.mockResolvedValue(alunoAnoSeguinte);
    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({
      studentId: "a1",
      liberadoEm: { not: null },
      ano: ANO,
    });

    sessaoMock.atual = DIRECAO;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({ studentId: "a1" });
  });

  it("PDF: família baixa o relatório liberado do ano corrente mesmo com turma do ano seguinte; ano seguinte e anterior são 404", async () => {
    prismaMock.student.findFirst.mockResolvedValue(alunoAnoSeguinte);
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });

    sessaoMock.atual = MAE;
    // Até 31/12 do ano corrente, a família baixa o relatório dele (liberado após a reunião).
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx)).status).toBe(200);

    prismaMock.relatorioInfantil.findFirst.mockClear();
    const r = await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO + 1}&semestre=1`), ctx);
    expect(r.status).toBe(404);
    expect((await r.json()).error).toBe("Relatório não encontrado.");
    expect(prismaMock.relatorioInfantil.findFirst).not.toHaveBeenCalled();
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO - 1}&semestre=2`), ctx)).status).toBe(404);

    sessaoMock.atual = DIRECAO;
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx)).status).toBe(200);
  });
});

describe("anos do seletor e ano anterior editável pela escola (Francis, 08/12/2026)", () => {
  const dezembro2026 = new Date("2026-12-08T12:00:00-03:00");
  const janeiro2027 = new Date("2027-01-15T12:00:00-03:00");

  it("escrita da escola vai até o ano seguinte e alcança ano anterior com relatório", () => {
    expect(anoPermitido(2026, dezembro2026)).toBe(true);
    expect(anoPermitido(2027, dezembro2026)).toBe(true);
    expect(anoPermitido(2028, dezembro2026)).toBe(false);
    // Em janeiro de 2027, 2026 continua editável pela escola para completar o que faltou.
    expect(anoPermitido(2026, janeiro2027)).toBe(true);
    expect(anoAnterior(2026, janeiro2027)).toBe(true);
    expect(anoAnterior(2027, janeiro2027)).toBe(false);
    expect(anoAnterior(2028, janeiro2027)).toBe(false);
  });

  it("seletor: atual e seguinte sempre; anterior só se houver relatório lançado nele", () => {
    // Hoje, dez/2026, sem relatório de 2025: só 2026 e 2027.
    expect(anosDoSeletorRelatorio([], dezembro2026)).toEqual([2026, 2027]);
    expect(anosDoSeletorRelatorio([2026], dezembro2026)).toEqual([2026, 2027]);
    // Em jan/2027, havendo relatório de 2026, ele aparece para consulta da escola.
    expect(anosDoSeletorRelatorio([2026], janeiro2027)).toEqual([2026, 2027, 2028]);
    expect(anosDoSeletorRelatorio([], janeiro2027)).toEqual([2027, 2028]);
  });

  it("ano da família: o ano corrente do calendário, sem depender da turma do aluno", () => {
    // Até 31/12/2026, a família vê o relatório liberado de 2026, mesmo com o aluno já em
    // turma de 2027; virado o ano, só o de 2027 — o de 2026 fica só com a escola.
    expect(anoRelatorioDaFamilia(dezembro2026)).toBe(2026);
    expect(anoRelatorioDaFamilia(janeiro2027)).toBe(2027);
  });

  it("escola completa/edita, libera, recolhe e exclui rascunho de ano anterior com relatório", async () => {
    const anterior = ANO - 1;
    // Já há relatório lançado nesse ano na escola: ele aparece no seletor e pode ser completado.
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ id: "r-anterior" });
    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ conteudo: completo(), liberadoEm: null, familiaAvisadaEm: null });
    prismaMock.relatorioInfantil.upsert.mockResolvedValue(linha({ ano: anterior }));

    const put = await PUT(req("PUT", { ano: anterior, semestre: 2, conteudo: completo() }), ctx);
    expect(put.status).toBe(200);
    expect(prismaMock.relatorioInfantil.upsert.mock.calls.at(-1)![0].where).toEqual({
      studentId_ano_semestre: { studentId: "a1", ano: anterior, semestre: 2 },
    });

    const liberar = await PATCH(req("PATCH", { ano: anterior, semestre: 2, acao: "LIBERAR" }), ctx);
    expect(liberar.status).toBe(200);
    // A família não tem acesso ao ano anterior, então não recebe aviso dessa liberação.
    expect((await liberar.json()).familiaAvisada).toBe(false);
    expect(pushMock.notifyUsers).not.toHaveBeenCalled();

    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({
      conteudo: completo(),
      liberadoEm: new Date(),
      familiaAvisadaEm: new Date(),
    });
    expect((await PATCH(req("PATCH", { ano: anterior, semestre: 2, acao: "RECOLHER" }), ctx)).status).toBe(200);
    expect((await DELETE(req("DELETE", undefined, `?ano=${anterior}&semestre=2`), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.update).toHaveBeenCalledTimes(2);
    expect(prismaMock.relatorioInfantil.deleteMany).toHaveBeenCalledWith({
      where: { studentId: "a1", ano: anterior, semestre: 2, liberadoEm: null },
    });
  });

  it("liberar relatório do ano seguinte não avisa a família (ela só abre quando o calendário virar)", async () => {
    prismaMock.relatorioInfantil.findUnique.mockResolvedValue({ conteudo: completo(), liberadoEm: null, familiaAvisadaEm: null });
    const liberar = await PATCH(req("PATCH", { ano: ANO + 1, semestre: 1, acao: "LIBERAR" }), ctx);
    expect(liberar.status).toBe(200);
    expect((await liberar.json()).familiaAvisada).toBe(false);
    expect(pushMock.notifyUsers).not.toHaveBeenCalled();
  });

  it("ano anterior vazio não é criado pela API (ele nem aparece no seletor)", async () => {
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue(null);
    const put = await PUT(req("PUT", { ano: ANO - 1, semestre: 2, conteudo: completo() }), ctx);
    expect(put.status).toBe(400);
    expect((await put.json()).error).toContain("sem relatório lançado");
    expect(prismaMock.relatorioInfantil.upsert).not.toHaveBeenCalled();
  });

  it("escola lê e baixa o PDF do ano anterior; família não", async () => {
    const anterior = ANO - 1;
    prismaMock.relatorioInfantil.findMany.mockResolvedValue([linha({ ano: anterior, liberadoEm: new Date() })]);
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });

    // Direção: lista traz o ano anterior e o PDF dele baixa.
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({ studentId: "a1" });
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${anterior}&semestre=2`), ctx)).status).toBe(200);

    // Família (turma do ano corrente): a lista só pede o ano vigente e o PDF do anterior é 404.
    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({
      studentId: "a1",
      liberadoEm: { not: null },
      ano: ANO,
    });
    prismaMock.relatorioInfantil.findFirst.mockClear();
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${anterior}&semestre=2`), ctx)).status).toBe(404);
    expect(prismaMock.relatorioInfantil.findFirst).not.toHaveBeenCalled();
  });

  it("família com aluno já em turma do ano seguinte e registro do ano corrente: vê o ano corrente até 31/12", async () => {
    // Cadastro já na turma de ANO+1, com registro turma-por-ano de ANO: até o fim do ano
    // corrente a família visualiza e baixa o relatório liberado de ANO; o de ANO+1, ainda não.
    prismaMock.student.findFirst.mockResolvedValue({
      id: "a1",
      name: "Lia Souza",
      classId: "t-seguinte",
      class: { name: "Pré II", year: ANO + 1 },
      turmasPorAno: [{ classId: "t-atual", class: { name: "Pré I" } }],
    });
    prismaMock.alunoTurmaAno.findMany.mockResolvedValue([
      { studentId: "a1", class: { id: "t-atual", name: "Pré I", year: ANO } },
    ]);
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });

    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({
      studentId: "a1",
      liberadoEm: { not: null },
      ano: ANO,
    });
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=2`), ctx)).status).toBe(200);
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO + 1}&semestre=1`), ctx)).status).toBe(404);
  });

  it("família com aluno ainda apontando para turma do ano anterior: não vê o ano anterior", async () => {
    // Cenário de janeiro: o calendário já virou (ANO) e o cadastro segue na turma de ANO-1.
    prismaMock.student.findFirst.mockResolvedValue({
      id: "a1",
      name: "Lia Souza",
      classId: "t-anterior",
      class: { name: "Pré I", year: ANO - 1 },
      turmasPorAno: [],
    });
    prismaMock.relatorioInfantil.findFirst.mockResolvedValue({ conteudo: completo() });

    sessaoMock.atual = MAE;
    expect((await GET(req(), ctx)).status).toBe(200);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0].where).toEqual({
      studentId: "a1",
      liberadoEm: { not: null },
      ano: ANO,
    });
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO - 1}&semestre=2`), ctx)).status).toBe(404);
    expect((await pdf(new NextRequest(`http://t/api/alunos/a1/relatorio/pdf?ano=${ANO}&semestre=1`), ctx)).status).toBe(200);
  });

  it("entrada da equipe informa os anos com relatório lançado (para o seletor)", async () => {
    prismaMock.student.findMany.mockResolvedValue([]);
    prismaMock.relatorioInfantil.findMany.mockResolvedValue([{ ano: ANO - 1 }, { ano: ANO }]);
    const r = await entrada(new NextRequest(`http://t/api/relatorio?ano=${ANO}&semestre=2`));
    expect(r.status).toBe(200);
    const d = await r.json();
    expect(d.anosComRelatorio).toEqual([ANO - 1, ANO]);
    expect(prismaMock.relatorioInfantil.findMany.mock.calls.at(-1)![0]).toMatchObject({
      where: { schoolId: "s1" },
      distinct: ["ano"],
    });
  });
});
