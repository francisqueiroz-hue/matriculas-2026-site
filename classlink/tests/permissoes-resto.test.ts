import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Resto da auditoria de permissões (18/12/2026): secretaria cadastra/edita o operacional,
// mas não exclui/desativa, não vincula responsável existente, não troca celular de
// responsável, não vê laudo; coordenação exclui disciplina só sem notas; professor não exporta
// comunicado, não vê pendentes nem reenvia comunicado, não registra consentimento e só vê
// ficha das próprias turmas.

type Pessoa = { role: string; funcao: string | null; isCoordenacao?: boolean; active?: boolean; phone?: string | null };
const estado = vi.hoisted(() => ({
  token: null as null | { sub: string; role: string; schoolId: string; name: string },
  pessoas: {} as Record<string, Pessoa>,
}));

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "tok" }) }) }));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  verifyAccessToken: vi.fn(async () => estado.token),
}));

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(async ({ where, select }: { where: { id?: string; email?: string }; select?: Record<string, boolean> }) => {
      const p = where.id ? estado.pessoas[where.id] : undefined;
      if (!p) return null;
      if (select && "active" in select && !("role" in select)) return { active: true, deletedAt: null };
      return { ...p, id: where.id, name: where.id, schoolId: "s1", deletedAt: null };
    }),
    findFirst: vi.fn(async ({ where }: { where: { id?: string } }) => {
      const p = where.id ? estado.pessoas[where.id] : undefined;
      return p ? { ...p, id: where.id, name: where.id, schoolId: "s1", deletedAt: null } : null;
    }),
    findMany: vi.fn(async () => []),
    update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "resp", name: "Resp", active: true, ...data })),
    create: vi.fn(),
  },
  student: {
    findFirst: vi.fn(async () => ({ id: "aluno1", name: "Aluno", schoolId: "s1", class: { id: "t1", name: "Maternal I", year: 2027 }, guardians: [] })),
    findMany: vi.fn(async () => []),
  },
  guardianStudent: {
    findUnique: vi.fn(async () => ({ guardianId: "resp", studentId: "aluno1" })),
    findFirst: vi.fn(async () => null),
    findMany: vi.fn(async () => [
      {
        guardianId: "resp",
        studentId: "aluno1",
        guardian: { id: "resp", name: "Resp", email: null },
        student: { id: "aluno1", name: "Aluno", classId: "t1", class: { id: "t1", name: "Maternal I", year: 2026 }, turmasPorAno: [] },
      },
    ]),
    upsert: vi.fn(),
  },
  solicitacaoMatricula: { findFirst: vi.fn(async () => ({ id: "sol1" })), delete: vi.fn() },
  disciplina: { findFirst: vi.fn(async () => ({ id: "d1" })), delete: vi.fn() },
  nota: { count: vi.fn(async () => 0) },
  resultadoProvaFinal: { count: vi.fn(async () => 0) },
  class: { findFirst: vi.fn(async () => ({ id: "t1", name: "Maternal I", year: 2027 })), update: vi.fn(async () => ({ id: "t1" })) },
  classTeacher: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => []) },
  comunicado: {
    findFirst: vi.fn(async () => ({ id: "c1", titulo: "Circular", audience: "SCHOOL", anoLetivo: 2026, classId: null, alunoId: null })),
    findUniqueOrThrow: vi.fn(async () => ({ schoolId: "s1", audience: "SCHOOL", anoLetivo: 2026, classId: null, alunoId: null })),
  },
  alunoTurmaAno: { findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) },
  respostaComunicado: { findMany: vi.fn(async () => []) },
  consentimentoLgpd: { updateMany: vi.fn(async () => ({ count: 1 })), create: vi.fn(), findMany: vi.fn(async () => []) },
  matriculaDocumento: { findMany: vi.fn(async () => []) },
  contrato: { findMany: vi.fn(async () => []) },
  alteracaoCadastro: { findFirst: vi.fn(async () => null), createMany: vi.fn() },
  $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(prismaMock)),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/erros-servidor", () => ({ registrarErroServidor: vi.fn() }));
