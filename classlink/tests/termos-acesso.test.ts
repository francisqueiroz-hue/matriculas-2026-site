import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { agruparLinks, getNavLinks } from "@/lib/nav-links";

describe("acesso à Política de Privacidade e aos Termos", () => {
  it("direção vê os dois documentos no menu, na seção Ajuda", () => {
    const grupos = agruparLinks(getNavLinks({ role: "ADMIN", isCoordenacao: false }));
    const ajuda = grupos.find((g) => g.titulo === "Ajuda");
    expect(ajuda?.links.map((l) => [l.label, l.href])).toContainEqual(["Política de Privacidade", "/privacidade"]);
    expect(ajuda?.links.map((l) => [l.label, l.href])).toContainEqual(["Termos de Uso", "/termos"]);
  });

  it("todos os perfis conseguem consultar os documentos pelo menu", () => {
    for (const user of [
      { role: "ADMIN", isCoordenacao: false },
      { role: "STAFF", isCoordenacao: true },
      { role: "STAFF", isCoordenacao: false },
      { role: "GUARDIAN", isCoordenacao: false },
    ] as const) {
      const hrefs = getNavLinks(user).map((l) => l.href);
      expect(hrefs).toContain("/privacidade");
      expect(hrefs).toContain("/termos");
    }
  });

  it("Política descreve arquivamento manual/automático das conversas e retenção", () => {
    const fonte = readFileSync("src/app/privacidade/page.tsx", "utf8");
    expect(fonte).toContain("arquivar uma conversa manualmente durante o ano letivo");
    expect(fonte).toContain("a família perde o acesso àquela conversa");
    expect(fonte).toContain("escola continua podendo consultar o histórico arquivado");
    expect(fonte).toContain("arquivadas automaticamente para as famílias");
    expect(fonte).toContain("uma nova conversa é iniciada");
    expect(fonte).toContain("guarda as mensagens arquivadas por até 12 meses após o fim do ano letivo");
  });

  it("Minha conta mostra os links no topo e ler não registra aceite", () => {
    const fonte = readFileSync("src/app/dashboard/conta/page.tsx", "utf8");
    expect(fonte).toContain("Privacidade e termos");
    expect(fonte).toContain('href="/privacidade"');
    expect(fonte).toContain('href="/termos"');
    expect(fonte).toContain("Abrir para ler não registra aceite");
    expect(fonte.indexOf("Privacidade e termos")).toBeLessThan(fonte.indexOf("Excluir minha conta"));
  });
});
