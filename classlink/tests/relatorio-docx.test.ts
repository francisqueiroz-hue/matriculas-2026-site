import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import {
  ErroImportacao,
  TAMANHO_MAXIMO_DOCX,
  aplicarImportacao,
  interpretarRelatorio,
  lerRelatorioDocx,
  nomeConfere,
  paragrafosDoXml,
  problemaNoArquivo,
  resumoImportacao,
} from "@/lib/relatorio-docx";
import { conteudoInicial, conteudoRelatorioSchema } from "@/lib/relatorio-infantil";

/** Monta um .docx mínimo (só o document.xml) com os parágrafos dados. Dados fictícios. */
function docx(paragrafos: string[]): Uint8Array {
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const corpo = paragrafos
    .map((p) => `<w:p><w:pPr><w:rPr><w:sz w:val="28"/></w:rPr></w:pPr><w:r><w:t xml:space="preserve">${p.split("\n").map(esc).join("</w:t><w:br/><w:t>")}</w:t></w:r></w:p>`)
    .join("");
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl><w:tr><w:tc>${corpo}</w:tc></w:tr></w:tbl><w:sectPr/></w:body></w:document>`;
  return zipSync({ "[Content_Types].xml": strToU8("<Types/>"), "word/document.xml": strToU8(xml) });
}

const MODELO = [
  "RELATÓRIO INDIVIDUAL DA ALUNA",
  "ESCOLA: Escola Fictícia ",
  "NOME: Ana Teste da Silva ",
  "PROFESSOR(A): Professora Exemplo",
  "SÉRIE:   Maternalzinho              TURNO: TARDE",
  "Período avaliativo: 2º SEMESTRE",
  "Eixos estruturantes avaliados: Convivência e participação, Brincadeiras.",
  "RELATÓRIO INDIVIDUAL DA ALUNA",
  "Eixos Estruturantes Avaliados:",
  "Convivência e participação, Brincadeiras.",
  "O presente relatório descreve o percurso de Ana neste semestre.",
  "Campo de Experiência: O eu, o outro e o nós",
  "Ana brinca com os colegas e divide os brinquedos.",
  "Ana guarda a mochila sozinha.",
  "Campo de Experiência: Corpo, gestos e movimentos",
  "Ana corre e sobe no escorregador com segurança.",
  "Campo de Experiência: Traços, sons, cores e formas",
  "Ana pinta com tinta guache & gosta de música.",
  "Campo de Experiência: Escuta, fala, pensamento e imaginação",
  "Ana conta histórias curtas.",
  "Campo de Experiência: Espaços, tempos, quantidades, relações e transformações",
  "Ana conta até cinco.",
  "Considerações Finais",
  "Primeiro parágrafo final.",
  "Segundo parágrafo final. Nos encontramos em 2026!",
  "Com carinho,\nTia Exemplo",
];

describe("leitura do .docx no modelo da escola", () => {
  it("separa cabeçalho, apresentação, campos, considerações e assinatura", () => {
    const r = lerRelatorioDocx(docx(MODELO));
    expect(r.nome).toBe("Ana Teste da Silva");
    expect(r.semestre).toBe(2);
    expect(r.conteudo).toMatchObject({
      tratamento: "ALUNA",
      escola: "Escola Fictícia",
      professora: "Professora Exemplo",
      serie: "Maternalzinho",
      turno: "TARDE",
      eixos: "Convivência e participação, Brincadeiras.",
      introducao: "O presente relatório descreve o percurso de Ana neste semestre.",
      consideracoes: "Primeiro parágrafo final.\nSegundo parágrafo final. Nos encontramos em 2026!",
      assinatura: "Com carinho,\nTia Exemplo",
    });
    expect(r.conteudo.campos.euOutroNos).toBe("Ana brinca com os colegas e divide os brinquedos.\nAna guarda a mochila sozinha.");
    expect(r.conteudo.campos.tracosSons).toBe("Ana pinta com tinta guache & gosta de música.");
    expect(r.conteudo.campos.espacosTempos).toBe("Ana conta até cinco.");
    expect(resumoImportacao(r)).toContain("5 de 5 campos");
  });

  it("avisa o ano das considerações finais igual ao do relatório", () => {
    expect(lerRelatorioDocx(docx(MODELO), 2026).avisos.join(" ")).toContain("encontramos em 2026");
    expect(lerRelatorioDocx(docx(MODELO), 2025).avisos.join(" ")).not.toContain("encontramos");
  });

  it("lê relatório do aluno e do 1º semestre", () => {
    const r = interpretarRelatorio(
      MODELO.map((p) => p.replace("DA ALUNA", "DO ALUNO").replace("2º SEMESTRE", "1º semestre")),
    );
    expect(r.conteudo.tratamento).toBe("ALUNO");
    expect(r.semestre).toBe(1);
  });

  it("campo desconhecido vira aviso e não entra em outro campo", () => {
    const r = interpretarRelatorio([...MODELO.slice(0, 22), "Campo de Experiência: Matemática avançada", "Texto solto.", ...MODELO.slice(22)]);
    expect(r.avisos.join(" ")).toContain("Matemática avançada");
    expect(r.conteudo.campos.espacosTempos).toBe("Ana conta até cinco.");
    expect(JSON.stringify(r.conteudo)).not.toContain("Texto solto.");
  });

  it("avisa o que falta no arquivo", () => {
    const r = interpretarRelatorio(MODELO.filter((p) => !p.startsWith("NOME") && !p.startsWith("Período") && !p.includes("Corpo") && !p.includes("escorregador")));
    expect(r.nome).toBeNull();
    expect(r.semestre).toBeNull();
    const avisos = r.avisos.join(" ");
    expect(avisos).toContain('"NOME:"');
    expect(avisos).toContain("Período avaliativo");
    expect(avisos).toContain("Corpo, gestos e movimentos");
  });

  it("recusa documento que não está no modelo", () => {
    expect(() => lerRelatorioDocx(docx(["Lista de compras", "Arroz", "Feijão"]))).toThrow(ErroImportacao);
  });

  it("recusa arquivo que não é .docx de verdade", () => {
    expect(() => lerRelatorioDocx(strToU8("isto não é um zip"))).toThrow(ErroImportacao);
    expect(() => lerRelatorioDocx(zipSync({ "outro.txt": strToU8("x") }))).toThrow(/não parece/);
  });

  it("avisa texto acima do limite em vez de cortar", () => {
    const longo = MODELO.map((p) => (p === "Ana conta até cinco." ? "a".repeat(4100) : p));
    const r = interpretarRelatorio(longo);
    expect(r.conteudo.campos.espacosTempos).toHaveLength(4100);
    expect(r.avisos.join(" ")).toContain("limite é 4000");
  });

  it("decodifica entidades do XML e quebras de linha", () => {
    expect(paragrafosDoXml('<w:body><w:p><w:r><w:t>A &amp; B &#233;</w:t><w:tab/><w:t>C</w:t><w:br/><w:t>D</w:t></w:r></w:p><w:p/></w:body>')).toEqual(["A & B é C\nD"]);
  });
});

describe("conferências antes de importar", () => {
  it("só aceita .docx de até 5 MB", () => {
    expect(problemaNoArquivo({ name: "rel.docx", size: 1000 })).toBeNull();
    expect(problemaNoArquivo({ name: "REL.DOCX", size: 1000 })).toBeNull();
    expect(problemaNoArquivo({ name: "rel.doc", size: 1000 })).toContain(".doc");
    expect(problemaNoArquivo({ name: "rel.pdf", size: 1000 })).toContain(".docx");
    expect(problemaNoArquivo({ name: "rel.docx", size: 0 })).toContain("vazio");
    expect(problemaNoArquivo({ name: "rel.docx", size: TAMANHO_MAXIMO_DOCX + 1 })).toContain("5 MB");
  });

  it("confere o nome do arquivo com o do cadastro", () => {
    expect(nomeConfere("Ana Teste da Silva", "Ana Teste da Silva")).toBe(true);
    expect(nomeConfere("ANA TESTE", "Ana Teste da Silva")).toBe(true);
    expect(nomeConfere("Ana Téste", "Ana Teste da Silva")).toBe(true);
    expect(nomeConfere("Bia Teste", "Ana Teste da Silva")).toBe(false);
    expect(nomeConfere("Ana Souza", "Ana Teste da Silva")).toBe(false);
    expect(nomeConfere("Lizie Barradas", "Lisie Barradas")).toBe(false);
  });

  it("preenche a tela só com o que o arquivo trouxe e fica no formato do relatório", () => {
    const tela = conteudoInicial({ name: "Ana Teste da Silva", turma: "Maternalzinho" });
    tela.campos.corpoGestos = "texto que já estava";
    const r = interpretarRelatorio(MODELO.filter((p) => !p.includes("Corpo") && !p.includes("escorregador")));
    const junto = conteudoRelatorioSchema.parse(aplicarImportacao(tela, r.conteudo));
    expect(junto.campos.corpoGestos).toBe("texto que já estava");
    expect(junto.campos.euOutroNos).toContain("Ana brinca");
    expect(junto.professora).toBe("Professora Exemplo");
  });
});
