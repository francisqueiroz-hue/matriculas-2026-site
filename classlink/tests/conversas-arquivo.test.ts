import { describe, expect, it } from "vitest";
import { podeArquivarConversa, corteArquivamentoAutomatico } from "@/lib/conversas-arquivo";
import { readFileSync } from "node:fs";
describe("arquivamento de conversas", () => {
  it("só após encerramento do ano da última atividade", () => {
    expect(podeArquivarConversa(new Date("2026-12-10T12:00:00Z"), new Date("2026-12-18T12:00:00Z"))).toBe(false);
    expect(podeArquivarConversa(new Date("2026-12-10T12:00:00Z"), new Date("2027-01-01T00:00:00Z"))).toBe(true);
    expect(corteArquivamentoAutomatico(new Date("2027-02-01T00:00:00Z")).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
  it("excluir/arquivar só direção, coordenação fora", () => {
    const src = readFileSync("src/lib/permissoes-mensagens.ts", "utf8");
    expect(src).toContain("ehDirecao(user)");
    expect(src).not.toContain('funcao !== "DIRECAO" && funcao !== "COORDENACAO"');
    expect(src).toContain("Só a direção pode excluir ou arquivar conversas");
  });
});
