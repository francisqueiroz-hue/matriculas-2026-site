import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  // Turma do aluno por ano (sem registro: a turma atual vale).
  alunoTurmaAno: { findMany: vi.fn(async () => [] as unknown[]), findFirst: vi.fn(async () => null) },
  student: { findFirst: vi.fn() },
  attendance: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/visibilidade-server", () => ({ exigirArea: async () => {} }));
vi.mock("@/lib/turmas-acesso", () => ({ exigirPodeVerAluno: async () => {} }));
const sessaoMock = vi.hoisted(() => ({ atual: { sub: "g1", role: "GUARDIAN", schoolId: "s1" } }));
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

import { GET as frequenciaDoAluno } from "@/app/api/attendance/[studentId]/route";
import {
  calcResumoFrequencia,
  abaixoDoMinimoLegal,
  mesReferenciaParaIntervalo,
  mesAtualReferencia,
  dataParaMeiaNoiteUtc,
  PERCENTUAL_FREQUENCIA_MINIMO,
} from "@/lib/attendance";

describe("calcResumoFrequencia", () => {
  it("conta presenças, atrasos, faltas e faltas justificadas separadamente", () => {
    const resumo = calcResumoFrequencia(["PRESENT", "PRESENT", "LATE", "ABSENT", "JUSTIFIED"]);
    expect(resumo).toEqual({ total: 5, presentes: 2, atrasos: 1, faltas: 1, justificadas: 1, percentual: 60 });
  });

  it("conta presença e atraso como frequência para o percentual", () => {
    const resumo = calcResumoFrequencia(["PRESENT", "LATE", "LATE", "LATE"]);
    expect(resumo.percentual).toBe(100);
  });

  it("conta falta justificada como ausência para o percentual", () => {
    const resumo = calcResumoFrequencia(["JUSTIFIED", "JUSTIFIED", "JUSTIFIED", "PRESENT"]);
    expect(resumo.percentual).toBe(25);
  });

  it("retorna percentual null quando não há registros", () => {
    expect(calcResumoFrequencia([]).percentual).toBeNull();
  });

  it("arredonda o percentual em duas casas decimais", () => {
    const resumo = calcResumoFrequencia(["PRESENT", "PRESENT", "ABSENT"]);
    expect(resumo.percentual).toBe(66.67);
  });
});

describe("abaixoDoMinimoLegal", () => {
  it(`considera abaixo do mínimo quando o percentual é menor que ${PERCENTUAL_FREQUENCIA_MINIMO}%`, () => {
    expect(abaixoDoMinimoLegal(74.99)).toBe(true);
    expect(abaixoDoMinimoLegal(75)).toBe(false);
    expect(abaixoDoMinimoLegal(100)).toBe(false);
  });

  it("nunca considera abaixo do mínimo quando não há registros (percentual null)", () => {
    expect(abaixoDoMinimoLegal(null)).toBe(false);
  });
});

