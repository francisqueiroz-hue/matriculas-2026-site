import { prisma } from "@/lib/prisma";
import { ErroDeUsuario } from "@/lib/erros";
import { exigirLecionaNaTurma } from "@/lib/turmas-acesso";
import { whereAlunoDaTurmaNoAno } from "@/lib/turma-no-ano";
import type { AccessTokenPayload } from "@/lib/auth";

/**
 * Alunos matriculados numa turma (Francis, 08/12/2026): clicar na turma na aba Turmas
 * mostra quem está matriculado nela.
 *
 * A lista é a do ano da turma: quem já passou para a turma de 2027 continua na lista
 * da turma de 2026 dele (registro AlunoTurmaAno); quem não tem registro daquele ano
 * entra pela turma atual do cadastro. Aluno excluído (deletedAt) não entra.
 *
 * Só equipe: direção vê qualquer turma; professor, só as turmas em que leciona;
 * coordenação, todas (mesma guarda das outras telas de turma). Família não passa
 * pelo requireRole da rota. Devolve só nome, turno e data de nascimento — o mesmo que a
 * busca de aluno já mostra para a equipe, sem contato de responsável nem financeiro.
 */
type Sessao = Pick<AccessTokenPayload, "sub" | "role" | "schoolId">;

export async function listarAlunosDaTurma(sessao: Sessao, classId: string) {
  const turma = await prisma.class.findFirst({
    where: { id: classId, schoolId: sessao.schoolId },
    select: { id: true, name: true, year: true },
  });
  if (!turma) throw new ErroDeUsuario("Turma não encontrada.", 404);
  await exigirLecionaNaTurma(sessao, classId);

  const alunos = await prisma.student.findMany({
    where: { schoolId: sessao.schoolId, deletedAt: null, ...whereAlunoDaTurmaNoAno(classId, turma.year) },
    select: { id: true, name: true, birthDate: true, turno: true },
    orderBy: { name: "asc" },
  });

  return { turma, alunos, total: alunos.length };
}
