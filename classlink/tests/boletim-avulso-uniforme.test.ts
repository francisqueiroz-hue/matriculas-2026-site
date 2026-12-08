import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  disciplina: { findMany: vi.fn() },
  nota: { findMany: vi.fn() },
  resultadoProvaFinal: { findMany: vi.fn() },
  classTeacher: { findMany: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));

import { alinharDisciplinas, casarDisciplinas, mesmaDisciplina } from "@/lib/boletim-disciplinas";
import { alinharRascunhoAoApp, lerArquivoAvulso, linhaVazia, rascunhoParaArquivo, type RascunhoAvulso } from "@/lib/boletim-avulso-arquivo";
import { MODELO_PADRAO, alinharBoletimAvulso, avulsoParaEditavel, calcularLinhas, type BoletimAvulso } from "@/lib/boletim-modelo";
import { boletinsPreenchidos } from "@/lib/boletim-pdf-server";
import { gerarBoletimPdf } from "@/lib/boletim-pdf";

/** Disciplinas como estão cadastradas no app (Notas), em ordem alfabética. */
const DO_APP = ["Artes", "Ciências", "Ed. Ambiental", "Ed. Física", "Geografia", "História", "Inglês", "L. Portuguesa", "Matemática", "Orient. Educ"];
/** Disciplinas como estavam no arquivo do 5º ano salvo pelo avulso (outra ordem e outros nomes). */
const DO_ARQUIVO = ["Língua Portuguesa", "Matemática", "Ciências", "Geografia", "História", "Inglês", "Educação Física", "Educação Ambiental", "Artes", "Orientação Educ."];

describe("disciplinas do avulso = disciplinas do app", () => {
  it("reconhece as abreviações do app", () => {
    expect(mesmaDisciplina("Língua Portuguesa", "L. Portuguesa")).toBe(true);
    expect(mesmaDisciplina("Educação Física", "Ed. Física")).toBe(true);
    expect(mesmaDisciplina("Orientação Educ.", "Orient. Educ")).toBe(true);
    expect(mesmaDisciplina("Educação Física", "Ed. Ambiental")).toBe(false);
    expect(mesmaDisciplina("Português", "L. Portuguesa")).toBe(false);
  });

  it("casa as 10 disciplinas do arquivo do 5º ano com as do app", () => {
    const c = casarDisciplinas(DO_ARQUIVO, DO_APP);
    expect(c.map((k) => (k === null ? null : DO_APP[k]))).toEqual([
      "L. Portuguesa", "Matemática", "Ciências", "Geografia", "História", "Inglês", "Ed. Física", "Ed. Ambiental", "Artes", "Orient. Educ",
    ]);
  });

  it("na dúvida não casa (fica como disciplina fora do app)", () => {
    expect(casarDisciplinas(["Ed. Física"], ["Educação Física", "Educação Física Adaptada"])).toEqual([0]);
    expect(casarDisciplinas(["Ed. F."], ["Ed. Física", "Ed. Financeira"])).toEqual([null]);
  });

  it("ordem e nomes do app; extras no fim; as que faltam entram em branco", () => {
    const al = alinharDisciplinas(["Matemática", "Ensino Religioso", "Língua Portuguesa"], ["Artes", "L. Portuguesa", "Matemática"]);
    expect(al.disciplinas).toEqual(["Artes", "L. Portuguesa", "Matemática", "Ensino Religioso"]);
    expect(al.origem).toEqual([null, 2, 0, 1]);
    expect(al.incluidas).toEqual(["Artes"]);
    expect(al.extras).toEqual(["Ensino Religioso"]);
    expect(al.renomeadas).toEqual([["Língua Portuguesa", "L. Portuguesa"]]);
  });

  it("já alinhado ou sem disciplinas no app: nada muda", () => {
    expect(alinharDisciplinas(DO_APP, DO_APP).mudou).toBe(false);
    expect(alinharDisciplinas(DO_ARQUIVO, []).mudou).toBe(false);
  });
});

/** Arquivo salvo antes da uniformização, com notas diferentes em cada disciplina para conferir que cada uma vai junto. */
function arquivoAntigo(): string {
  const r: RascunhoAvulso = {
    ano: 2026,
    disciplinas: DO_ARQUIVO,
    comum: { turma: "5º ano", localData: "", professor: "", coordenacao: "", responsavelPedagogico: "", aulasDadas: ["", "", ""] },
    alunos: [
      {
        nome: "Aluno Fictício",
        observacoes: "",
        notas: DO_ARQUIVO.map((_, d) => [
          { trabalho: "", teste: "", prova: "", nota: String(d % 10), faltas: String(d) },
          { trabalho: "2", teste: "5", prova: String(d), nota: "", faltas: "" },
          linhaVazia()[0],
        ]),
        aprovadoProvaFinal: DO_ARQUIVO.map((n) => n === "Língua Portuguesa"),
      },
    ],
  };
  return JSON.stringify({ ...JSON.parse(rascunhoParaArquivo(r)), versao: 1 });
}

