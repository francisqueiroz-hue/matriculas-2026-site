import { prisma } from "@/lib/prisma";
import { ehCoordenacaoNoBanco, turmasQueLeciona } from "@/lib/turmas-acesso";
import { turmasVigentes } from "@/lib/turma-no-ano";
import { anoLetivoCorrente, anosVisiveisFamilia } from "@/lib/ano-letivo";

/**
 * Escopo de acesso: a quais alunos e turmas cada pessoa está ligada.
 *
 * Fonte única das consultas "quem vê o quê" que antes estavam copiadas em várias rotas
 * (mural, agenda, cardápios, comunicados, enquetes e boletos):
 * - família (GUARDIAN): só os filhos vinculados que não foram excluídos;
 * - professor (STAFF): só as turmas em que dá aula (ver `turmasQueLeciona`);
 * - direção/secretaria (ADMIN) e coordenação: a escola toda.
 * Cada tela decide o que fazer com o escopo (ex.: a coordenação vê todos os cardápios);
 * este módulo só responde "quais alunos/turmas". As regras de PERMISSÃO para um aluno ou uma
 * turma específica (frequência, boletim, publicar) ficam em `turmas-acesso.ts`.
 *
 * Fechamento do ano anterior (Francis, 07/12/2026): a família só enxerga dados do ano letivo
 * da turma atual de cada filho — ao passar para a turma de 2027, os dados de 2026 fecham para
 * ela, mesmo continuando na escola. Ano futuro não fecha (o contrato de 2027 é assinado com o
 * aluno ainda na turma de 2026). A equipe não é afetada.
 *
 * Ano ATUAL (Francis, 08/12/2026): a turma considerada é a VIGENTE (`turmasVigentes`), a do ano
 * corrente. Quem já foi passado para a turma de 2027 continua com a família na turma de 2026 até
 * 31/12/2026; a partir de 1º/01/2027, só 2027.
 */

type SessaoMinima = { sub: string; role: string };

export type VinculoFamilia = {
  studentId: string;
  classId: string;
  anoTurma: number;
  /** Turma vigente é do ano corrente (ou futuro): o vínculo vale para o conteúdo deste ano. */
  vigenteNoAno: boolean;
  /** Corte financeiro/contrato: nunca antes do ano corrente (2026 fecha em 2027 mesmo sem troca de turma). */
  anoAcesso: number;
};

/** Filhos ativos (não excluídos) vinculados ao responsável, com a turma vigente e o ano letivo de cada um. */
export async function alunosDaFamilia(guardianId: string): Promise<VinculoFamilia[]> {
  const links = await prisma.guardianStudent.findMany({
    where: { guardianId, student: { deletedAt: null } },
    select: { studentId: true, student: { select: { classId: true, class: { select: { name: true, year: true } } } } },
  });
  const vigentes = await turmasVigentes(links.map((l) => ({ id: l.studentId, classId: l.student.classId, class: l.student.class })));
  const anoAtual = anoLetivoCorrente();
  return links.map((l) => {
    const t = vigentes.get(l.studentId)!;
    return {
      studentId: l.studentId,
      classId: t.id,
      anoTurma: t.year,
      vigenteNoAno: t.year >= anoAtual,
      anoAcesso: Math.max(t.year, anoAtual),
    };
  });
}

/** Anos letivos (sem repetir, em ordem) das turmas atuais dos filhos do responsável. */
export async function anosDaFamilia(guardianId: string): Promise<number[]> {
  return [...new Set((await alunosDaFamilia(guardianId)).map((v) => v.anoTurma))].sort((a, b) => a - b);
}

/**
 * Início do ano letivo como instante: 1º de janeiro à meia-noite de Brasília
 * (America/Sao_Paulo, UTC-3 sem horário de verão). Para campos só-data gravados à
 * meia-noite UTC (frequência, rotina, semana do cardápio), use `Date.UTC(ano, 0, 1)`.
 */
export function inicioDoAnoLetivo(ano: number): Date {
  return new Date(Date.UTC(ano, 0, 1, 3));
}

/** Turmas (sem repetir) dos filhos ativos do responsável. */
export async function turmasDaFamilia(guardianId: string): Promise<string[]> {
  // Só turmas vigentes no ano corrente: turma de 2026 não acompanha a família em 2027.
  return [...new Set((await alunosDaFamilia(guardianId)).filter((v) => v.vigenteNoAno).map((v) => v.classId))];
}