vi.mock("@/lib/envio-acesso", () => ({ enviarAcessoPeloApp: vi.fn(async () => ({ enviado: true })), descreverEnvio: vi.fn(() => "ok") }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: vi.fn(async () => undefined) }));
vi.mock("@/lib/push", () => ({ notifyUsers: vi.fn(async () => undefined) }));

import { DELETE as excluirAluno } from "@/app/api/admin/students/[id]/route";
import { DELETE as excluirSolicitacao } from "@/app/api/admin/matriculas/[id]/route";
import { DELETE as desvincular } from "@/app/api/admin/students/[id]/guardians/[guardianId]/route";
import { POST as vincularResponsavel } from "@/app/api/admin/students/[id]/guardians/route";
import { DELETE as excluirDisciplina } from "@/app/api/admin/disciplinas/[id]/route";
import { PATCH as editarTurma } from "@/app/api/admin/classes/[id]/route";
import { PATCH as editarUsuario, DELETE as excluirUsuario } from "@/app/api/admin/users/[id]/route";
import { GET as exportarComunicado } from "@/app/api/comunicados/[id]/export/route";
import { GET as pendentesComunicado } from "@/app/api/comunicados/[id]/pendentes/route";
import { POST as reenviarComunicado } from "@/app/api/comunicados/[id]/reenviar/[guardianId]/route";
import { POST as registrarConsentimento } from "@/app/api/fichas-matricula/[studentId]/consentimentos/route";
import { exigirEquipe, exigirGestaoFicha } from "@/lib/ficha-matricula-acesso";
import { exigirPodeExcluirConversa } from "@/lib/permissoes-mensagens";

function entrarComo(id: string) {
  const p = estado.pessoas[id];
  estado.token = { sub: id, role: p.role, schoolId: "s1", name: id };
}
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;
const req = (body: unknown = {}) =>
  new NextRequest("http://t/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  estado.pessoas = {
    dir: { role: "ADMIN", funcao: "DIRECAO", active: true },
    sec: { role: "ADMIN", funcao: "SECRETARIA", active: true },
    coord: { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true, active: true },
    prof: { role: "STAFF", funcao: "PROFESSOR", active: true },
    aux: { role: "STAFF", funcao: "AUXILIAR", active: true },
    resp: { role: "GUARDIAN", funcao: null, active: true, phone: "5521987654321" },
  };
  entrarComo("sec");
});

describe("secretaria não exclui nem desativa", () => {
  it("aluno, solicitação, vínculo e responsável: 403", async () => {
    expect((await excluirAluno(req(), ctx({ id: "aluno1" }))).status).toBe(403);
    expect((await excluirSolicitacao(req(), ctx({ id: "sol1" }))).status).toBe(403);
    expect((await desvincular(req(), ctx({ id: "aluno1", guardianId: "resp" }))).status).toBe(403);
    expect((await excluirUsuario(req(), ctx({ id: "resp" }))).status).toBe(403);
    expect((await editarUsuario(req({ active: false }), ctx({ id: "resp" }))).status).toBe(403);
  });

  it("trocar celular do responsável: 403; editar nome: passa", async () => {
    expect((await editarUsuario(req({ phone: "(21) 99999-0000" }), ctx({ id: "resp" }))).status).toBe(403);
    expect((await editarUsuario(req({ name: "Nome Novo" }), ctx({ id: "resp" }))).status).toBe(200);
  });

  it("vincular responsável existente a aluno: 403", async () => {
    const r = await vincularResponsavel(
      req({ guardianId: "resp", guardianName: "Resp", relation: "Mãe" }),
      ctx({ id: "aluno1" }),
    );
    expect(r.status).toBe(403);
  });

  it("editar turma: secretaria 403, coordenação passa", async () => {
    expect((await editarTurma(req({ name: "Maternal II" }), ctx({ id: "t1" }))).status).toBe(403);
    entrarComo("coord");
    expect((await editarTurma(req({ name: "Maternal II" }), ctx({ id: "t1" }))).status).toBe(200);
  });

  it("excluir conversa: secretaria e coordenação 403, só direção passa", async () => {
    await expect(exigirPodeExcluirConversa("sec")).rejects.toMatchObject({ status: 403 });
    await expect(exigirPodeExcluirConversa("dir")).resolves.toBeUndefined();
    await expect(exigirPodeExcluirConversa("coord")).rejects.toMatchObject({ status: 403 });
  });
});

