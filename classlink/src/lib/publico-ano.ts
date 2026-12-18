import { prisma } from "@/lib/prisma";
import { anoLetivoCorrente } from "@/lib/ano-letivo";
import { turmasVigentes } from "@/lib/turma-no-ano";

/**
 * Público de um conteúdo por ano letivo (comunicado, enquete, mural, agenda, cardápio).
 *
 * A turma que manda é a VIGENTE (a do ano corrente): quem já foi passado para a turma de
 * 2027 continua público da turma de 2026 até 31/12/2026 e vira público de 2027 em 01/01.
 * Quem não renovou (segue na turma de 2026 em 2027) não é público de 2027. Conteúdo do ano
 * seguinte preparado em dezembro alcança quem já está matriculado nele (turma do ano
 * seguinte no cadastro ou registro em AlunoTurmaAno).
 */
export type ItemPublico = {
  schoolId: string;
  audience: string; // SCHOOL | CLASS | STUDENT
  classId?: string | null;
  alunoId?: string | null;
  anoLetivo: number;
};

export async function publicoDoItem(item: ItemPublico) {
  const links = await prisma.guardianStudent.findMany({
    where: {
      guardian: { schoolId: item.schoolId, active: true, deletedAt: null },
      student: { deletedAt: null, ...(item.audience === "STUDENT" ? { id: item.alunoId ?? undefined } : {}) },
    },
    select: {
      guardianId: true,
      studentId: true,
      guardian: { select: { id: true, name: true, email: true } },
      student: {
        select: {
          id: true,
          name: true,
          classId: true,
          class: { select: { id: true, name: true, year: true } },
          turmasPorAno: { select: { classId: true, anoLetivo: true } },
        },
      },
    },
  });
  if (item.audience === "STUDENT") return links.map(semTurmas);

  const vigentes = await turmasVigentes(links.map((l) => ({ id: l.studentId, classId: l.student.classId, class: l.student.class })));
  const anoAtual = anoLetivoCorrente();
  return links
    .filter((l) => {
      const vigente = vigentes.get(l.studentId);
      if (!vigente) return false;
      if (item.audience === "CLASS") {
        if (vigente.id === item.classId) return true;
        // Turma do ano seguinte preparada em dezembro: público é quem já está nela no cadastro.
        return item.anoLetivo > anoAtual && l.student.classId === item.classId;
      }
      // SCHOOL: público do ano do conteúdo. Ano seguinte em dezembro: quem já tem turma nele.
      if (vigente.year === item.anoLetivo) return true;
      if (item.anoLetivo > anoAtual) {
        return l.student.class.year === item.anoLetivo || l.student.turmasPorAno.some((t) => t.anoLetivo === item.anoLetivo);
      }
      return false;
    })
    .map(semTurmas);
}

function semTurmas<T extends { student: { turmasPorAno: unknown; classId: unknown; class: unknown } }>(l: T) {
  const { turmasPorAno: _t, classId: _c, class: _cl, ...student } = l.student;
  void _t; void _c; void _cl;
  return { ...l, student };
}

/** Ids (sem repetir) dos responsáveis do público — para push. */
export async function responsaveisDoItem(item: ItemPublico): Promise<string[]> {
  return [...new Set((await publicoDoItem(item)).map((p) => p.guardianId))];
}