/** Vínculos que valem para o conteúdo do ano corrente (quem não renovou fica de fora). */
export async function vinculosVigentesFamilia(guardianId: string): Promise<VinculoFamilia[]> {
  return (await alunosDaFamilia(guardianId)).filter((v) => v.vigenteNoAno);
}

/**
 * Turmas que a pessoa acompanha: família → turmas dos filhos; equipe → turmas em que dá aula;
 * direção → null (sem restrição). Usado pelo Mural e pela Agenda.
 */
export async function turmasQueAcompanha(session: SessaoMinima): Promise<string[] | null> {
  if (session.role === "GUARDIAN") return turmasDaFamilia(session.sub);
  if (session.role === "STAFF") {
    // A coordenação acompanha todas as turmas, como a direção.
    if (await ehCoordenacaoNoBanco(session.sub)) return null;
    return turmasQueLeciona(session.sub);
  }
  return null;
}

/** Condições do Prisma para itens endereçados à escola, a uma turma ou a um aluno (campo `audience`). */
export type CondicaoPublico =
  | { audience: "SCHOOL"; anoLetivo?: { in: number[] } }
  | { audience: "CLASS"; classId: { in: string[] }; anoLetivo?: { gte: number } }
  | { audience: "STUDENT"; alunoId: { in: string[] } }
  | { audience: "STUDENT"; classId: { in: string[] } }
  | { audience: "STUDENT"; alunoId: string; anoLetivo: { gte: number } };

/**
 * Visibilidade de itens com público-alvo escola/turma/aluno (comunicados e enquetes).
 * - família: escola + turmas dos filhos + itens individuais dos próprios filhos
 *   (nunca os individuais de outros alunos da mesma turma), sempre fechando o ano
 *   anterior ao da turma atual: item da escola toda só aparece se criado no ano da
 *   turma mais antiga dos filhos ou depois; item individual, se a turma gravada nele
 *   (snapshot da criação) é do ano atual do filho ou de ano futuro — registros antigos
 *   sem turma gravada caem na data de criação. Sem filho ativo, nada aparece;
 * - equipe: escola + turmas em que dá aula + individuais de alunos dessas turmas;
 * - direção, secretaria e coordenação (e qualquer outro papel): sem restrição (`condicoes` = undefined), como antes.
 * Devolve também os vínculos da família, que as telas usam para contar filhos alcançados.
 */
export async function visibilidadePorPublico(
  session: SessaoMinima,
): Promise<{ condicoes: CondicaoPublico[] | undefined; vinculos: VinculoFamilia[] }> {
  if (session.role === "GUARDIAN") {
    const vinculos = await alunosDaFamilia(session.sub);
    if (vinculos.length === 0) {
      // Sem filho ativo, a família não vê nada (condição que não casa com nenhum registro).
      return { vinculos, condicoes: [{ audience: "CLASS", classId: { in: [] } }] };
    }
    const vigentes = vinculos.filter((v) => v.vigenteNoAno);
    return {
      vinculos,
      condicoes: [
        // Escola toda: ano corrente e o seguinte já preparado; 2026 arquiva na virada.
        // Sem vínculo vigente (não renovou), nenhum item da escola/turma — só individual futuro.
        ...(vigentes.length
          ? [
              {
                audience: "SCHOOL" as const,
                anoLetivo: {
                  in: anosVisiveisFamilia().filter((ano) => ano >= Math.min(...vigentes.map((v) => v.anoAcesso))),
                },
              },
              {
                audience: "CLASS" as const,
                classId: { in: [...new Set(vigentes.map((v) => v.classId))] },
                anoLetivo: { gte: Math.min(...vigentes.map((v) => v.anoAcesso)) },
              },
            ]
          : []),
        ...vinculos.map(
          (v): CondicaoPublico => ({
            audience: "STUDENT",
            alunoId: v.studentId,
            anoLetivo: { gte: v.anoAcesso },
          }),
        ),
      ],
    };
  }
  if (session.role === "STAFF" && !(await ehCoordenacaoNoBanco(session.sub))) {
    const turmas = await turmasQueLeciona(session.sub);
    return {
      vinculos: [],
      condicoes: [
        { audience: "SCHOOL" },
        { audience: "CLASS", classId: { in: turmas } },
        { audience: "STUDENT", classId: { in: turmas } },
      ],
    };
  }
  return { condicoes: undefined, vinculos: [] };
}
