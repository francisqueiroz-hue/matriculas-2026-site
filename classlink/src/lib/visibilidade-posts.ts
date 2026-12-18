import { alunosDaFamilia, turmasQueAcompanha } from "@/lib/escopo-acesso";
import { anosVisiveisFamilia } from "@/lib/ano-letivo";

/**
 * Turmas cujos avisos (inclusive o cardápio da turma) a pessoa pode ver no Mural.
 * Família: turmas dos filhos. Professor: turmas em que dá aula. Direção (ADMIN): todas (null).
 */
export async function turmasVisiveisNoMural(session: { sub: string; role: string }): Promise<string[] | null> {
  return turmasQueAcompanha(session);
}

/** Filtro do Prisma: avisos da escola toda + avisos das turmas visíveis. Sem restrição para a direção. */
export function filtroDeVisibilidade(turmas: string[] | null) {
  return turmas === null ? {} : { OR: [{ audience: "SCHOOL" as const }, { audience: "CLASS" as const, classId: { in: turmas } }] };
}

/**
 * Filtro do Mural para a pessoa logada, com o fechamento do ano anterior para a família
 * (Francis, 07/12/2026): aviso da escola toda só aparece se criado no ano da turma mais
 * antiga dos filhos ou depois; aviso de turma, só das turmas atuais. Sem filho ativo, a
 * família não vê aviso nenhum. Equipe segue como antes (`filtroDeVisibilidade`).
 */
export async function filtroDeVisibilidadeMural(session: { sub: string; role: string }) {
  if (session.role !== "GUARDIAN") return filtroDeVisibilidade(await turmasQueAcompanha(session));
  const vinculos = (await alunosDaFamilia(session.sub)).filter((v) => v.vigenteNoAno);
  if (vinculos.length === 0) return { id: { in: [] as string[] } };
  return {
    OR: [
      {
        audience: "SCHOOL" as const,
        anoLetivo: { in: anosVisiveisFamilia().filter((ano) => ano >= Math.min(...vinculos.map((v) => v.anoAcesso))) },
      },
      {
        audience: "CLASS" as const,
        classId: { in: [...new Set(vinculos.map((v) => v.classId))] },
        anoLetivo: { gte: Math.min(...vinculos.map((v) => v.anoAcesso)) },
      },
    ],
  };
}
