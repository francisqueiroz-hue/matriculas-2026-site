import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Fechamento do ano anterior na comunicação (Francis, 07/12/2026): família com filho na
// turma de 2027 não enxerga agenda, cardápio nem mensagens de 2026, e não responde
// comunicado antigo; equipe continua vendo tudo; sem filho ativo, a família não vê nada.

vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: vi.fn() }));
vi.mock("@vercel/blob", () => ({ issueSignedToken: vi.fn(), get: vi.fn(), put: vi.fn(), del: vi.fn() }));

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  guardianStudent: { findMany: vi.fn(), findUnique: vi.fn() },
  classTeacher: { findMany: vi.fn() },
  user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn() },
  event: { findMany: vi.fn() },
  cardapio: { findMany: vi.fn() },
  conversation: { findMany: vi.fn(), findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), updateMany: vi.fn(async () => ({ count: 0 })) },
  teamConversation: { updateMany: vi.fn(async () => ({ count: 0 })) }, mensagemEquipe: { updateMany: vi.fn(async () => ({ count: 0 })) },
  message: { findMany: vi.fn(), updateMany: vi.fn(), count: vi.fn(), findFirst: vi.fn() },
  teamMessage: { count: vi.fn(), findFirst: vi.fn() },
  comunicado: { findFirst: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@prisma/client", () => ({ Prisma: { PrismaClientKnownRequestError: class extends Error {} } }));

const sessaoMock = vi.hoisted(() => ({ atual: { sub: "g1", role: "GUARDIAN", schoolId: "s1" } as { sub: string; role: string; schoolId: string } }));
vi.mock("@/lib/session", () => ({
  requireSession: vi.fn(async () => sessaoMock.atual),
  requireRole: vi.fn(async () => sessaoMock.atual),
  ehGestaoDaSessao: vi.fn(async (s: { role: string }) => s.role === "ADMIN"),
  // Mesmo comportamento do real (lib/session): família não consulta o banco; equipe lê
  // role/função/coordenação do usuário — a rota da agenda usa para a visualização programada.
  perfilDaSessao: vi.fn(async (s: { sub: string; role: string }) => {
    if (s.role === "GUARDIAN") return { role: "GUARDIAN", funcao: null, isCoordenacao: false };
    const user = (await prismaMock.user.findUnique({ where: { id: s.sub } })) as {
      role: string;
      funcao: string | null;
      isCoordenacao: boolean;
    };
    return { role: user.role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) };
  }),
  exigirPodePublicar: vi.fn(async () => {}),
  AuthError: class extends Error {
    constructor(
      m: string,
      readonly status = 401,
    ) {
      super(m);
    }
  },
}));
vi.mock("@/lib/push", () => ({ notifyUsers: vi.fn() }));
vi.mock("@/lib/messaging", () => ({
  assertConversationParticipant: vi.fn(async () => ({ staffId: "staff1", guardianId: "g1" })),
}));
vi.mock("@/lib/avisos-equipe", () => ({ avisarEquipePorWhatsApp: vi.fn(), parametrosModeloAviso: vi.fn(), registrarAviso: vi.fn() }));
vi.mock("@/lib/whatsapp-modelos", () => ({ modeloDisponivel: vi.fn() }));
vi.mock("@/lib/email", () => ({ isEmailConfigured: () => false, sendEmailMessage: vi.fn() }));
vi.mock("@/lib/whatsapp", () => ({
  isWhatsAppConfigured: () => false,
  normalizePhoneBR: (p: string) => p,
  sendWhatsAppTextMessage: vi.fn(),
  sendWhatsAppTemplateMessage: vi.fn(),
  findGuardianByPhone: vi.fn(),
  findStaffByPhone: vi.fn(),
}));
vi.mock("@/lib/erros-servidor", () => ({ registrarErroServidor: vi.fn() }));

import { GET as agenda } from "@/app/api/events/route";
import { GET as cardapios } from "@/app/api/cardapios/route";
import { GET as conversas } from "@/app/api/messages/conversations/route";
import { GET as conversa } from "@/app/api/messages/conversations/[id]/route";
import { GET as notificacoes } from "@/app/api/notificacoes/mensagens/route";
import { POST as responderComunicado } from "@/app/api/comunicados/[id]/responder/route";

