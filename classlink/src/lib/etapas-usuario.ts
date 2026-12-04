import { prisma } from "@/lib/prisma";
import { turmaDaEducacaoInfantil, turmaDoFundamentalI } from "@/lib/relatorio-infantil";

/**
 * Etapas que a pessoa acompanha, para o menu: família pelas turmas dos filhos, professores e
 * auxiliares pelas turmas em que lecionam, direção/secretaria/coordenação pelas turmas da escola.
 * Só conforto do menu: cada rota confere a etapa do aluno no servidor.
 */
export async function etapasDoUsuario(user: {
  id: string;
  role: string;
  isCoordenacao: boolean;
  schoolId: string;
}): Promise<{ fundamental: boolean; infantil: boolean }> {
  let nomes: string[];
  if (user.role === "GUARDIAN") {
    const links = await prisma.guardianStudent.findMany({
      where: { guardianId: user.id, student: { schoolId: user.schoolId, deletedAt: null } },
      select: { student: { select: { class: { select: { name: true } } } } },
    });
    nomes = links.map((l) => l.student.class?.name ?? "");
  } else {
    const soAsDele = user.role === "STAFF" && !user.isCoordenacao;
    const turmas = await prisma.class.findMany({
      where: { schoolId: user.schoolId, ...(soAsDele ? { teachers: { some: { teacherId: user.id } } } : {}) },
      select: { name: true },
    });
    nomes = turmas.map((t) => t.name);
  }
  return { fundamental: nomes.some(turmaDoFundamentalI), infantil: nomes.some(turmaDaEducacaoInfantil) };
}
