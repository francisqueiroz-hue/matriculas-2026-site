import { describe, expect, it } from "vitest";
import {
  FORMATO_ARQUIVO_AVULSO,
  lerArquivoAvulso,
  linhaVazia,
  nomeDoArquivoAvulso,
  rascunhoParaArquivo,
  type RascunhoAvulso,
} from "@/lib/boletim-avulso-arquivo";

const rascunho = (): RascunhoAvulso => ({
  ano: 2026,
  disciplinas: ["Português", "Matemática"],
  comum: { turma: "5º ano", localData: "Cidade, 30 de novembro de 2026", professor: "Prof. Exemplo", coordenacao: "Coord. Exemplo", responsavelPedagogico: "Resp. Exemplo", aulasDadas: ["60", "58", ""] },
  alunos: [
    {
      nome: "Aluno Fictício Um",
      observacoes: "Obs.",
      notas: [
        [{ trabalho: "3", teste: "6,5", prova: "9", nota: "", faltas: "1" }, linhaVazia()[0], linhaVazia()[0]],
        [{ trabalho: "1", teste: "2", prova: "3", nota: "", faltas: "" }, linhaVazia()[0], linhaVazia()[0]],
      ],
      aprovadoProvaFinal: [false, true],
    },
    { nome: "Aluna Fictícia Dois", observacoes: "", notas: [linhaVazia(), linhaVazia()] },
  ],
});

describe("arquivo do boletim avulso", () => {
  it("salva e abre de volta sem perder nada", () => {
    const r = rascunho();
    const lido = lerArquivoAvulso(rascunhoParaArquivo(r));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.avisos).toEqual([]);
    expect(lido.rascunho.disciplinas).toEqual(r.disciplinas);
    expect(lido.rascunho.comum).toEqual(r.comum);
    // Faltas em branco do arquivo antigo abrem no padrão atual (0 faltas, 100%); o resto volta igual.
    const esperado = structuredClone(r.alunos[0]);
    esperado.notas[1][0].faltas = "0";
    expect(lido.rascunho.alunos[0]).toEqual(esperado);
    expect(lido.rascunho.alunos[1].nome).toBe("Aluna Fictícia Dois");
    expect(lido.rascunho.alunos[1].aprovadoProvaFinal).toEqual([false, false]);
  });

  it("inclui formato, versão e data no arquivo", () => {
    const obj = JSON.parse(rascunhoParaArquivo(rascunho(), new Date("2026-11-30T12:00:00Z")));
    expect(obj.formato).toBe(FORMATO_ARQUIVO_AVULSO);
    expect(obj.versao).toBe(1);
    expect(obj.salvoEm).toBe("2026-11-30T12:00:00.000Z");
  });

  it("sugere um nome de arquivo sem acentos", () => {
    expect(nomeDoArquivoAvulso(rascunho(), new Date(2026, 10, 30))).toBe("boletins-avulsos-2026-5-ano-2026-11-30.json");
  });

  it("recusa arquivo que não é JSON ou não é do app", () => {
    expect(lerArquivoAvulso("isto não é json").ok).toBe(false);
    expect(lerArquivoAvulso(JSON.stringify({ formato: "outro" })).ok).toBe(false);
  });

  it("recusa versão mais nova e estrutura quebrada", () => {
    const base = JSON.parse(rascunhoParaArquivo(rascunho()));
    const nova = lerArquivoAvulso(JSON.stringify({ ...base, versao: 99 }));
    expect(nova.ok).toBe(false);
    if (!nova.ok) expect(nova.erro).toMatch(/versão mais nova/);
    expect(lerArquivoAvulso(JSON.stringify({ ...base, alunos: [] })).ok).toBe(false);
    expect(lerArquivoAvulso(JSON.stringify({ ...base, disciplinas: "Português" })).ok).toBe(false);
  });

  it("completa notas faltando e avisa sobre notas acima do máximo", () => {
    const base = JSON.parse(rascunhoParaArquivo(rascunho()));
    base.alunos[1].notas = [[{ trabalho: "5", teste: "8" }]];
    const lido = lerArquivoAvulso(JSON.stringify(base));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.rascunho.alunos[1].notas).toHaveLength(2);
    expect(lido.rascunho.alunos[1].notas[0]).toHaveLength(3);
    expect(lido.rascunho.alunos[1].notas[0][0]).toEqual({ trabalho: "5", teste: "8", prova: "", nota: "", faltas: "0" });
    expect(lido.avisos.join(" ")).toMatch(/2 nota\(s\) acima do máximo/);
  });

  it("ignora notas de disciplinas que não existem mais", () => {
    const base = JSON.parse(rascunhoParaArquivo(rascunho()));
    base.alunos[0].notas.push(linhaVazia());
    const lido = lerArquivoAvulso(JSON.stringify(base));
    expect(lido.ok).toBe(true);
    if (lido.ok) {
      expect(lido.rascunho.alunos[0].notas).toHaveLength(2);
      expect(lido.avisos[0]).toMatch(/ignoradas/);
    }
  });
});

describe("arquivo com nota do trimestre direto", () => {
  it("guarda e devolve a nota direta", () => {
    const r = rascunho();
    r.alunos[1].notas[0][0] = { trabalho: "", teste: "", prova: "", nota: "6,6", faltas: "0" };
    const lido = lerArquivoAvulso(rascunhoParaArquivo(r));
    expect(lido.ok && lido.rascunho.alunos[1].notas[0][0]).toEqual({ trabalho: "", teste: "", prova: "", nota: "6,6", faltas: "0" });
  });
});

describe("aluno em branco", () => {
  it("reconhece aluno incluído e nunca preenchido", async () => {
    const { alunoEmBranco } = await import("@/lib/boletim-avulso-arquivo");
    const vazio = { nome: "", observacoes: "", notas: [linhaVazia(), linhaVazia()] };
    expect(alunoEmBranco(vazio)).toBe(true);
    expect(alunoEmBranco({ ...vazio, nome: " " })).toBe(true);
    expect(alunoEmBranco({ ...vazio, nome: "Fulano" })).toBe(false);
    const comNota = { ...vazio, notas: [[{ trabalho: "", teste: "", prova: "", nota: "6", faltas: "" }, linhaVazia()[0], linhaVazia()[0]], linhaVazia()] };
    expect(alunoEmBranco(comNota)).toBe(false);
    expect(alunoEmBranco({ ...vazio, observacoes: "x" })).toBe(false);
  });
});
