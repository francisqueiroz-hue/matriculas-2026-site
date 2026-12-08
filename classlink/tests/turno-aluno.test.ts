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

  it("validação aceita os quatro turnos, vazio e nulo; recusa outro valor", () => {
    for (const turno of TURNOS_ALUNO) expect(turnoAlunoSchema.parse(turno)).toBe(turno);
    expect(turnoAlunoSchema.parse("")).toBeNull();
    expect(turnoAlunoSchema.parse(null)).toBeNull();
    expect(turnoAlunoSchema.parse(undefined)).toBeUndefined();
    expect(() => turnoAlunoSchema.parse("MANHA")).toThrow();
    expect(() => turnoAlunoSchema.parse("integral")).toThrow();
  });

  it("cadastro e edição aceitam turno opcional", () => {
    expect(createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1", turno: "INTEGRAL" }).turno).toBe("INTEGRAL");
    expect(createStudentSchema.parse({ name: "Ana Fictícia", classId: "t1" }).turno).toBeUndefined();
    expect(updateStudentSchema.parse({ turno: "ESCOLAR" }).turno).toBe("ESCOLAR");
    expect(updateStudentSchema.parse({ turno: null }).turno).toBeNull();
    expect(() => updateStudentSchema.parse({ turno: "TARDE" })).toThrow();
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
