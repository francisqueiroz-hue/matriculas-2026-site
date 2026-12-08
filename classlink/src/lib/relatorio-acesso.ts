import { prisma } from "@/lib/prisma";
import { AuthError, requireSession } from "@/lib/session";
import { ErroDeUsuario } from "@/lib/erros";
import { ehCoordenacao, ehDirecao, type PerfilAcesso } from "@/lib/equipe";
import { exigirArea } from "@/lib/visibilidade-server";
import { MENSAGEM_SO_INFANTIL, anoRelatorioDaFamilia, turmaDaEducacaoInfantil } from "@/lib/relatorio-infantil";
import { turmaVigente } from "@/lib/turma-no-ano";

/** ESCOLA = direção e coordenação; PROFESSORA = professora da turma (só rascunho). */
export type PapelRelatorio = "ESCOLA" | "PROFESSORA" | "FAMILIA";

export const MENSAGEM_RELATORIO_RESTRITO =
  "O relatório individual é escrito pela professora da turma, lançado pela direção e pela coordenação e lido pela família do aluno.";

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
 * Papel da equipe no relatório (Francis, 04/12/2026):
 * - direção (sem a secretaria) e coordenação: corrigem, lançam, liberam e baixam o PDF;
 * - professora (função Professor, não auxiliar): digita o rascunho só dos alunos das turmas em
 *   que leciona, enquanto não foi liberado (conferido por aluno em `acessoRelatorio`);
 * - secretaria e auxiliares: 403 (LGPD).
 * Coordenação e professores dependem da área "Relatório individual" em Configurações.
 */
export async function papelEquipeRelatorio(session: Sessao): Promise<"ESCOLA" | "PROFESSORA"> {
  if (session.role !== "ADMIN" && session.role !== "STAFF") throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
  const p = await perfil(session);
  if (!p) throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
  if (ehDirecao(p)) return "ESCOLA";
  if (ehCoordenacao(p)) {
    await exigirArea(session, "RELATORIO");
    return "ESCOLA";
  }
  if (p.role === "STAFF" && p.funcao !== "AUXILIAR") {
    await exigirArea(session, "RELATORIO");
    return "PROFESSORA";
  }
  throw new AuthError(MENSAGEM_RELATORIO_RESTRITO, 403);
}

/**
 * Acesso ao relatório de um aluno:
 * - família: só os filhos vinculados (outro aluno responde 404, sem revelar que existe), só com a
 *   área "Relatório individual" liberada para as famílias e (na rota) só relatórios liberados;
 * - direção e coordenação: qualquer aluno da Educação Infantil da escola;
 * - professora: só alunos das turmas em que leciona;
 * - demais: 403.
 * Aluno do Fundamental I: 400 (lá vale a aba Notas).
 * `anoFamilia` é o único ano de relatório que a família pode ver/baixar: o ano corrente do
 * calendário, sem depender do ano da turma atual (Francis, 08/12/2026). Até 31/12/2026 a
 * família vê o relatório liberado de 2026, inclusive de aluno já em turma de 2027; virado o
 * ano, o ano anterior fica só com a escola, mesmo com o aluno matriculado.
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
    papel = await papelEquipeRelatorio(session);
  }
  const cadastro = await prisma.student.findFirst({
    where: { id: studentId, schoolId: session.schoolId, deletedAt: null },
    select: {
      id: true,
      name: true,
      classId: true,
      class: { select: { name: true, year: true } },
      turmasPorAno: { select: { classId: true, class: { select: { name: true } } } },
    },
  });
  if (!cadastro) throw new AuthError("Aluno não encontrado", 404);
  const { turmasPorAno, ...resto } = cadastro;
  // Família: turma VIGENTE para exibição (a do ano corrente) e relatório só do ano corrente do
  // calendário (`anoFamilia`), mesmo com o aluno já em turma do ano seguinte. Equipe: turma
  // atual, mas vale também a turma em que o aluno estudou antes (o relatório de 2026 de quem
  // já está em 2027 continua com a escola e a professora de 2026, inclusive para completar e
  // editar quando 2026 virar ano anterior).
  const anoFamilia = anoRelatorioDaFamilia();
  const aluno = papel === "FAMILIA" ? { ...resto, class: await turmaVigente(resto) } : resto;
  const anteriores = turmasPorAno ?? [];
  const turmasDoAluno = [aluno.classId, ...anteriores.map((t) => t.classId)];
  if (papel === "PROFESSORA") {
    const leciona = await prisma.classTeacher.findFirst({ where: { classId: { in: turmasDoAluno }, teacherId: session.sub }, select: { id: true } });
    if (!leciona) throw new AuthError("Você só escreve o relatório dos alunos da sua turma.", 403);
  }
  const algumaInfantil = [aluno.class?.name, ...anteriores.map((t) => t.class.name)].some((n) => turmaDaEducacaoInfantil(n));
  if (!algumaInfantil) throw new ErroDeUsuario(MENSAGEM_SO_INFANTIL, 400);
  return { session, papel, aluno, anoFamilia };
}

/**
 * Só a direção (sem a secretaria) pode gravar texto igual ao de outro aluno, confirmando na tela
 * (Francis, 07/12/2026: relatórios do Maternalzinho escritos no mesmo modelo). Coordenação e
 * professoras continuam recebendo 409.
 */
export async function podeGravarTextoIgual(session: Sessao): Promise<boolean> {
  if (session.role !== "ADMIN") return false;
  const p = await perfil(session);
  return Boolean(p && ehDirecao(p));
}

export function exigirEscola(papel: PapelRelatorio) {
  if (papel !== "ESCOLA") throw new AuthError("Só a direção e a coordenação corrigem, lançam e liberam o relatório", 403);
}

/** Escrever: direção, coordenação e a professora da turma (esta só no rascunho, ver a rota). */
export function exigirEscreve(papel: PapelRelatorio) {
  if (papel === "FAMILIA") throw new AuthError("A família só lê o relatório", 403);
}

/** Responsáveis ativos do aluno: quem recebe o aviso de relatório liberado. */
export async function responsaveisDoAluno(studentId: string): Promise<string[]> {
  const links = await prisma.guardianStudent.findMany({
    where: { studentId, guardian: { deletedAt: null, active: true } },
    select: { guardianId: true },
  });
  return [...new Set(links.map((l) => l.guardianId))];
}
