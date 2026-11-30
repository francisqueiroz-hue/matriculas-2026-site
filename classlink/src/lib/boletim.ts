import { prisma } from "@/lib/prisma";
import { MEDIA_APROVACAO, TRIMESTRES, calcMediaFinal, calcMediaTrimestre, calcSituacao, type SituacaoFinal } from "@/lib/notas";
import type { Trimestre } from "@prisma/client";

export interface ValoresTrimestre {
  trabalho: number | null;
  teste: number | null;
  prova: number | null;
  media: number | null;
}

export interface LinhaBoletim {
  disciplinaId: string;
  nome: string;
  trimestres: Record<Trimestre, ValoresTrimestre>;
  mediaFinal: number | null;
  situacao: SituacaoFinal;
  /** Média final abaixo de 6, mas a escola lançou "Aprovado" depois da prova final. */
  aprovadoProvaFinal: boolean;
}

type NotaBruta = { disciplinaId: string; trimestre: Trimestre; trabalho: unknown; teste: unknown; prova: unknown };

const numero = (v: unknown): number | null => (v === undefined || v === null ? null : Number(v));

/**
 * Linhas do boletim (uma por disciplina), a partir das disciplinas da escola, das notas do aluno e
 * das disciplinas em que a escola lançou "Aprovado" depois da prova final.
 */
export function linhasDoBoletim(disciplinas: { id: string; nome: string }[], notas: NotaBruta[], aprovadosProvaFinal: Iterable<string> = []): LinhaBoletim[] {
  const aprovados = new Set(aprovadosProvaFinal);
  return disciplinas.map((d) => {
    const trimestres = Object.fromEntries(
      TRIMESTRES.map((t) => {
        const nota = notas.find((n) => n.disciplinaId === d.id && n.trimestre === t);
        const trabalho = numero(nota?.trabalho);
        const teste = numero(nota?.teste);
        const prova = numero(nota?.prova);
        return [t, { trabalho, teste, prova, media: calcMediaTrimestre(trabalho, teste, prova) }];
      }),
    ) as Record<Trimestre, ValoresTrimestre>;
    const mediaFinal = calcMediaFinal(TRIMESTRES.map((t) => trimestres[t].media));
    const aprovadoProvaFinal = aprovados.has(d.id) && mediaFinal !== null && mediaFinal < MEDIA_APROVACAO;
    return { disciplinaId: d.id, nome: d.nome, trimestres, mediaFinal, situacao: calcSituacao(mediaFinal, aprovadoProvaFinal), aprovadoProvaFinal };
  });
}

/** Disciplinas da escola (em ordem alfabética), usadas em todos os boletins. */
export function disciplinasDaEscola(schoolId: string) {
  return prisma.disciplina.findMany({ where: { schoolId }, orderBy: { nome: "asc" }, select: { id: true, nome: true } });
}

/** Boletim de um aluno (a permissão de quem vê é conferida na rota). */
export async function montarBoletim(schoolId: string, studentId: string): Promise<LinhaBoletim[]> {
  const [disciplinas, notas, provaFinal] = await Promise.all([
    disciplinasDaEscola(schoolId),
    prisma.nota.findMany({ where: { studentId } }),
    prisma.resultadoProvaFinal.findMany({ where: { studentId }, select: { disciplinaId: true } }),
  ]);
  return linhasDoBoletim(disciplinas, notas, provaFinal.map((r) => r.disciplinaId));
}
