import { prisma } from "@/lib/prisma";
import { AuthError, requireRole } from "@/lib/session";
import { ehDirecao, ehGestao } from "@/lib/equipe";
import { exigirPodeVerAluno, turmasQueLeciona } from "@/lib/turmas-acesso";
import { termoImagemDoContrato, type PapelEquipe, type TermoImagemContrato } from "@/lib/ficha-matricula";

/**
 * Ficha da matrícula: só a equipe. O papel da ficha NÃO é o role do token: a secretaria é
 * ADMIN, mas laudo (dado de saúde) é só da direção — então `papel` é "ADMIN" só para a
 * direção de verdade (função lida do banco); secretaria/coordenação/professor são "STAFF"
 * aqui e não veem nem editam o laudo.
 */
export async function exigirEquipe() {
  const session = await requireRole("ADMIN", "STAFF");
  const quem = await prisma.user.findUnique({
    where: { id: session.sub },
    select: { role: true, funcao: true, isCoordenacao: true },
  });
  if (!quem) throw new AuthError("Usuário não encontrado", 401);
  const perfil = { role: quem.role, funcao: quem.funcao ?? null, isCoordenacao: Boolean(quem.isCoordenacao) };
  return {
    ...session,
    papel: (ehDirecao(perfil) ? "ADMIN" : "STAFF") as PapelEquipe,
    gestao: ehGestao(perfil),
    direcao: ehDirecao(perfil),
  };
}

type SessaoFicha = Awaited<ReturnType<typeof exigirEquipe>>;

/** Consentimento LGPD (registrar/revogar): gestão (direção, secretaria, coordenação). */
export function exigirGestaoFicha(session: SessaoFicha) {
  if (!session.gestao) {
    throw new AuthError("Somente a direção, a secretaria e a coordenação registram consentimentos.", 403);
  }
}

/**
 * Escopo da ficha: gestão vê todos os alunos; professor/auxiliar só os das turmas em que
 * leciona (documentos e consentimentos são dados pessoais da família).
 */
export async function exigirEscopoFicha(session: SessaoFicha, studentId: string) {
  if (session.gestao) return;
  await exigirPodeVerAluno(session, studentId, "à ficha de matrícula");
}

/** Turmas visíveis na lista de fichas: null = todas (gestão); senão só as que leciona. */
export async function turmasVisiveisFicha(session: SessaoFicha): Promise<string[] | null> {
  if (session.gestao) return null;
  return turmasQueLeciona(session.sub);
}

/** Aluno ativo da escola da sessão (null se não existir ou for de outra escola). */
export function alunoDaEscola(studentId: string, schoolId: string) {
  return prisma.student.findFirst({
    where: { id: studentId, schoolId, deletedAt: null },
    select: {
      id: true,
      name: true,
      class: { select: { id: true, name: true, year: true } },
      guardians: {
        where: { guardian: { deletedAt: null } },
        select: { relation: true, guardian: { select: { id: true, name: true } } },
      },
    },
  });
}

/**
 * Etapa de cada aluno no ano letivo, pelo contrato do ano quando houver (a direção escolhe a etapa
 * no envio; vale para quem muda de etapa na renovação). Sem contrato, a ficha usa o nome da turma.
 */
export async function etapasDoContrato(schoolId: string, anoLetivo: number, studentIds?: string[]) {
  const contratos = await prisma.contrato.findMany({
    where: { schoolId, anoLetivo, ...(studentIds ? { studentId: { in: studentIds } } : {}) },
    orderBy: { createdAt: "asc" },
    select: { studentId: true, condicoes: true },
  });
  const etapas = new Map<string, unknown>();
  for (const c of contratos) {
    const etapa = c.condicoes && typeof c.condicoes === "object" ? (c.condicoes as { etapa?: unknown }).etapa : undefined;
    if (etapa) etapas.set(c.studentId, etapa); // o mais recente prevalece
  }
  return etapas;
}

/** Anexo I já anexado ao contrato assinado do aluno no ano (null se não houver qualificado). */
export async function termoImagemContratoDoAluno(
  schoolId: string,
  studentId: string,
  anoLetivo: number,
): Promise<TermoImagemContrato | null> {
  const contratos = await prisma.contrato.findMany({
    where: { schoolId, studentId, anoLetivo, status: { in: ["COMPLETO", "AGUARDANDO_ORIGINAL"] } },
    orderBy: { updatedAt: "desc" },
    select: { status: true, anoLetivo: true, modelo: true, dadosFamilia: true },
  });
  for (const c of contratos) {
    const termo = termoImagemDoContrato(c);
    if (termo) return termo;
  }
  return null;
}