const INICIO_2027 = new Date(Date.UTC(2027, 0, 1, 3)); // 1º/jan/2027 à meia-noite de Brasília
const filho2027 = [{ studentId: "a1", student: { classId: "2ano", class: { year: 2027 } } }];
const perfis: Record<string, { role: string; isCoordenacao: boolean; funcao: string | null }> = {
  g1: { role: "GUARDIAN", isCoordenacao: false, funcao: null },
  p1: { role: "STAFF", isCoordenacao: false, funcao: "PROFESSOR" },
  d1: { role: "ADMIN", isCoordenacao: false, funcao: "DIRECAO" },
  staff1: { role: "ADMIN", isCoordenacao: false, funcao: "DIRECAO" },
};
const req = (url: string) => new NextRequest(url);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  sessaoMock.atual = { sub: "g1", role: "GUARDIAN", schoolId: "s1" };
  prismaMock.guardianStudent.findMany.mockResolvedValue(filho2027);
  prismaMock.classTeacher.findMany.mockResolvedValue([{ classId: "3ano" }]);
  prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => perfis[where.id] ?? null);
  prismaMock.event.findMany.mockResolvedValue([]);
  prismaMock.cardapio.findMany.mockResolvedValue([]);
  prismaMock.conversation.findMany.mockResolvedValue([]);
  prismaMock.conversation.findUnique.mockResolvedValue({ id: "c1", staffId: "staff1", guardianId: "g1", anoLetivo: 2027, archivedAt: null, staff: { schoolId: "s1" } });
  prismaMock.conversation.findUniqueOrThrow.mockResolvedValue({
    id: "c1",
    staff: { id: "staff1", name: "Diretora", role: "ADMIN", isCoordenacao: false, funcao: "DIRECAO", nomeParaFamilias: null },
    guardian: { id: "g1", name: "Ana", phone: null, email: null, whatsappUltimaMensagemEm: null },
  });
  prismaMock.message.findMany.mockResolvedValue([]);
  prismaMock.message.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.message.count.mockResolvedValue(0);
  prismaMock.message.findFirst.mockResolvedValue(null);
  prismaMock.teamMessage.count.mockResolvedValue(0);
  prismaMock.teamMessage.findFirst.mockResolvedValue(null);
  prismaMock.comunicado.findFirst.mockResolvedValue(null);
});

describe("agenda: fechamento do ano anterior", () => {
  it("família turma 2027: escola toda só de 2027 em diante, mesmo com ?from de 2026", async () => {
    await agenda(req("http://t/api/events?from=2026-01-01"));
    const where = prismaMock.event.findMany.mock.calls[0][0].where;
    // Fechamento do ano anterior E visualização programada: os dois filtros juntos.
    expect(where.AND[0].OR).toEqual([
      { classId: null, startsAt: { gte: INICIO_2027 } },
      { classId: { in: ["2ano"] }, startsAt: { gte: INICIO_2027 } },
    ]);
    expect(where.AND[1].OR[0]).toEqual({ visibleFrom: null });
    expect(where.AND[1].OR[1].visibleFrom.lte).toBeInstanceOf(Date);
  });

  it("família sem filho ativo não vê evento nenhum", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    const res = await agenda(req("http://t/api/events"));
    expect((await res.json()).events).toEqual([]);
    expect(prismaMock.event.findMany).not.toHaveBeenCalled();
  });

  it("professor e direção continuam como antes, sem corte de ano", async () => {
    sessaoMock.atual = { sub: "p1", role: "STAFF", schoolId: "s1" };
    await agenda(req("http://t/api/events?from=2026-01-01"));
    const whereProfessor = prismaMock.event.findMany.mock.calls[0][0].where;
    expect(whereProfessor.AND[0].OR).toEqual([{ classId: null }, { classId: { in: ["3ano"] } }]);
    // Professor também não vê evento programado antes da data de visualização.
    expect(whereProfessor.AND[1].OR[0]).toEqual({ visibleFrom: null });
    expect(whereProfessor.AND[1].OR[1].visibleFrom.lte).toBeInstanceOf(Date);

    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await agenda(req("http://t/api/events?from=2026-01-01"));
    const whereDirecao = prismaMock.event.findMany.mock.calls[1][0].where;
    expect(whereDirecao.AND[0].OR).toBeUndefined();
    // Gestão vê evento programado antes da data: sem filtro de visualização.
    expect(whereDirecao.AND[1]).toEqual({});
  });
});

describe("cardápios: fechamento do ano anterior", () => {
  const chamadaDaLista = () => prismaMock.cardapio.findMany.mock.calls.find((c) => c[0].where.status === "PUBLICADO")?.[0];

  it("família turma 2027: escola toda só com semana de 2027 em diante, mantendo janela e PUBLICADO", async () => {
    await cardapios();
    const args = chamadaDaLista();
    expect(args.where.status).toBe("PUBLICADO");
    expect(args.where.semanaInicio.gte).toBeInstanceOf(Date);
    expect(args.where.OR).toEqual([
      { classId: null, semanaInicio: { gte: new Date(Date.UTC(2027, 0, 1)) } },
      { classId: { in: ["2ano"] }, semanaInicio: { gte: new Date(Date.UTC(2027, 0, 1)) } },
    ]);
  });

  it("família sem filho ativo não vê cardápio nenhum", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    const json = await (await cardapios()).json();
    expect(json.cardapios).toEqual([]);
    expect(chamadaDaLista()).toBeUndefined();
  });

  it("professor continua sem corte de ano; gestão vê todas as turmas", async () => {
    sessaoMock.atual = { sub: "p1", role: "STAFF", schoolId: "s1" };
    await cardapios();
    expect(chamadaDaLista().where.OR).toEqual([{ classId: null }, { classId: { in: ["3ano"] } }]);

    prismaMock.cardapio.findMany.mockClear();
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await cardapios();
    const gestao = prismaMock.cardapio.findMany.mock.calls.find((c) => c[0].where.semanaInicio && !c[0].where.status)?.[0];
    expect(gestao.where.OR).toBeUndefined();
  });
});

