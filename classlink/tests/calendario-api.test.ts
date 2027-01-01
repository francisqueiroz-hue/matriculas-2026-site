import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Aba Calendário: leitura para toda a escola (semeando 2027 na primeira leitura) e edição
 * só da direção e da coordenação — secretaria, professores e famílias recebem 403 na escrita.
 */

type EventoBanco = {
  id: string;
  schoolId: string;
  calendarioId: string;
  ano: number;
  inicio: Date;
  fim: Date;
  descricao: string;
  tipo: string;
  contaLetivo: boolean;
};

const banco = vi.hoisted(() => ({
  calendario: null as null | {
    id: string;
    schoolId: string;
    ano: number;
    inicioLetivo: Date;
    fimLetivo: Date;
  },
  eventos: [] as EventoBanco[],
  proximoId: 1,
}));

const PERFIS: Record<string, { role: string; funcao: string | null; isCoordenacao: boolean }> = {
  d1: { role: "ADMIN", funcao: "DIRECAO", isCoordenacao: false },
  s9: { role: "ADMIN", funcao: "SECRETARIA", isCoordenacao: false },
  c1: { role: "STAFF", funcao: "COORDENACAO", isCoordenacao: true },
  p1: { role: "STAFF", funcao: "PROFESSOR", isCoordenacao: false },
  g1: { role: "GUARDIAN", funcao: null, isCoordenacao: false },
};

const prismaMock = vi.hoisted(() => {
  const comEventos = () =>
    banco.calendario
      ? {
          ...banco.calendario,
          eventos: [...banco.eventos].sort((a, b) => a.inicio.getTime() - b.inicio.getTime()),
        }
      : null;
  const mock = {
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => PERFIS[where.id] ?? null),
    },
    calendarioAno: {
      findUnique: vi.fn(async () => comEventos()),
      findUniqueOrThrow: vi.fn(async () => comEventos()),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        banco.calendario = { id: "cal1", ...(data as object) } as typeof banco.calendario;
        return banco.calendario;
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(banco.calendario as object, data);
        return comEventos();
      }),
    },
    calendarioEvento: {
      createMany: vi.fn(async ({ data }: { data: Record<string, unknown>[] }) => {
        for (const d of data) banco.eventos.push({ id: `e${banco.proximoId++}`, ...(d as object) } as EventoBanco);
        return { count: data.length };
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const criado = { id: `e${banco.proximoId++}`, ...(data as object) } as EventoBanco;
        banco.eventos.push(criado);
        return criado;
      }),
      findFirst: vi.fn(
        async ({ where }: { where: { id: string; schoolId: string } }) =>
          banco.eventos.find((e) => e.id === where.id && e.schoolId === where.schoolId) ?? null,
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const evento = banco.eventos.find((e) => e.id === where.id) as EventoBanco;
        Object.assign(evento, data);
        return evento;
      }),
      delete: vi.fn(async ({ where }: { where: { id: string } }) => {
        banco.eventos = banco.eventos.filter((e) => e.id !== where.id);
        return {};
      }),
    },
    $transaction: vi.fn(async (fn: (tx: typeof mock) => Promise<unknown>) => fn(mock)),
  };
  return mock;
});
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));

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

import { GET, PATCH, POST } from "@/app/api/calendario/route";
import { DELETE, PUT } from "@/app/api/calendario/[id]/route";

const DIRECAO: Sessao = { sub: "d1", role: "ADMIN", schoolId: "s1", name: "Direção" };
const SECRETARIA: Sessao = { sub: "s9", role: "ADMIN", schoolId: "s1", name: "Secretaria" };
const COORDENACAO: Sessao = { sub: "c1", role: "STAFF", schoolId: "s1", name: "Coord" };
const PROFESSORA: Sessao = { sub: "p1", role: "STAFF", schoolId: "s1", name: "Prof" };
const MAE: Sessao = { sub: "g1", role: "GUARDIAN", schoolId: "s1", name: "Ana Souza" };

