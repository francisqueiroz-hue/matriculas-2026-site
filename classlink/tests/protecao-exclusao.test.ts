import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Auditoria de permissões (18/12/2026): excluir turma só pela direção e só vazia; excluir
// disciplina só sem notas; senha de responsável nunca aparece para a secretaria e não é gerada
// junto com a troca de celular (nem logo depois dela).

const banco = vi.hoisted(() => {
  const tx = {
    classTeacher: { deleteMany: vi.fn(), createMany: vi.fn() },
    user: { update: vi.fn() },
    refreshToken: { updateMany: vi.fn() },
    alteracaoCadastro: { createMany: vi.fn() },
  };
  return {
    tx,
    prisma: {
      class: { findFirst: vi.fn(), delete: vi.fn() },
      student: { count: vi.fn() },
      alunoTurmaAno: { count: vi.fn() },
      disciplina: { findFirst: vi.fn(), delete: vi.fn() },
      nota: { count: vi.fn() },
      resultadoProvaFinal: { count: vi.fn() },
      user: { findFirst: vi.fn(), findUnique: vi.fn() },
      alteracaoCadastro: { findFirst: vi.fn() },
      $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    },
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: banco.prisma }));
vi.mock("@/lib/erros-servidor", () => ({ registrarErroServidor: vi.fn() }));

const sessao = vi.hoisted(() => ({ direcao: true }));
vi.mock("@/lib/session", () => {
  class AuthError extends Error {
    status: number;
    constructor(message: string, status = 401) {
      super(message);
      this.status = status;
    }
  }
  const s = { sub: "u1", role: "ADMIN", schoolId: "e1", name: "Quem" };
  return {
    AuthError,
    requireRole: vi.fn(async () => s),
    requireLancarNotas: vi.fn(async () => s),
    requireDirecao: vi.fn(async () => {
      if (!sessao.direcao) throw new AuthError("Somente a direção", 403);
      return s;
    }),
  };
});
vi.mock("@/lib/auth", () => ({ hashPassword: vi.fn(async () => "hash") }));
vi.mock("@/lib/usuarios", () => ({ telefoneEmUso: vi.fn(async () => false) }));
const envio = vi.hoisted(() => ({ enviado: false }));
vi.mock("@/lib/envio-acesso", () => ({
  enviarAcessoPeloApp: vi.fn(async () => (envio.enviado ? { enviado: true, via: "senha" } : { enviado: false, motivo: "falhou" })),
  descreverEnvio: vi.fn(() => "Não foi possível enviar."),
}));
vi.mock("@/lib/renovacao-sessao", () => ({ encerrarTodasAsSessoes: vi.fn(() => ({ where: {}, data: {} })) }));

import { DELETE as excluirTurma } from "@/app/api/admin/classes/[id]/route";
import { DELETE as excluirDisciplina } from "@/app/api/admin/disciplinas/[id]/route";
import { PATCH as editarUsuario } from "@/app/api/admin/users/[id]/route";
import { POST as vincularResponsavel } from "@/app/api/admin/students/[id]/guardians/route";
import { mostraSenhaNoPainel, textoSenhaNaoEnviada } from "@/lib/protecao-exclusao";

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;
const req = (corpo?: unknown) =>
  new NextRequest("http://t/api/x", { method: corpo ? "PATCH" : "DELETE", ...(corpo ? { body: JSON.stringify(corpo) } : {}) });

const SECRETARIA = { role: "ADMIN", funcao: "SECRETARIA", name: "Secretaria" };
const DIRECAO = { role: "ADMIN", funcao: "DIRECAO", name: "Direção" };
const RESPONSAVEL = { id: "r1", role: "GUARDIAN", funcao: null, isCoordenacao: false, active: true, phone: "5521999990000", schoolId: "e1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessao.direcao = true;
  envio.enviado = false;
  banco.prisma.class.findFirst.mockResolvedValue({ id: "t1" });
  banco.prisma.student.count.mockResolvedValue(0);
  banco.prisma.alunoTurmaAno.count.mockResolvedValue(0);
  banco.prisma.disciplina.findFirst.mockResolvedValue({ id: "d1" });
  banco.prisma.nota.count.mockResolvedValue(0);
  banco.prisma.resultadoProvaFinal.count.mockResolvedValue(0);
  banco.prisma.alteracaoCadastro.findFirst.mockResolvedValue(null);
  banco.prisma.user.findFirst.mockResolvedValue(RESPONSAVEL);
  banco.prisma.user.findUnique.mockResolvedValue(SECRETARIA);
  banco.tx.user.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({ id: "r1", name: "Resp", active: true, ...data }));
});

