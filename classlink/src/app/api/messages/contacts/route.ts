import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/session";
import { handleApiError } from "@/lib/http";
import { ONDE_GESTAO, cargoParaExibir, perfilDoUsuario } from "@/lib/permissoes-mensagens";
import { SELECT_PESSOA, nomeInstitucional } from "@/lib/nome-institucional";
import { exigirArea } from "@/lib/visibilidade-server";
import { vinculosVigentesFamilia } from "@/lib/escopo-acesso";

/**
 * Pessoas com quem o usuário atual pode iniciar uma conversa família ↔ escola (regras em
 * lib/permissoes-mensagens): a família vê só a direção e a coordenação; a gestão vê todas
 * as famílias com aluno ativo; professores e auxiliares não conversam com famílias.
 */
export async function GET() {
  try {
    const session = await requireSession();
    await exigirArea(session, "MENSAGENS");
    const perfil = await perfilDoUsuario(session.sub);

    if (perfil === "familia") {
      if ((await vinculosVigentesFamilia(session.sub)).length === 0) return NextResponse.json({ perfil, contacts: [] });
      const gestao = await prisma.user.findMany({
        where: { schoolId: session.schoolId, active: true, deletedAt: null, ...ONDE_GESTAO },
        select: SELECT_PESSOA,
        orderBy: { name: "asc" },
      });
      // A família vê a equipe pelo cargo/nome institucional ("Secretaria", "Direção"...).
      return NextResponse.json({
        perfil,
        contacts: gestao.map((u) => ({ id: u.id, name: nomeInstitucional(u), role: u.role, cargo: cargoParaExibir(u) })),
      });
    }

    if (perfil === "professor") return NextResponse.json({ perfil, contacts: [] });

    const guardianLinks = await prisma.guardianStudent.findMany({
      where: { guardian: { schoolId: session.schoolId, active: true, deletedAt: null }, student: { deletedAt: null } },
      select: { guardian: { select: { id: true, name: true, role: true } } },
      distinct: ["guardianId"],
    });

    return NextResponse.json({
      perfil,
      contacts: guardianLinks
        .map((l) => ({ ...l.guardian, cargo: "Responsável" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    });
  } catch (error) {
    return handleApiError(error);
  }
}
