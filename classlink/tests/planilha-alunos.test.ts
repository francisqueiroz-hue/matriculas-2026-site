import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  datasDeCorteDoAno,
  faixaDeCorte,
  montarPlanilha,
  nomeArquivoPlanilha,
  type TurmaDaPlanilha,
} from "@/lib/planilha-alunos";
import { gerarPlanilhaAlunosPdf } from "@/lib/planilha-alunos-pdf";

const aluno = (name: string, birthDate: string | null = null, turno: string | null = null) => ({ name, birthDate, turno });

describe("datas de corte da planilha de alunos", () => {
  it("2026 bate com o modelo da escola", () => {
    expect(faixaDeCorte("Maternalzinho", 2026)).toEqual({ rotulo: "Maternalzinho–G1", faixa: "01/04/2024 a 31/03/2025" });
    expect(faixaDeCorte("Maternal I", 2026)).toEqual({ rotulo: "Maternal I–G2", faixa: "01/04/2023 a 31/03/2024" });
    expect(faixaDeCorte("Maternal II", 2026)).toEqual({ rotulo: "Maternal II–G3", faixa: "01/04/2022 a 31/03/2023" });
    expect(faixaDeCorte("Pré I", 2026)).toEqual({ rotulo: "Pré I–G4", faixa: "01/04/2021 a 31/03/2022" });
    expect(faixaDeCorte("Pré II", 2026)).toEqual({ rotulo: "Pré II–G5", faixa: "01/04/2020 a 31/03/2021" });
    expect(faixaDeCorte("1º Ano A", 2026)).toEqual({ rotulo: "1º Ano Fundamental", faixa: "01/04/2019 a 31/03/2020" });
    expect(faixaDeCorte("2º Ano A", 2026)).toEqual({ rotulo: "2º Ano Fundamental", faixa: "01/04/2018 a 31/03/2019" });
    expect(faixaDeCorte("3º Ano A", 2026)?.faixa).toBe("01/04/2017 a 31/03/2018");
    expect(faixaDeCorte("4º Ano A", 2026)?.faixa).toBe("01/04/2016 a 31/03/2017");
    // O modelo traz "31/03/2065" no 5º ano (erro de digitação); o cálculo corrige.
    expect(faixaDeCorte("5º Ano A", 2026)?.faixa).toBe("01/04/2015 a 31/03/2016");
  });

  it("2027 avança um ano; Berçário fica fora da tabela, como no modelo", () => {
    expect(faixaDeCorte("Maternalzinho", 2027)?.faixa).toBe("01/04/2025 a 31/03/2026");
    expect(faixaDeCorte("1º Ano A", 2027)?.faixa).toBe("01/04/2020 a 31/03/2021");
    expect(faixaDeCorte("2º Ano A", 2027)?.faixa).toBe("01/04/2019 a 31/03/2020");
    expect(faixaDeCorte("Berçário", 2027)).toBeNull();
    expect(faixaDeCorte("Turma de robótica", 2027)).toBeNull();
  });

  it("tabela completa até o 5º ano, mesmo sem turma montada (2026 e 2027)", () => {
    expect(datasDeCorteDoAno(2026)).toEqual([
      { rotulo: "Maternalzinho–G1", faixa: "01/04/2024 a 31/03/2025" },
      { rotulo: "Maternal I–G2", faixa: "01/04/2023 a 31/03/2024" },
      { rotulo: "Maternal II–G3", faixa: "01/04/2022 a 31/03/2023" },
      { rotulo: "Pré I–G4", faixa: "01/04/2021 a 31/03/2022" },
      { rotulo: "Pré II–G5", faixa: "01/04/2020 a 31/03/2021" },
      { rotulo: "1º Ano Fundamental", faixa: "01/04/2019 a 31/03/2020" },
      { rotulo: "2º Ano Fundamental", faixa: "01/04/2018 a 31/03/2019" },
      { rotulo: "3º Ano Fundamental", faixa: "01/04/2017 a 31/03/2018" },
      { rotulo: "4º Ano Fundamental", faixa: "01/04/2016 a 31/03/2017" },
      { rotulo: "5º Ano Fundamental", faixa: "01/04/2015 a 31/03/2016" },
    ]);
    expect(datasDeCorteDoAno(2027)).toEqual([
      { rotulo: "Maternalzinho–G1", faixa: "01/04/2025 a 31/03/2026" },
      { rotulo: "Maternal I–G2", faixa: "01/04/2024 a 31/03/2025" },
      { rotulo: "Maternal II–G3", faixa: "01/04/2023 a 31/03/2024" },
      { rotulo: "Pré I–G4", faixa: "01/04/2022 a 31/03/2023" },
      { rotulo: "Pré II–G5", faixa: "01/04/2021 a 31/03/2022" },
      { rotulo: "1º Ano Fundamental", faixa: "01/04/2020 a 31/03/2021" },
      { rotulo: "2º Ano Fundamental", faixa: "01/04/2019 a 31/03/2020" },
      { rotulo: "3º Ano Fundamental", faixa: "01/04/2018 a 31/03/2019" },
      { rotulo: "4º Ano Fundamental", faixa: "01/04/2017 a 31/03/2018" },
      { rotulo: "5º Ano Fundamental", faixa: "01/04/2016 a 31/03/2017" },
    ]);
  });
});