describe("excluir turma", () => {
  it("secretaria não exclui (só direção)", async () => {
    sessao.direcao = false;
    const r = await excluirTurma(req(), ctx("t1"));
    expect(r.status).toBe(403);
    expect(banco.prisma.class.delete).not.toHaveBeenCalled();
  });

  it("turma com aluno (mesmo excluído) é recusada e nada é apagado", async () => {
    banco.prisma.student.count.mockResolvedValue(3);
    const r = await excluirTurma(req(), ctx("t1"));
    expect(r.status).toBe(409);
    expect((await r.json()).codigo).toBe("TURMA_COM_ALUNOS");
    expect(banco.prisma.student.count).toHaveBeenCalledWith({ where: { classId: "t1" } });
    expect(banco.prisma.class.delete).not.toHaveBeenCalled();
  });

  it("turma de ano anterior de aluno movido também é recusada", async () => {
    banco.prisma.alunoTurmaAno.count.mockResolvedValue(1);
    const r = await excluirTurma(req(), ctx("t1"));
    expect(r.status).toBe(409);
    expect(banco.prisma.class.delete).not.toHaveBeenCalled();
  });

  it("direção exclui turma vazia", async () => {
    const r = await excluirTurma(req(), ctx("t1"));
    expect(r.status).toBe(200);
    expect(banco.prisma.class.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
  });
});

describe("excluir disciplina", () => {
  it("com notas ou prova final é recusada", async () => {
    banco.prisma.nota.count.mockResolvedValue(12);
    expect((await excluirDisciplina(req(), ctx("d1"))).status).toBe(409);
    banco.prisma.nota.count.mockResolvedValue(0);
    banco.prisma.resultadoProvaFinal.count.mockResolvedValue(1);
    expect((await excluirDisciplina(req(), ctx("d1"))).status).toBe(409);
    expect(banco.prisma.disciplina.delete).not.toHaveBeenCalled();
  });

  it("sem notas é excluída", async () => {
    expect((await excluirDisciplina(req(), ctx("d1"))).status).toBe(200);
    expect(banco.prisma.disciplina.delete).toHaveBeenCalledWith({ where: { id: "d1" } });
  });
});

describe("senha de responsável", () => {
  it("secretaria: WhatsApp falhou, a senha não volta na resposta", async () => {
    const r = await editarUsuario(req({ resetPassword: true }), ctx("r1"));
    expect(r.status).toBe(200);
    const corpo = await r.json();
    expect(corpo.temporaryPassword).toBeUndefined();
    expect(corpo.envio.enviado).toBe(false);
    // fica no histórico quem gerou
    expect(banco.tx.alteracaoCadastro.createMany.mock.calls[0][0].data[0]).toMatchObject({ entidade: "USUARIO", campo: "senha", porUserId: "u1" });
  });

  it("direção: WhatsApp falhou, a senha aparece para entregar pessoalmente", async () => {
    banco.prisma.user.findUnique.mockResolvedValue(DIRECAO);
    const corpo = await (await editarUsuario(req({ resetPassword: true }), ctx("r1"))).json();
    expect(typeof corpo.temporaryPassword).toBe("string");
  });

  it("secretaria não troca o celular e gera senha no mesmo pedido (nem apagando o celular)", async () => {
    for (const phone of ["(21) 98888-7777", ""]) {
      const r = await editarUsuario(req({ phone, resetPassword: true }), ctx("r1"));
      expect(r.status).toBe(403);
    }
    expect(banco.tx.user.update).not.toHaveBeenCalled();
  });

  it("secretaria não gera senha de responsável sem celular", async () => {
    banco.prisma.user.findFirst.mockResolvedValue({ ...RESPONSAVEL, phone: null });
    expect((await editarUsuario(req({ resetPassword: true }), ctx("r1"))).status).toBe(400);
  });

  it("secretaria não gera senha nas 24 h depois de trocar o celular", async () => {
    banco.prisma.alteracaoCadastro.findFirst.mockResolvedValue({ id: "h1" });
    expect((await editarUsuario(req({ resetPassword: true }), ctx("r1"))).status).toBe(403);
    const filtro = banco.prisma.alteracaoCadastro.findFirst.mock.calls[0][0].where;
    expect(filtro).toMatchObject({ entidade: "USUARIO", entidadeId: "r1", campo: "celular" });
  });

  it("troca de celular pela secretaria fica marcada no histórico", async () => {
    const r = await editarUsuario(req({ phone: "(21) 98888-7777" }), ctx("r1"));
    expect(r.status).toBe(200);
    const linha = banco.tx.alteracaoCadastro.createMany.mock.calls[0][0].data[0];
    expect(linha).toMatchObject({ campo: "celular", valorAnterior: "5521999990000" });
    expect(linha.valorNovo).toMatch(/\(por quem não é direção\)$/);
  });

  it("direção pode trocar o celular e gerar a senha juntos", async () => {
    banco.prisma.user.findUnique.mockResolvedValue(DIRECAO);
    envio.enviado = true;
    expect((await editarUsuario(req({ phone: "(21) 98888-7777", resetPassword: true }), ctx("r1"))).status).toBe(200);
  });

  it("secretaria não define a senha de um responsável novo", async () => {
    const r = await vincularResponsavel(
      new NextRequest("http://t/api/x", { method: "POST", body: JSON.stringify({ guardianName: "Fulana", guardianPhone: "21988887777", password: "minhasenha1" }) }),
      ctx("s1"),
    );
    expect(r.status).toBe(403);
  });

  it("regra e texto da tela", () => {
    expect(mostraSenhaNoPainel(false, "GUARDIAN")).toBe(false);
    expect(mostraSenhaNoPainel(true, "GUARDIAN")).toBe(true);
    expect(mostraSenhaNoPainel(false, "STAFF")).toBe(true);
    expect(textoSenhaNaoEnviada("Falhou.", undefined, "entregue.")).toMatch(/peça à direção/);
    expect(textoSenhaNaoEnviada("Falhou.", "abc123", "entregue.")).toBe("Falhou. Senha provisória: abc123 — entregue.");
  });
});
