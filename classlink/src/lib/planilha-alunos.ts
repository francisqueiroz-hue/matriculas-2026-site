/**
 * Planilha de Alunos (modelo da escola, outubro/2026): página de datas de corte +
 * uma página por turma com alunos numerados, horário e data de nascimento.
 *
 * Datas de corte: cada etapa aceita quem nasceu de 1º de abril a 31 de março,
 * recuando um ano por etapa. No modelo de 2026: Maternalzinho–G1 de 01/04/2024 a
 * 31/03/2025, Maternal 1–G2 de 01/04/2023 a 31/03/2024, e assim por diante até o
 * 5º ano (o modelo traz "31/03/2065" no 5º ano, erro de digitação). Para outro ano
 * letivo as faixas avançam junto: em 2027, Maternalzinho–G1 é 01/04/2025 a
 * 31/03/2026. Berçário não tem faixa no modelo e fica fora da tabela de corte.
 *
 * A tabela de corte é sempre completa, do Maternalzinho ao 5º ano, mesmo sem
 * turma montada no ano (decisão do Francis em 08/12/2026); as páginas de turma
 * são só das turmas montadas. A coluna "Horário" traz o turno do cadastro do
 * aluno (Integral, Semi-integral, Parcial, Escolar); sem turno, em branco.
 * O PDF de uma turma só não leva a página de datas de corte — só a da turma
 * (decisão do Francis em 08/12/2026); o do ano inteiro leva o corte completo.
 */

import { rotuloTurno } from "@/lib/turno-aluno";

export interface TurmaDaPlanilha {
  id: string;
  name: string;
  year: number;
  alunos: { name: string; birthDate: Date | string | null; turno?: string | null }[];
}

export interface LinhaCorte {
  /** Rótulo como no modelo: "Maternalzinho–G1", "1º Ano Fundamental"… */
  rotulo: string;
  /** "01/04/2025 a 31/03/2026" */
  faixa: string;
}

export interface PaginaTurma {
  turmaId: string;
  turma: string;
  ano: number;
  alunos: { numero: number; nome: string; horario: string; nascimento: string }[];
}

export interface PlanilhaAlunos {
  titulo: string;
  ano: number;
  datasDeCorte: LinhaCorte[];
  paginas: PaginaTurma[];
}

interface Etapa {
  chave: string;
  rotulo: string;
  /** Ordem pedagógica (Berçário primeiro). */
  ordem: number;
  /** Anos recuados a partir do Maternalzinho na tabela de corte; null = sem faixa (Berçário). */
  recuo: number | null;
  /** Nomes de turma aceitos, já normalizados (sem acento, minúsculas). */
  nomes: string[];
}

const ETAPAS: Etapa[] = [
  { chave: "bercario", rotulo: "Berçário", ordem: 0, recuo: null, nomes: ["bercario"] },
  { chave: "maternalzinho", rotulo: "Maternalzinho–G1", ordem: 1, recuo: 0, nomes: ["maternalzinho"] },
  { chave: "maternal-1", rotulo: "Maternal I–G2", ordem: 2, recuo: 1, nomes: ["maternal i", "maternal 1"] },
  { chave: "maternal-2", rotulo: "Maternal II–G3", ordem: 3, recuo: 2, nomes: ["maternal ii", "maternal 2"] },
  { chave: "pre-1", rotulo: "Pré I–G4", ordem: 4, recuo: 3, nomes: ["pre i", "pre 1"] },
  { chave: "pre-2", rotulo: "Pré II–G5", ordem: 5, recuo: 4, nomes: ["pre ii", "pre 2"] },
  { chave: "ano-1", rotulo: "1º Ano Fundamental", ordem: 6, recuo: 5, nomes: ["1 ano", "1o ano"] },
  { chave: "ano-2", rotulo: "2º Ano Fundamental", ordem: 7, recuo: 6, nomes: ["2 ano", "2o ano"] },
  { chave: "ano-3", rotulo: "3º Ano Fundamental", ordem: 8, recuo: 7, nomes: ["3 ano", "3o ano"] },
  { chave: "ano-4", rotulo: "4º Ano Fundamental", ordem: 9, recuo: 8, nomes: ["4 ano", "4o ano"] },
  { chave: "ano-5", rotulo: "5º Ano Fundamental", ordem: 10, recuo: 9, nomes: ["5 ano", "5o ano"] },
];

