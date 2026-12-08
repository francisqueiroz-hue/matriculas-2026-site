import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/http";
import { requireSession } from "@/lib/session";
import { exigirCoordenacao } from "@/lib/rotina-acesso";
import { exigirArea } from "@/lib/visibilidade-server";
import { turmasVigentes } from "@/lib/turma-no-ano";

const SEM_CACHE = { "Cache-Control": "private, no-store" };

/**
 * Entrada da tela "Rotina":
 * - família: os filhos vinculados (para escolher de qual ver a rotina);
 * - direção, secretaria e coordenação: os alunos ativos com a turma (para escolher quem preencher).
 * Professores: 403. Nada financeiro sai daqui.
 */
export async function GET() {
  try {
    const session = await requireSession();
    if (session.role === "GUARDIAN") {
      await exigirArea(session, "ROTINA");
      const links = await prisma.guardianStudent.findMany({
        where: { guardianId: session.sub, student: { schoolId: session.schoolId, deletedAt: null } },
        select: { student: { select: { id: true, name: true, classId: true, class: { select: { name: true, year: true } } } } },
        orderBy: { student: { name: "asc" } },
      });
      // Turma vigente (a do ano corrente): quem já foi passado para 2027 segue na de 2026 até 31/12.
      const vigentes = await turmasVigentes(links.map((l) => l.student));
      return NextResponse.json(
        {
          papel: "FAMILIA",
          alunos: links.map((l) => {
            const t = vigentes.get(l.student.id);
            return { id: l.student.id, name: l.student.name, turma: t?.name ?? null, ano: t?.year ?? null };
          }),
        },
        { headers: SEM_CACHE },
      );
    }
    if (session.role !== "ADMIN") await exigirCoordenacao(session);
    const alunos = await prisma.student.findMany({
      where: { schoolId: session.schoolId, deletedAt: null },
      select: {
        id: true,
        name: true,
        class: { select: { name: true, year: true } },
        turmasPorAno: { select: { anoLetivo: true, class: { select: { name: true, year: true } } } },
      },
      orderBy: { name: "asc" },
    });
    // Uma linha por aluno e ano: quem já foi passado para a turma de 2027 aparece também na turma
    // de 2026 (o seletor de ano da tela filtra), para a escola seguir preenchendo até fechar o ano.
    const linhas = alunos.flatMap((a) => {
      const atual = { id: a.id, name: a.name, turma: a.class?.name ?? null, ano: a.class?.year ?? null };
      const anteriores = (a.turmasPorAno ?? [])
        .filter((t) => t.class.year !== a.class?.year)
        .map((t) => ({ id: a.id, name: a.name, turma: t.class.name, ano: t.class.year }));
      return [atual, ...anteriores];
    });
    return NextResponse.json({ papel: "ESCOLA", alunos: linhas }, { headers: SEM_CACHE });
  } catch (error) {
    return handleApiError(error);
  }
}
