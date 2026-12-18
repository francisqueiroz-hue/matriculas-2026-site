import { prisma } from "@/lib/prisma";
import { AuthError, requireSession } from "@/lib/session";
import { exigirArea, papelDaSessao } from "@/lib/visibilidade-server";
import { turmaVigente } from "@/lib/turma-no-ano";
import { anoLetivoCorrente } from "@/lib/ano-letivo";

export type PapelRotina = "ESCOLA" | "FAMILIA";

const RESTRITO = "Rotina restrita à direção, à secretaria, à coordenação e à família do aluno";

/**
 * Quem pode ler a rotina diária de um aluno:
 * - família: só os filhos vinculados (outro aluno responde 404, sem revelar que existe) e só se
 *   a direção não desligou a área "Rotina diária" para as famílias em Configurações;
 * - direção e secretaria (ADMIN): qualquer aluno da escola;
 * - coordenação (STAFF com isCoordenacao, conferido no banco a cada pedido): qualquer aluno da
 *   escola, se a direção não desligou a área "Rotina diária" para a coordenação em Configurações;
 * - professores e demais: 403.
 * Escrever (preencher, corrigir, apagar) é só da escola: `exigirEscola`.
 * O ano da turma vem junto (`aluno.class.year`): a rota fecha para a família a rotina de ano
 * anterior ao da turma VIGENTE do aluno (Francis, 07 e 08/12/2026).
 */
export async function acessoRotina(studentId: string) {
  const session = await requireSession();
  let papel: PapelRotina;
  if (session.role === "GUARDIAN") {
    await exigirArea(session, "ROTINA");
    const vinculo = await prisma.guardianStudent.findFirst({
      where: { guardianId: session.sub, studentId, student: { schoolId: session.schoolId, deletedAt: null } },
      select: { id: true },
    });
    if (!vinculo) throw new AuthError("Aluno não encontrado", 404);
    papel = "FAMILIA";
  } else if (session.role === "ADMIN") {
    papel = "ESCOLA";
  } else {
    await exigirCoordenacao(session);
    papel = "ESCOLA";
  }
  const cadastro = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
    select: { id: true, name: true, classId: true, class: { select: { name: true, year: true } } },
  });
  if (!cadastro) throw new AuthError("Aluno não encontrado", 404);
  // Família: turma VIGENTE (a do ano corrente): quem já foi passado para 2027 segue com a rotina
  // de 2026 até 31/12 e, a partir de 2027, só a de 2027 (Francis, 08/12/2026).
  const aluno = papel === "FAMILIA" ? { ...cadastro, class: await turmaVigente(cadastro) } : cadastro;
  // Ano encerrado arquiva para a família: sem turma vigente no ano corrente, sem rotina.
  if (papel === "FAMILIA" && aluno.class.year < anoLetivoCorrente()) throw new AuthError("Aluno não encontrado", 404);
  return { session, papel, aluno };
}

export function exigirEscola(papel: PapelRotina) {
  if (papel !== "ESCOLA") throw new AuthError("Só a direção, a secretaria e a coordenação preenchem a rotina", 403);
}

/**
 * Equipe (STAFF): só a coordenação, e só com a área "Rotina diária" liberada para ela. A função
 * é lida do banco a cada pedido (`papelDaSessao`), então tirar a coordenação de alguém vale na hora.
 * Professores: a célula é fixa em Configurações, então nunca passam.
 */
export async function exigirCoordenacao(session: { sub: string; role: string; schoolId: string }) {
  if (session.role !== "STAFF" || (await papelDaSessao(session)) !== "COORDENACAO") throw new AuthError(RESTRITO, 403);
  await exigirArea(session, "ROTINA");
}

/** Responsáveis ativos do aluno com acesso ao app: quem recebe o aviso da rotina. */
export async function responsaveisDoAluno(studentId: string): Promise<string[]> {
  const links = await prisma.guardianStudent.findMany({
    where: { studentId, guardian: { deletedAt: null, active: true } },
    select: { guardianId: true },
  });
  return [...new Set(links.map((l) => l.guardianId))];
}