describe("mesReferenciaParaIntervalo", () => {
  it("retorna o intervalo [início, fim) do mês em UTC", () => {
    const { inicio, fim } = mesReferenciaParaIntervalo("2026-02");
    expect(inicio.toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(fim.toISOString()).toBe("2026-03-01T00:00:00.000Z");
  });

  it("rejeita formatos inválidos", () => {
    expect(() => mesReferenciaParaIntervalo("2026-2")).toThrow(/inválido/);
    expect(() => mesReferenciaParaIntervalo("2026-13")).toThrow(/inválido/);
    expect(() => mesReferenciaParaIntervalo("fevereiro-2026")).toThrow(/inválido/);
  });
});

describe("mesAtualReferencia", () => {
  it("calcula o mês corrente no fuso horário da escola (America/Sao_Paulo), não em UTC", () => {
    vi.useFakeTimers();
    try {
      // 01/09 00:30 UTC == 31/08 21:30 em Brasília (UTC-3): ainda é agosto para a escola.
      vi.setSystemTime(new Date("2026-09-01T00:30:00.000Z"));
      expect(mesAtualReferencia()).toBe("2026-08");
    } finally {
      vi.useRealTimers();
    }
  });

  it("retorna o formato AAAA-MM", () => {
    expect(mesAtualReferencia()).toMatch(/^\d{4}-\d{2}$/);
  });
});

describe("dataParaMeiaNoiteUtc", () => {
  it("normaliza AAAA-MM-DD para meia-noite UTC", () => {
    expect(dataParaMeiaNoiteUtc("2026-02-15").toISOString()).toBe("2026-02-15T00:00:00.000Z");
  });

  it("rejeita formatos inválidos", () => {
    expect(() => dataParaMeiaNoiteUtc("15/02/2026")).toThrow(/inválida/);
    expect(() => dataParaMeiaNoiteUtc("2026-02-30")).not.toThrow(); // Date aceita e normaliza (comportamento do JS Date)
    expect(() => dataParaMeiaNoiteUtc("não é uma data")).toThrow(/inválida/);
  });
});

describe("GET /api/attendance/[studentId]: fechamento do ano anterior para a família", () => {
  const ctx = { params: Promise.resolve({ studentId: "al1" }) } as never;
  const get = (mes: string) => frequenciaDoAluno(new NextRequest(`http://t/api/attendance/al1?mes=${mes}`), ctx);
  const registro = { date: new Date("2026-11-10T00:00:00Z"), status: "PRESENT" };

  beforeEach(() => {
    vi.clearAllMocks();
    sessaoMock.atual = { sub: "g1", role: "GUARDIAN", schoolId: "s1" };
    // Aluno já na turma de 2027: a frequência de 2026 fechou para a família.
    prismaMock.student.findFirst.mockResolvedValue({ id: "al1", name: "Lia", class: { id: "t27", name: "2º Ano A", year: 2027 } });
    prismaMock.attendance.findMany.mockResolvedValue([registro]);
  });

  it("família com turma de 2027 não vê mês de 2026: registros vazios e resumo zerado, sem consultar", async () => {
    const r = await get("2026-11");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.registros).toEqual([]);
    expect(j.resumo).toEqual({ total: 0, presentes: 0, atrasos: 0, faltas: 0, justificadas: 0, percentual: null });
    expect(j.abaixoDoMinimo).toBe(false);
    expect(prismaMock.attendance.findMany).not.toHaveBeenCalled();
  });

  it("família vê mês do ano da turma atual (2027)", async () => {
    const r = await get("2027-02");
    expect(r.status).toBe(200);
    expect((await r.json()).registros).toHaveLength(1);
    expect(prismaMock.attendance.findMany).toHaveBeenCalledTimes(1);
  });

  it("já passado para 2027 mas com turma em 2026: a família vê 2026 até 31/12 e, em 2027, só 2027 (Francis, 08/12/2026)", async () => {
    prismaMock.alunoTurmaAno.findMany.mockResolvedValue([{ studentId: "al1", class: { id: "t26", name: "1º Ano A", year: 2026 } }]);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-08T12:00:00-03:00"));
      expect((await (await get("2026-11")).json()).registros).toHaveLength(1);
      expect((await (await get("2027-02")).json()).registros).toEqual([]);
      vi.setSystemTime(new Date("2027-01-02T12:00:00-03:00"));
      expect((await (await get("2026-11")).json()).registros).toEqual([]);
    } finally {
      vi.useRealTimers();
      prismaMock.alunoTurmaAno.findMany.mockResolvedValue([]);
    }
  });

  it("equipe continua vendo mês do ano anterior", async () => {
    sessaoMock.atual = { sub: "d1", role: "ADMIN", schoolId: "s1" };
    const r = await get("2026-11");
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.registros).toHaveLength(1);
    expect(j.resumo.total).toBe(1);
  });
});
