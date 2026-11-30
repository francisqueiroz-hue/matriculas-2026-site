import type { Trimestre } from "@prisma/client";

export const TRIMESTRES: Trimestre[] = ["PRIMEIRO", "SEGUNDO", "TERCEIRO"];

export const TRIMESTRE_LABEL: Record<Trimestre, string> = {
  PRIMEIRO: "1º Trimestre",
  SEGUNDO: "2º Trimestre",
  TERCEIRO: "3º Trimestre",
};

/**
 * Regra da escola (confirmada pelo Francis em 30/11/2026): a nota do trimestre é a soma de
 * trabalho, teste e prova dividida por 2. Cada parte tem o seu valor máximo (trabalho 3, teste 7,
 * prova 10), somando 20, para que a nota do trimestre vá de 0 a 10.
 */
export const NOTA_MAXIMA = { trabalho: 3, teste: 7, prova: 10 } as const;
export type ParteDaNota = keyof typeof NOTA_MAXIMA;
export const PARTES_DA_NOTA: ParteDaNota[] = ["trabalho", "teste", "prova"];
const DIVISOR = 2;

/** Texto curto da regra, para a tela e o rodapé do PDF. */
export const REGRA_NOTA_TEXTO = `Nota do trimestre = (trabalho + teste + prova) ÷ ${DIVISOR}; trabalho vale até ${NOTA_MAXIMA.trabalho}, teste até ${NOTA_MAXIMA.teste} e prova até ${NOTA_MAXIMA.prova}.`;

export const MEDIA_APROVACAO = 6;

/** Nota do trimestre = (trabalho + teste + prova) ÷ 2. Retorna null enquanto alguma das 3 notas não foi lançada. */
export function calcMediaTrimestre(trabalho: number | null, teste: number | null, prova: number | null): number | null {
  if (trabalho === null || teste === null || prova === null) return null;
  return Math.round(((trabalho + teste + prova) / DIVISOR) * 100) / 100;
}

/** Média final = média simples das 3 médias trimestrais. Retorna null até os 3 trimestres estarem completos. */
export function calcMediaFinal(medias: (number | null)[]): number | null {
  if (medias.some((m) => m === null)) return null;
  const soma = (medias as number[]).reduce((acc, m) => acc + m, 0);
  return Math.round((soma / medias.length) * 100) / 100;
}

export type SituacaoFinal = "APROVADO" | "PROVA_FINAL" | "EM_ANDAMENTO";

/**
 * Regra da escola (Francis, 30/11/2026): média final ≥ 6 → "Aprovado"; abaixo de 6 → "Prova final".
 * Depois do resultado, a direção ou a coordenação só lança "Aprovado" (aprovadoAposProvaFinal).
 * Não existe "Reprovado" no boletim.
 */
export function calcSituacao(mediaFinal: number | null, aprovadoAposProvaFinal = false): SituacaoFinal {
  if (mediaFinal === null) return "EM_ANDAMENTO";
  if (mediaFinal >= MEDIA_APROVACAO) return "APROVADO";
  return aprovadoAposProvaFinal ? "APROVADO" : "PROVA_FINAL";
}