const pedido = (metodo: string, corpo?: unknown, ano?: number) =>
  new NextRequest(`http://localhost/api/calendario${ano ? `?ano=${ano}` : ""}`, {
    method: metodo,
    body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { "Content-Type": "application/json" },
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

const NOVA_DATA = {
  inicio: "2027-08-14",
  fim: "2027-08-14",
  descricao: "Festa da Família (sábado letivo)",
  tipo: "FESTA",
  contaLetivo: true,
};

beforeEach(() => {
  // Cenários escritos no contexto de dez/2026 (2026 corrente, 2027 seguinte):
  // fixa o relógio para a virada de ano não quebrar as expectativas.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T12:00:00-03:00"));
  banco.calendario = null;
  banco.eventos = [];
  banco.proximoId = 1;
  vi.clearAllMocks();
});

describe("calendário escolar — leitura e semeadura", () => {
  it("primeira leitura semeia 2027 com 200 dias letivos; família lê sem poder editar", async () => {
    sessaoMock.atual = MAE;
    const resposta = await GET(pedido("GET"));
    expect(resposta.status).toBe(200);
    const dados = await resposta.json();
    expect(dados.podeEditar).toBe(false);
    expect(dados.calendario.ano).toBe(2027);
    expect(dados.calendario.inicioLetivo).toBe("2027-02-01");
    expect(dados.calendario.fimLetivo).toBe("2027-12-10");
    expect(dados.calendario.totalDiasLetivos).toBe(200);
    expect(dados.calendario.diasLetivosPorMes).toEqual([0, 15, 22, 19, 19, 21, 14, 22, 21, 19, 19, 9]);
    expect(dados.calendario.eventos.length).toBeGreaterThan(40);
    expect(banco.eventos.length).toBe(dados.calendario.eventos.length);

    // Segunda leitura não semeia de novo.
    const deNovo = await (await GET(pedido("GET"))).json();
    expect(deNovo.calendario.eventos.length).toBe(dados.calendario.eventos.length);
    expect(banco.eventos.length).toBe(dados.calendario.eventos.length);
  });

  it("direção e coordenação leem com podeEditar; secretaria e professora, sem", async () => {
    for (const [sessao, esperado] of [
      [DIRECAO, true],
      [COORDENACAO, true],
      [SECRETARIA, false],
      [PROFESSORA, false],
    ] as const) {
      sessaoMock.atual = sessao;
      const dados = await (await GET(pedido("GET"))).json();
      expect(dados.podeEditar).toBe(esperado);
    }
  });
});

describe("calendário escolar — edição só da direção e da coordenação", () => {
  it("secretaria, professora e família recebem 403 ao criar, editar, excluir e mudar o período", async () => {
    sessaoMock.atual = DIRECAO;
    await GET(pedido("GET")); // semeia
    const algumId = banco.eventos[0].id;

    for (const sessao of [SECRETARIA, PROFESSORA, MAE]) {
      sessaoMock.atual = sessao;
      expect((await POST(pedido("POST", NOVA_DATA))).status).toBe(403);
      expect((await PUT(pedido("PUT", NOVA_DATA), ctx(algumId))).status).toBe(403);
      expect((await DELETE(pedido("DELETE"), ctx(algumId))).status).toBe(403);
      expect(
        (await PATCH(pedido("PATCH", { inicioLetivo: "2027-02-01", fimLetivo: "2027-12-10" }))).status,
      ).toBe(403);
    }
  });

  it("direção cria, coordenação edita e exclui; dias letivos recalculam", async () => {
    sessaoMock.atual = DIRECAO;
    await GET(pedido("GET")); // semeia

    const criada = await POST(pedido("POST", NOVA_DATA));
    expect(criada.status).toBe(201);
    const { evento } = await criada.json();
    expect(evento.descricao).toBe(NOVA_DATA.descricao);

    // Sábado letivo novo: 201 dias.
    let dados = await (await GET(pedido("GET"))).json();
    expect(dados.calendario.totalDiasLetivos).toBe(201);

    sessaoMock.atual = COORDENACAO;
    const editada = await PUT(
      pedido("PUT", { ...NOVA_DATA, descricao: "Festa da Família", contaLetivo: false }),
      ctx(evento.id),
    );
    expect(editada.status).toBe(200);
    dados = await (await GET(pedido("GET"))).json();
    expect(dados.calendario.totalDiasLetivos).toBe(200);

    expect((await DELETE(pedido("DELETE"), ctx(evento.id))).status).toBe(200);
    dados = await (await GET(pedido("GET"))).json();
    expect(dados.calendario.eventos.some((e: { id: string }) => e.id === evento.id)).toBe(false);
    expect(dados.calendario.totalDiasLetivos).toBe(200);
  });

  it("direção muda o período letivo e a conta acompanha", async () => {
    sessaoMock.atual = DIRECAO;
    await GET(pedido("GET")); // semeia
    const resposta = await PATCH(
      pedido("PATCH", { inicioLetivo: "2027-02-01", fimLetivo: "2027-12-09" }),
    );
    expect(resposta.status).toBe(200);
    const { calendario } = await resposta.json();
    expect(calendario.fimLetivo).toBe("2027-12-09");
    expect(calendario.totalDiasLetivos).toBe(199);
  });

  it("data de outra escola não é editada nem excluída", async () => {
    sessaoMock.atual = DIRECAO;
    await GET(pedido("GET")); // semeia
    banco.eventos[0].schoolId = "outra-escola";
    const id = banco.eventos[0].id;
    expect((await PUT(pedido("PUT", NOVA_DATA), ctx(id))).status).toBe(404);
    expect((await DELETE(pedido("DELETE"), ctx(id))).status).toBe(404);
  });
});

describe("calendário escolar 2026 — semeadura pelo seletor", () => {
  it("GET ?ano=2026 semeia 2026 (encerramento 11/12, festa de encerramento 15/12); família só lê", async () => {
    sessaoMock.atual = MAE;
    const resposta = await GET(pedido("GET", undefined, 2026));
    expect(resposta.status).toBe(200);
    const dados = await resposta.json();
    expect(dados.podeEditar).toBe(false);
    expect(dados.calendario.ano).toBe(2026);
    expect(dados.calendario.fimLetivo).toBe("2026-12-11");
    expect(dados.anosVisiveis).toEqual([2026, 2027]);
    expect(dados.calendario.eventos.some((e: { inicio: string; descricao: string }) =>
      e.inicio === "2026-12-15" && e.descricao.includes("Festa de encerramento"))).toBe(true);
  });
});