describe("montagem da planilha do ano", () => {
  const turmas2027: TurmaDaPlanilha[] = [
    { id: "t2ano", name: "2º Ano A", year: 2027, alunos: [aluno("Zeca Fictício", "2019-05-10T00:00:00Z")] },
    { id: "tBercario", name: "Berçário", year: 2027, alunos: [] },
    { id: "tMat", name: "Maternalzinho", year: 2027, alunos: [aluno("Bia Fictícia"), aluno("Ana Fictícia", "2025-06-01T00:00:00Z", "SEMI_INTEGRAL")] },
    { id: "t1ano", name: "1º Ano A", year: 2027, alunos: [aluno("Caio Fictício", "2020-11-20T00:00:00Z")] },
    { id: "t2026", name: "5º Ano A", year: 2026, alunos: [aluno("Aluno de Outro Ano")] },
  ];

  it("página por turma do ano em ordem pedagógica; outro ano não entra", () => {
    const planilha = montarPlanilha(2027, turmas2027);
    expect(planilha.titulo).toBe("Planilha de Alunos 2027");
    expect(planilha.paginas.map((p) => p.turma)).toEqual(["Berçário", "Maternalzinho", "1º Ano A", "2º Ano A"]);
    // Corte completo até o 5º ano, mesmo sem turma de 3º–5º montada em 2027
    // (e sem Berçário, como no modelo). Páginas só das turmas montadas.
    expect(planilha.datasDeCorte).toEqual(datasDeCorteDoAno(2027));
    expect(planilha.datasDeCorte.map((l) => l.rotulo)).toEqual([
      "Maternalzinho–G1",
      "Maternal I–G2",
      "Maternal II–G3",
      "Pré I–G4",
      "Pré II–G5",
      "1º Ano Fundamental",
      "2º Ano Fundamental",
      "3º Ano Fundamental",
      "4º Ano Fundamental",
      "5º Ano Fundamental",
    ]);
  });

  it("alunos numerados em ordem alfabética; nascimento em branco sem cadastro", () => {
    const planilha = montarPlanilha(2027, turmas2027);
    const maternalzinho = planilha.paginas.find((p) => p.turma === "Maternalzinho");
    expect(maternalzinho?.alunos).toEqual([
      { numero: 1, nome: "Ana Fictícia", horario: "Semi-integral", nascimento: "01/06/2025" },
      { numero: 2, nome: "Bia Fictícia", horario: "", nascimento: "" },
    ]);
  });

  it("turma vazia tem página sem alunos; turmaId imprime só aquela turma", () => {
    const planilha = montarPlanilha(2027, turmas2027);
    expect(planilha.paginas[0]).toMatchObject({ turma: "Berçário", alunos: [] });

    const soUma = montarPlanilha(2027, turmas2027, "t1ano");
    expect(soUma.paginas.map((p) => p.turma)).toEqual(["1º Ano A"]);
    // PDF de uma turma só não leva a página de datas de corte (Francis, 08/12/2026).
    expect(soUma.datasDeCorte).toEqual([]);
  });

  it("nome do arquivo leva o ano", () => {
    expect(nomeArquivoPlanilha(2027)).toBe("planilha-de-alunos-2027.pdf");
  });
});

describe("PDF da planilha", () => {
  it("gera corte + uma página por turma; turma grande continua em outra página", async () => {
    const muitos = Array.from({ length: 40 }, (_, i) => aluno(`Aluno Fictício ${String(i + 1).padStart(2, "0")}`));
    const planilha = montarPlanilha(2027, [
      { id: "tMat", name: "Maternalzinho", year: 2027, alunos: [aluno("Ana Fictícia", "2025-06-01T00:00:00Z")] },
      { id: "tPre", name: "Pré I", year: 2027, alunos: muitos },
      { id: "tBercario", name: "Berçário", year: 2027, alunos: [] },
    ]);

    const pdf = await gerarPlanilhaAlunosPdf(planilha);
    const documento = await PDFDocument.load(pdf);
    // 1 (corte) + 1 (Berçário vazio) + 1 (Maternalzinho) + 2 (Pré I com 40 alunos).
    expect(documento.getPageCount()).toBe(5);
    expect(documento.getTitle()).toBe("Planilha de Alunos 2027");
  });

  it("uma turma só: PDF sem a página de datas de corte", async () => {
    const planilha = montarPlanilha(
      2027,
      [{ id: "tMat", name: "Maternalzinho", year: 2027, alunos: [aluno("Ana Fictícia", null, "INTEGRAL")] }],
      "tMat",
    );
    const documento = await PDFDocument.load(await gerarPlanilhaAlunosPdf(planilha));
    expect(documento.getPageCount()).toBe(1);
  });
});
