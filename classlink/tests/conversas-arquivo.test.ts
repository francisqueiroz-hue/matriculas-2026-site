import { describe, expect, it } from "vitest";
import { podeArquivarConversa, corteArquivamentoAutomatico } from "@/lib/conversas-arquivo";
import { readFileSync } from "node:fs";
describe("arquivamento de conversas", () => {
  it("automático só após encerramento; manual da direção não espera o ano", () => {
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
  it("manual não tem trava de ano nas rotas PATCH", () => {
    for (const f of ["src/app/api/messages/conversations/[id]/route.ts","src/app/api/team-messages/conversations/[id]/route.ts","src/app/api/team-messages/geral/[id]/route.ts"]) {
      const rota = readFileSync(f, "utf8");
      expect(rota).not.toContain("Só arquiva após o encerramento");
      expect(rota).toContain("exigirPodeExcluirConversa");
    }
  });
  it("família não consulta arquivo; escola consulta, direção vê toda a escola", () => {
    const lista = readFileSync("src/app/api/messages/conversations/route.ts", "utf8");
    const detalhe = readFileSync("src/app/api/messages/conversations/[id]/route.ts", "utf8");
    expect(lista).toContain("podeConsultarArquivadasMensagens");
    expect(lista).toContain("staff: { schoolId: session.schoolId }");
    expect(detalhe).toContain('perfilDoUsuario(session.sub)) !== "gestao"');
    expect(detalhe).toContain("direcaoConsultandoArquivo");
    expect(lista).toContain("staffId_guardianId_anoLetivo"); expect(lista).toContain("ano novo = conversa nova limpa");
  });
});