describe("mensagens: fechamento do ano anterior", () => {
  it("lista da família: conversa só com mensagem no período, última mensagem e não lidas filtradas", async () => {
    await conversas(req("http://t/api/messages/conversations"));
    const args = prismaMock.conversation.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ guardianId: "g1", messages: { some: { createdAt: { gte: INICIO_2027 } } } });
    expect(args.include.messages.where).toEqual({ createdAt: { gte: INICIO_2027 } });
    expect(args.include._count.select.messages.where).toEqual({
      senderId: { not: "g1" },
      readAt: null,
      createdAt: { gte: INICIO_2027 },
    });
  });

  it("lista da família sem filho ativo vem vazia", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    const json = await (await conversas(req("http://t/api/messages/conversations"))).json();
    expect(json.conversations).toEqual([]);
    expect(prismaMock.conversation.findMany).not.toHaveBeenCalled();
  });

  it("lista da gestão continua vendo tudo, sem filtro de período", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await conversas(req("http://t/api/messages/conversations"));
    const args = prismaMock.conversation.findMany.mock.calls[0][0];
    expect(args.where.messages).toBeUndefined();
    expect(args.include.messages.where).toEqual({});
    expect(args.include._count.select.messages.where).toEqual({ senderId: { not: "d1" }, readAt: null });
  });

  it("detalhe da família: mensagens devolvidas e marcação de leitura só no período", async () => {
    await conversa(req("http://t/api/messages/conversations/c1"), ctx("c1"));
    expect(prismaMock.message.findMany.mock.calls[0][0].where).toEqual({
      conversationId: "c1",
      createdAt: { gte: INICIO_2027 },
    });
    expect(prismaMock.message.updateMany.mock.calls[0][0].where).toEqual({
      conversationId: "c1",
      senderId: { not: "g1" },
      readAt: null,
      createdAt: { gte: INICIO_2027 },
    });
  });

  it("detalhe da família sem filho ativo: nenhuma mensagem, nada marcado como lido", async () => {
    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    const json = await (await conversa(req("http://t/api/messages/conversations/c1"), ctx("c1"))).json();
    expect(json.messages).toEqual([]);
    expect(prismaMock.message.findMany.mock.calls[0][0].where).toEqual({ conversationId: "c1", id: { in: [] } });
    expect(prismaMock.message.updateMany.mock.calls[0][0].where.id).toEqual({ in: [] });
  });

  it("detalhe da gestão continua vendo e marcando tudo", async () => {
    sessaoMock.atual = { sub: "staff1", role: "ADMIN", schoolId: "s1" };
    await conversa(req("http://t/api/messages/conversations/c1"), ctx("c1"));
    expect(prismaMock.message.findMany.mock.calls[0][0].where).toEqual({ conversationId: "c1" });
    expect(prismaMock.message.updateMany.mock.calls[0][0].where).toEqual({
      conversationId: "c1",
      senderId: { not: "staff1" },
      readAt: null,
    });
  });

  it("notificações da família: contagem e prévia só no período; sem filho ativo, nenhuma", async () => {
    await notificacoes();
    expect(prismaMock.message.count.mock.calls[0][0].where.createdAt).toEqual({ gte: INICIO_2027 });
    expect(prismaMock.message.findFirst.mock.calls[0][0].where.createdAt).toEqual({ gte: INICIO_2027 });

    prismaMock.guardianStudent.findMany.mockResolvedValue([]);
    await notificacoes();
    expect(prismaMock.message.count.mock.calls[1][0].where.id).toEqual({ in: [] });
    expect(prismaMock.message.findFirst.mock.calls[1][0].where.id).toEqual({ in: [] });
  });

  it("notificações da gestão continuam sem filtro de período", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    await notificacoes();
    expect(prismaMock.message.count.mock.calls[0][0].where.createdAt).toBeUndefined();
    expect(prismaMock.message.findFirst.mock.calls[0][0].where.createdAt).toBeUndefined();
  });
});

describe("responder comunicado: fechamento do ano anterior", () => {
  it("família turma 2027 não responde comunicado antigo (404, busca com as condições da lista)", async () => {
    const res = await responderComunicado(
      new NextRequest("http://t/api/comunicados/c2026/responder", {
        method: "POST",
        body: JSON.stringify({ alunoId: "a1", resposta: "LIDO" }),
      }),
      ctx("c2026"),
    );
    expect(res.status).toBe(404);
    const where = prismaMock.comunicado.findFirst.mock.calls[0][0].where;
    expect(where.OR[0]).toEqual({ audience: "SCHOOL", anoLetivo: { in: [2027] } });
    expect(where.OR[1]).toEqual({ audience: "CLASS", classId: { in: ["2ano"] }, anoLetivo: { gte: 2027 } });
    expect(where.OR[2]).toEqual({ audience: "STUDENT", alunoId: "a1", anoLetivo: { gte: 2027 } });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