describe("coordenação e professor", () => {
  it("direção e coordenação excluem disciplina sem notas; secretaria e professor não", async () => {
    entrarComo("coord");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(200);
    entrarComo("dir");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(200);
    entrarComo("sec");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(403);
    entrarComo("prof");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(403);
  });

  it("com notas ou prova final, coordenação e direção recebem 409", async () => {
    prismaMock.nota.count.mockResolvedValueOnce(1);
    entrarComo("coord");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(409);
    prismaMock.resultadoProvaFinal.count.mockResolvedValueOnce(1);
    entrarComo("dir");
    expect((await excluirDisciplina(req(), ctx({ id: "d1" }))).status).toBe(409);
  });

  it("professor não exporta comunicado; secretaria exporta", async () => {
    entrarComo("prof");
    expect((await exportarComunicado(req(), ctx({ id: "c1" }))).status).toBe(403);
    entrarComo("sec");
    expect((await exportarComunicado(req(), ctx({ id: "c1" }))).status).toBe(200);
  });

  it("professor e auxiliar não veem pendentes nem reenviam comunicado; gestão sim", async () => {
    for (const id of ["prof", "aux"]) {
      entrarComo(id);
      expect((await pendentesComunicado(req(), ctx({ id: "c1" }))).status).toBe(403);
      expect((await reenviarComunicado(req(), ctx({ id: "c1", guardianId: "resp" }))).status).toBe(403);
    }
    for (const id of ["dir", "sec", "coord"]) {
      entrarComo(id);
      expect((await pendentesComunicado(req(), ctx({ id: "c1" }))).status).toBe(200);
      expect((await reenviarComunicado(req(), ctx({ id: "c1", guardianId: "resp" }))).status).toBe(200);
    }
  });

  it("tela do comunicado só busca/mostra pendentes, reenvio e exportação para a gestão", () => {
    const fonte = readFileSync("src/app/dashboard/comunicados/[id]/page.tsx", "utf8");
    expect(fonte).toContain("const gestao = ehGestao(perfilAcessoDe(user));");
    expect(fonte).toContain("if (gestao) {");
    expect(fonte).toContain("{gestao && comunicado.tipo !== \"CIRCULAR\" && (");
    expect(fonte).toContain("{gestao && (");
  });

  it("professor não registra consentimento LGPD", async () => {
    entrarComo("prof");
    const r = await registrarConsentimento(
      req({ finalidade: "USO_DE_IMAGEM", versaoTexto: "v1", consentidoPorNome: "Mãe" }),
      ctx({ studentId: "aluno1" }),
    );
    expect(r.status).toBe(403);
  });
});

describe("ficha: laudo só da direção", () => {
  it("papel da ficha: secretaria é STAFF (sem laudo), direção é ADMIN", async () => {
    entrarComo("sec");
    const sec = await exigirEquipe();
    expect(sec.papel).toBe("STAFF");
    expect(sec.gestao).toBe(true);
    entrarComo("dir");
    expect((await exigirEquipe()).papel).toBe("ADMIN");
    entrarComo("prof");
    const prof = await exigirEquipe();
    expect(prof.papel).toBe("STAFF");
    expect(() => exigirGestaoFicha(prof)).toThrowError(expect.objectContaining({ status: 403 }));
  });
});
