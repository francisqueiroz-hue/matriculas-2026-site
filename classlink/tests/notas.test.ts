import { describe, expect, it } from "vitest";
import { NOTA_MAXIMA, calcMediaTrimestre, calcMediaFinal, calcSituacao } from "@/lib/notas";
import { setNotaSchema } from "@/lib/validators";

describe("calcMediaTrimestre", () => {
  it("soma trabalho, teste e prova e divide por 2", () => {
    expect(calcMediaTrimestre(2, 5, 6.6)).toBe(6.8); // (2 + 5 + 6,6) / 2
    expect(calcMediaTrimestre(3, 7, 10)).toBe(10); // máximo: 3 + 7 + 10 = 20
    expect(calcMediaTrimestre(2.5, 6, 8.5)).toBe(8.5);
    expect(calcMediaTrimestre(1.5, 3.5, 5)).toBe(5); // 10 / 2: abaixo da média
    expect(calcMediaTrimestre(2.3, 4.6, 5.1)).toBe(6); // 12 / 2
    expect(calcMediaTrimestre(0, 0, 0)).toBe(0);
  });

  it("valores máximos: trabalho 3, teste 7, prova 10", () => {
    expect(NOTA_MAXIMA).toEqual({ trabalho: 3, teste: 7, prova: 10 });
    expect(setNotaSchema.safeParse({ trimestre: "PRIMEIRO", trabalho: 3, teste: 7, prova: 10 }).success).toBe(true);
    expect(setNotaSchema.safeParse({ trimestre: "PRIMEIRO", trabalho: 3.5 }).success).toBe(false);
    expect(setNotaSchema.safeParse({ trimestre: "PRIMEIRO", teste: 7.1 }).success).toBe(false);
    expect(setNotaSchema.safeParse({ trimestre: "PRIMEIRO", prova: 10.5 }).success).toBe(false);
    expect(setNotaSchema.safeParse({ trimestre: "PRIMEIRO", prova: -1 }).success).toBe(false);
  });

  it("retorna null enquanto alguma nota não foi lançada", () => {
    expect(calcMediaTrimestre(null, 7, 6)).toBeNull();
    expect(calcMediaTrimestre(9, null, 6)).toBeNull();
    expect(calcMediaTrimestre(9, 7, null)).toBeNull();
  });
});

describe("calcMediaFinal", () => {
  it("é a média simples das 3 médias trimestrais", () => {
    expect(calcMediaFinal([6.8, 10, 10])).toBe(8.93);
  });

  it("retorna null até os 3 trimestres estarem completos", () => {
    expect(calcMediaFinal([6.8, null, 10])).toBeNull();
  });
});

describe("calcSituacao", () => {
  it("aprova com média final >= 6", () => {
    expect(calcSituacao(6)).toBe("APROVADO");
    expect(calcSituacao(8.93)).toBe("APROVADO");
  });

  it("média final < 6 fica em prova final (nunca \"reprovado\")", () => {
    expect(calcSituacao(5.99)).toBe("PROVA_FINAL");
    expect(calcSituacao(0)).toBe("PROVA_FINAL");
  });

  it("depois do resultado, a escola lança aprovado", () => {
    expect(calcSituacao(5.08, true)).toBe("APROVADO");
    expect(calcSituacao(null, true)).toBe("EM_ANDAMENTO");
  });

  it("fica em andamento enquanto a média final não existe", () => {
    expect(calcSituacao(null)).toBe("EM_ANDAMENTO");
  });
});
