import { describe, expect, it } from "vitest";
import { rotuloTurno, TURNOS_ALUNO } from "@/lib/turno-aluno";
import { createStudentSchema, turnoAlunoSchema, updateStudentSchema } from "@/lib/validators";
import { alteracoesAluno } from "@/lib/historico-cadastro";

describe("turno do aluno", () => {
  it("rótulos como no modelo da planilha; sem turno fica em branco", () => {
    expect(TURNOS_ALUNO.map(rotuloTurno)).toEqual(["Integral", "Semi-integral", "Parcial", "Escolar"]);
    expect(rotuloTurno(null)).toBe("");
    expect(rotuloTurno(undefined)).toBe("");
    expect(rotuloTurno("MANHA")).toBe("");
  });

  it("validação aceita só os quatro turnos; recusa vazio, nulo e outro valor", () => {
    for (const turno of TURNOS_ALUNO) expect(turnoAlunoSchema.parse(turno)).toBe(turno);
    // Período de contratação obrigatório, sem "não informado" (Francis, 08/12/2026).
    expect(() => turnoAlunoSchema.parse("")).toThrow();
    expect(() => turnoAlunoSchema.parse(null)).toThrow();
    expect(() => turnoAlunoSchema.parse(undefined)).toThrow();
    expect(() => turnoAlunoSchema.parse("MANHA")).toThrow();
    expect(() => turnoAlunoSchema.parse("integral")).toThrow();
  });

  it("cadastro exige período; edição não apaga o período", () => {
    expect(createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1", turno: "INTEGRAL" }).turno).toBe("INTEGRAL");
    expect(() => createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1" })).toThrow();
    expect(() => createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1", turno: null })).toThrow();
    expect(() => createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1", turno: "" })).toThrow();
    expect(updateStudentSchema.parse({ turno: "ESCOLAR" }).turno).toBe("ESCOLAR");
    expect(() => updateStudentSchema.parse({ turno: null })).toThrow();
    expect(() => updateStudentSchema.parse({ turno: "" })).toThrow();
    expect(() => updateStudentSchema.parse({ turno: "TARDE" })).toThrow();
    // Parcial de verdade: a troca de turma manda só classId (a rota confere o resultado
    // quando é edição do cadastro — ver tests/editar-aluno.test.ts).
    expect(updateStudentSchema.parse({ classId: "t2" }).turno).toBeUndefined();
  });

  it("mudança de turno entra no histórico do cadastro", () => {
    const base = { nome: "Ana Fictícia", turma: { id: "t1", name: "Maternalzinho", year: 2027 }, nascimento: null };
    expect(alteracoesAluno({ ...base, turno: null }, { ...base, turno: "Integral" })).toEqual([
      { campo: "turno", valorAnterior: null, valorNovo: "Integral" },
    ]);
    expect(alteracoesAluno({ ...base, turno: "Integral" }, { ...base, turno: "Integral" })).toEqual([]);
    // Chamada antiga, sem o campo: não registra mudança.
    expect(alteracoesAluno(base, base)).toEqual([]);
  });
});