/** "Pré II A" → "pre ii a"; "1º Ano A" → "1o ano a". */
function normalizar(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Etapa da turma pelo nome ("Maternal II", "Pré I", "1º Ano A"…). O nome da etapa
 * precisa ser o começo do nome da turma, para "Maternal II" não cair em "Maternal I"
 * nem "Maternalzinho" em "Maternal". Turma fora do padrão: null.
 */
export function etapaDaTurma(nomeTurma: string): Etapa | null {
  const nome = normalizar(nomeTurma);
  // Etapas mais específicas primeiro (maternalzinho antes de maternal, ii antes de i).
  const ordenadas = [...ETAPAS].sort(
    (a, b) => Math.max(...b.nomes.map((n) => n.length)) - Math.max(...a.nomes.map((n) => n.length)),
  );
  for (const etapa of ordenadas) {
    if (etapa.nomes.some((n) => nome === n || nome.startsWith(`${n} `))) return etapa;
  }
  return null;
}

function faixaDaEtapa(etapa: Etapa, ano: number): LinhaCorte | null {
  if (etapa.recuo === null) return null;
  const inicio = ano - 2 - etapa.recuo;
  const fim = ano - 1 - etapa.recuo;
  return { rotulo: etapa.rotulo, faixa: `01/04/${inicio} a 31/03/${fim}` };
}

/** Faixa de nascimento da etapa no ano letivo; null para Berçário e turma fora do padrão. */
export function faixaDeCorte(nomeTurma: string, ano: number): LinhaCorte | null {
  const etapa = etapaDaTurma(nomeTurma);
  return etapa ? faixaDaEtapa(etapa, ano) : null;
}

/**
 * Tabela de datas de corte completa do ano: Maternalzinho–G1 ao 5º Ano
 * Fundamental, sempre todas as etapas do modelo, mesmo sem turma montada
 * (decisão do Francis em 08/12/2026). Berçário fica fora, como no modelo.
 */
export function datasDeCorteDoAno(ano: number): LinhaCorte[] {
  return ETAPAS.filter((etapa) => etapa.recuo !== null)
    .sort((a, b) => a.ordem - b.ordem)
    .map((etapa) => faixaDaEtapa(etapa, ano))
    .filter((linha): linha is LinhaCorte => linha !== null);
}

/** Ordem pedagógica da turma; fora do padrão vai para o fim, em ordem alfabética. */
export function ordemDaTurma(nomeTurma: string): number {
  return etapaDaTurma(nomeTurma)?.ordem ?? 99;
}

/** Data de nascimento "dd/mm/aaaa" (UTC, como é gravada); em branco se não houver. */
export function nascimentoBR(birthDate: Date | string | null): string {
  if (!birthDate) return "";
  const data = birthDate instanceof Date ? birthDate : new Date(birthDate);
  if (Number.isNaN(data.getTime())) return "";
  const dia = String(data.getUTCDate()).padStart(2, "0");
  const mes = String(data.getUTCMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${data.getUTCFullYear()}`;
}

export function nomeArquivoPlanilha(ano: number): string {
  return `planilha-de-alunos-${ano}.pdf`;
}

/**
 * Monta a planilha do ano: tabela de corte completa (Maternalzinho ao 5º ano,
 * mesmo sem turma montada) e uma página por turma montada no ano, em ordem
 * pedagógica, alunos numerados em ordem alfabética.
 * Com `turmaId`, só aquela turma e SEM a página de datas de corte
 * (datasDeCorte vazio; decisão do Francis em 08/12/2026).
 */
export function montarPlanilha(ano: number, turmas: TurmaDaPlanilha[], turmaId?: string): PlanilhaAlunos {
  const doAno = turmas
    .filter((t) => t.year === ano)
    .sort((a, b) => ordemDaTurma(a.name) - ordemDaTurma(b.name) || a.name.localeCompare(b.name, "pt-BR"));

  const datasDeCorte = turmaId ? [] : datasDeCorteDoAno(ano);

  const paginas = doAno
    .filter((t) => !turmaId || t.id === turmaId)
    .map((turma) => ({
      turmaId: turma.id,
      turma: turma.name,
      ano: turma.year,
      alunos: [...turma.alunos]
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
        .map((aluno, i) => ({ numero: i + 1, nome: aluno.name, horario: rotuloTurno(aluno.turno), nascimento: nascimentoBR(aluno.birthDate) })),
    }));

  return { titulo: `Planilha de Alunos ${ano}`, ano, datasDeCorte, paginas };
}