describe("arquivo .json salvo antes continua abrindo sem perda", () => {
  it("cada nota, falta e 'Aprovado' acompanha a sua disciplina", () => {
    const lido = lerArquivoAvulso(arquivoAntigo());
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const antes = lido.rascunho;
    const { rascunho, avisos } = alinharRascunhoAoApp(antes, DO_APP);
    expect(rascunho.disciplinas).toEqual(DO_APP);
    expect(avisos[0]).toContain("Nenhuma nota foi alterada");
    for (const [i, nomeAntigo] of DO_ARQUIVO.entries()) {
      const k = casarDisciplinas([nomeAntigo], DO_APP)[0]!;
      expect(rascunho.alunos[0].notas[k]).toEqual(antes.alunos[0].notas[i]);
      expect(rascunho.alunos[0].aprovadoProvaFinal?.[k]).toBe(antes.alunos[0].aprovadoProvaFinal?.[i]);
    }
    // Nada some: as mesmas células, só em outra ordem.
    const ordenar = (x: unknown[]) => x.map((v) => JSON.stringify(v)).sort();
    expect(ordenar(rascunho.alunos[0].notas)).toEqual(ordenar(antes.alunos[0].notas));
    // Salvo de novo, abre igual e já não precisa de ajuste.
    const relido = lerArquivoAvulso(rascunhoParaArquivo(rascunho));
    expect(relido.ok && relido.rascunho.alunos).toEqual(rascunho.alunos);
    expect(relido.ok && alinharRascunhoAoApp(relido.rascunho, DO_APP).avisos).toEqual([]);
  });
});

describe("PDF do avulso = PDF do app", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    prismaMock.disciplina.findMany.mockResolvedValue(DO_APP.map((nome, i) => ({ id: `d${i}`, nome })));
    prismaMock.resultadoProvaFinal.findMany.mockResolvedValue([{ studentId: "a1", disciplinaId: "d7", anoLetivo: 2026 }]);
    prismaMock.classTeacher.findMany.mockResolvedValue([]);
  });
  afterEach(() => vi.useRealTimers());

  it("mesmas notas digitadas no app e no avulso (com nomes antigos) geram o mesmo boletim, byte a byte", async () => {
    // Notas no app: trabalho, teste e prova; L. Portuguesa abaixo de 6 com "Aprovado" após a prova final.
    const partes = (d: number, t: number) => (d === 7 ? { trabalho: 1, teste: 3, prova: 4 + t } : { trabalho: 2 + (t % 2), teste: 5 + (d % 3), prova: 6 + ((d + t) % 5) });
    const notas = DO_APP.flatMap((_, d) => (["PRIMEIRO", "SEGUNDO", "TERCEIRO"] as const).map((trimestre, t) => ({ studentId: "a1", disciplinaId: `d${d}`, trimestre, anoLetivo: 2026, ...partes(d, t) })));
    prismaMock.nota.findMany.mockResolvedValue(notas);
    const [doApp] = await boletinsPreenchidos("s1", [{ id: "a1", name: "Aluno Fictício", classId: "c1", class: { name: "5º Ano A", year: 2026 } }], MODELO_PADRAO);

    // O mesmo aluno digitado no avulso, com as disciplinas na ordem e nos nomes do arquivo antigo.
    const txt = (n: number) => String(n).replace(".", ",");
    const avulso: BoletimAvulso = {
      aluno: "Aluno Fictício",
      turma: "5º Ano A",
      linhas: DO_ARQUIVO.map((nome) => {
        const d = casarDisciplinas([nome], DO_APP)[0]!;
        return {
          disciplina: nome,
          aprovadoProvaFinal: d === 7,
          trimestres: [0, 1, 2].map((t) => {
            const p = partes(d, t);
            return { trabalho: txt(p.trabalho), teste: txt(p.teste), prova: txt(p.prova), nota: "", faltas: "0" };
          }),
        };
      }),
      aulasDadas: ["", "", ""],
      observacoes: "",
      localData: doApp.localData,
      professor: doApp.professor,
      coordenacao: doApp.coordenacao,
      responsavelPedagogico: doApp.responsavelPedagogico,
    };
    const impressaoAvulso = avulsoParaEditavel(alinharBoletimAvulso(avulso, DO_APP), "a1");

    expect(calcularLinhas(impressaoAvulso)).toEqual(calcularLinhas(doApp));
    expect(calcularLinhas(impressaoAvulso).find((l) => l.disciplina === "L. Portuguesa")?.situacao).toBe("Aprovado");
    const pdfApp = await gerarBoletimPdf({ modelo: MODELO_PADRAO, ano: 2026 }, [doApp]);
    const pdfAvulso = await gerarBoletimPdf({ modelo: MODELO_PADRAO, ano: 2026 }, [impressaoAvulso]);
    expect(Buffer.from(pdfAvulso).equals(Buffer.from(pdfApp))).toBe(true);
  });

  it("sem o alinhamento os boletins saíam diferentes (nomes e ordem)", () => {
    const linhas = DO_ARQUIVO.map((disciplina) => ({ disciplina, trimestres: [linhaVazia()[0], linhaVazia()[0], linhaVazia()[0]] }));
    const b = { aluno: "X", turma: "", linhas, aulasDadas: ["", "", ""], observacoes: "", localData: "", professor: "", coordenacao: "", responsavelPedagogico: "" };
    expect(b.linhas.map((l) => l.disciplina)).not.toEqual(DO_APP);
    expect(alinharBoletimAvulso(b, DO_APP).linhas.map((l) => l.disciplina)).toEqual(DO_APP);
  });
});
