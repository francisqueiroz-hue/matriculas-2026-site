import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { turmasVigentes } from "@/lib/turma-no-ano";
import { anoLetivoCorrente } from "@/lib/ano-letivo";

/**
 * Alunos vinculados ao responsável logado — usado nos seletores de boletim/frequência.
 * A turma mostrada é a do ano atual (aluno já movido para a turma do ano seguinte
 * continua aparecendo na turma deste ano até 31/12).
 */
export async function GET() {
  try {
    const session = await requireRole("GUARDIAN");
    const links = await prisma.guardianStudent.findMany({
      where: { guardianId: session.sub, student: { deletedAt: null } },
      select: { student: { select: { id: true, name: true, classId: true, class: { select: { id: true, name: true, year: true } } } } },
      orderBy: { student: { name: "asc" } },
    });
    const alunos = links.map((l) => l.student);
    const vigentes = await turmasVigentes(alunos);
    return NextResponse.json({
      students: alunos
        .filter((a) => (vigentes.get(a.id)?.year ?? 0) >= anoLetivoCorrente())
        .map((a) => {
          const t = vigentes.get(a.id);
          return { id: a.id, name: a.name, class: t ? { id: t.id, name: t.name } : null };
        }),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
