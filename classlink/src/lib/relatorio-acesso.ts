import { prisma } from "@/lib/prisma";
import { AuthError, requireSession } from "@/lib/session";
import { ErroDeUsuario } from "@/lib/erros";
import { ehCoordenacao, ehDirecao, type PerfilAcesso } from "@/lib/equipe";
import { exigirArea } from "@/lib/visibilidade-server";
import { MENSAGEM_SO_INFANTIL, turmaDaEducacaoInfantil } from "@/lib/relatorio-infantil";

export type PapelRelatorio = "ESCOLA" | "FAMILIA";

export const MENSAGEM_RELATORIO_RESTRITO =
  "O relatório individual é lançado só pela direção e pela coordenação, e lido só pela família do aluno.";

type Sessao = { sub: string; role: string; schoolId: string };

/**
 * Perfil lido do banco a cada pedido (não do token): tirar a coordenação de alguém, ou trocar
 * Direção por Secretaria, vale na hora.
 */
async function perfil(session: Sessao): Promise<PerfilAcesso | null> {
  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    select: { role: true, funcao: true, isCoordenacao: true },
  });
  if (!user) return null;
  return { role: user.role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) };
}

/**
 * Quem lança e libera: direção (sem a secretaria) e coordenação (com a área liberada em
 * Configurações). Professores, auxiliares e secretaria: 403 (LGPD: o relatório descreve o
 * desenvolvimento da criança e fica só com quem lança e com a família).
 */
export async function exigirLancaRelatorio(session: Sessao): Promise<void> {
  if (session.role !== "ADMIN" && session.role !== "STAFF") throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
  const p = await perfil(session);
  if (!p) throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
  if (ehDirecao(p)) return;
  if (ehCoordenacao(p)) {
    await exigirArea(session, "RELATORIO");
    return;
  }
  throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
}

/**
 * Acesso ao relatório de um aluno:
 * - família: só os filhos vinculados (outro aluno responde 404, sem revelar que existe), só com a
 *   área "Relatório individual" liberada para as famílias e (na rota) só relatórios liberados;
 * - direção e coordenação: qualquer aluno da Educação Infantil da escola;
 * - demais: 403.
 * Aluno do Fundamental I: 400 (lá vale a aba Notas).
 */
export async function acessoRelatorio(studentId: string) {
  const session = await requireSession();
  let papel: PapelRelatorio;
  if (session.role === "GUARDIAN") {
    await exigirArea(session, "RELATORIO");
    const vinculo = await prisma.guardianStudent.findFirst({
      where: { guardianId: session.sub, studentId, student: { schoolId: session.schoolId, deletedAt: null } },
      select: { id: true },
    });
    if (!vinculo) throw new AuthError("Aluno não encontrado", 404);
    papel = "FAMILIA";
  } else {
    await exigirLancaRelatorio(session);
    papel = "ESCOLA";
  }
  const aluno = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
    select: { id: true, name: true, classId: true, class: { select: { name: true } } },
  });
  if (!aluno) throw new AuthError("Aluno não encontrado", 404);
  if (!turmaDaEducacaoInfantil(aluno.class?.name)) throw new ErroDeUsuario(MENSAGEM_SO_INFANTIL, 400);
  return { session, papel, aluno };
}

export function exigirEscola(papel: PapelRelatorio) {
  if (papel !== "ESCOLA") throw new AuthError("Só a direção e a coordenação lançam o relatório", 403);
}

/** Responsáveis ativos do aluno: quem recebe o aviso de relatório liberado. */
export async function responsaveisDoAluno(studentId: string): Promise<string[]> {
  const links = await prisma.guardianStudent.findMany({
    where: { studentId, guardian: { deletedAt: null, active: true } },
    select: { guardianId: true },
  });
  return [...new Set(links.map((l) => l.guardianId))];
}
