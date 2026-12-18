import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({ user: { update: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/lib/session", async (orig) => ({
  ...(await orig<typeof import("@/lib/session")>()),
  requireSession: async () => ({ sub: "u1", role: "GUARDIAN", schoolId: "s1", name: "Família" }),
}));

import { POST } from "@/app/api/account/termos/route";
import { VERSAO_TERMOS } from "@/lib/termos";

const req = (corpo: unknown) =>
  new NextRequest("http://t/api/account/termos", {
    method: "POST",
    body: JSON.stringify(corpo),
    headers: { "x-real-ip": "200.1.2.3" },
  });

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.update.mockResolvedValue({});
});

describe("POST /api/account/termos", () => {
  it("grava versão, data e IP de quem aceitou a versão vigente", async () => {
    const res = await POST(req({ versao: VERSAO_TERMOS }));
    expect(res.status).toBe(200);
    const args = prismaMock.user.update.mock.calls[0][0];
    expect(args.where).toEqual({ id: "u1" });
    expect(args.data.termosVersao).toBe(VERSAO_TERMOS);
    expect(args.data.termosAceitosEm).toBeInstanceOf(Date);
    expect(args.data.termosAceitosIp).toBe("200.1.2.3");
  });

  it("recusa versão antiga (tela desatualizada) sem gravar", async () => {
    const res = await POST(req({ versao: "2026-08-10" }));
    expect(res.status).toBe(409);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });

  it("recusa corpo sem versão", async () => {
    const res = await POST(req({}));
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(prismaMock.user.update).not.toHaveBeenCalled();
  });
});
