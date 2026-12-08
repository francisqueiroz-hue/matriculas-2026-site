import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { disciplinasDaEscola, linhasDoBoletim } from "@/lib/boletim";
import { TRIMESTRES } from "@/lib/notas";
import { ErroDeUsuario } from "@/lib/erros";
import { gerarBoletimPdf, nomeArquivoBoletim, type BoletimParaImpressao } from "@/lib/boletim-pdf";
import { formatarNumero, localDataPadrao, modeloDe, type ModeloBoletim } from "@/lib/boletim-modelo";
import { turmaDoAlunoNoContexto, whereAlunoDaTurma } from "@/lib/turma-no-ano";

type AlunoBoletim = { id: string; name: string; classId: string; class: { name: string; year: number } };

export const SELECT_ALUNO_BOLETIM = { id: true, name: true, classId: true, class: { select: { name: true, year: true } } } as const;

const SELECT_ALUNO_CONTEXTO = { id: true, name: true, classId: true, class: { select: { id: true, name: true, year: true } } } as const;

/**
 * Alunos que estudaram na turma (inclusive quem já passou para a turma do ano seguinte), cada um
 * com ESTA turma no lugar da atual: o boletim sai com o ano, o nome da turma e os professores dela.
 */
export async function alunosDaTurmaParaBoletim(schoolId: string, classId: string, take?: number): Promise<AlunoBoletim[]> {
  const turma = await prisma.class.findFirst({ where: { id: classId, schoolId }, select: { name: true, year: true } });
  if (!turma) return [];
  const alunos = await prisma.student.findMany({
    where: { schoolId, deletedAt: null, ...whereAlunoDaTurma(classId) },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    ...(take ? { take } : {}),
  });
  return alunos.map((a) => ({ ...a, classId, class: turma }));
}

/** Os alunos pedidos, cada um na turma do contexto (`classId`, se veio) ou na atual. 404 se faltar algum ou não era da turma. */
export async function alunosNoContexto(schoolId: string, ids: string[], classId: string | null | undefined): Promise<AlunoBoletim[]> {
  const unicos = [...new Set(ids)];
  const alunos = await prisma.student.findMany({ where: { id: { in: unicos }, schoolId, deletedAt: null }, select: SELECT_ALUNO_CONTEXTO });
  if (alunos.length !== unicos.length) throw new ErroDeUsuario("Aluno não encontrado.", 404);
  const porId = new Map<string, AlunoBoletim>();
  for (const a of alunos) {
    const turma = await turmaDoAlunoNoContexto(schoolId, a, classId);
    porId.set(a.id, { id: a.id, name: a.name, classId: turma.id, class: { name: turma.name, year: turma.year } });
  }
  return ids.map((id) => porId.get(id)!);
}

/** Modelo do boletim da escola (ou o padrão, se a escola ainda não salvou o seu). */
export async function carregarModeloBoletim(schoolId: string): Promise<ModeloBoletim> {
  const salvo = await prisma.boletimModelo.findUnique({ where: { schoolId }, select: { dados: true } });
  return modeloDe(salvo?.dados);
}

/**
 * Boletins já preenchidos com as notas lançadas (nota do trimestre = média ponderada do app),
 * prontos para a direção ou a coordenação ajustar antes de imprimir. Faltas começam em 0
 * (frequência 100%), igual ao boletim avulso e ao modelo impresso da escola, e são editáveis
 * na tela: a frequência do app é por dia, não por disciplina nem por trimestre.
 */
export async function boletinsPreenchidos(schoolId: string, alunos: AlunoBoletim[], modelo: ModeloBoletim, agora = new Date()): Promise<BoletimParaImpressao[]> {
  const classIds = [...new Set(alunos.map((a) => a.classId))];
  const ids = alunos.map((a) => a.id);
  // Só as notas do ano da turma de cada aluno (a atual, ou a da tela, via alunosNoContexto /
  // alunosDaTurmaParaBoletim): a nota de 2026 não entra no boletim impresso da turma de 2027.
  const anos = [...new Set(alunos.map((a) => a.class.year))];
  const [disciplinas, notas, provaFinal, professores] = await Promise.all([
    disciplinasDaEscola(schoolId),
    prisma.nota.findMany({ where: { studentId: { in: ids }, anoLetivo: { in: anos } } }),
    prisma.resultadoProvaFinal.findMany({
      where: { studentId: { in: ids }, anoLetivo: { in: anos } },
      select: { studentId: true, disciplinaId: true, anoLetivo: true },
    }),
    prisma.classTeacher.findMany({
      where: { classId: { in: classIds }, teacher: { active: true, deletedAt: null } },
      select: { classId: true, teacher: { select: { name: true } } },
      orderBy: { teacher: { name: "asc" } },
    }),
  ]);
  const localData = localDataPadrao(modelo.cidade, agora);
  return alunos.map((a) => {
    const aprovados = provaFinal.filter((r) => r.studentId === a.id && r.anoLetivo === a.class.year).map((r) => r.disciplinaId);
    const linhas = linhasDoBoletim(
      disciplinas,
      notas.filter((n) => n.studentId === a.id && n.anoLetivo === a.class.year),
      aprovados,
    );
    return {
      studentId: a.id,
      aluno: a.name,
      turma: a.class.name,
      linhas: linhas.map((l) => ({
        disciplina: l.nome,
        aprovadoProvaFinal: l.aprovadoProvaFinal,
        trimestres: TRIMESTRES.map((t) => {
          const m = l.trimestres[t].media;
          return { nota: m === null ? "" : formatarNumero(m), faltas: "0" };
        }),
      })),
      aulasDadas: ["", "", ""],
      observacoes: "",
      localData,
      professor: professores
        .filter((p) => p.classId === a.classId)
        .map((p) => p.teacher.name)
        .join(" / "),
      coordenacao: modelo.coordenacao,
      responsavelPedagogico: modelo.responsavelPedagogico,
    };
  });
}

/** PDF para download (sem cache). */
export async function respostaPdf(modelo: ModeloBoletim, ano: number, boletins: BoletimParaImpressao[], nomeBase: string) {
  const pdf = await gerarBoletimPdf({ modelo, ano }, boletins);
  return new NextResponse(new Blob([Uint8Array.from(pdf)]), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nomeArquivoBoletim(ano, nomeBase)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/** Download direto (sem edição): boletins preenchidos com o modelo salvo da escola. */
export async function respostaBoletimPdf(schoolId: string, alunos: AlunoBoletim[], nomeBase: string, ano: number) {
  const modelo = await carregarModeloBoletim(schoolId);
  return respostaPdf(modelo, ano, await boletinsPreenchidos(schoolId, alunos, modelo), nomeBase);
}
