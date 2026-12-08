import { z } from "zod";
import { LIMITES } from "@/lib/boletim-modelo";
import { NOTA_MAXIMA } from "@/lib/notas";
import { alinharDisciplinas, reordenar } from "@/lib/boletim-disciplinas";

/**
 * Arquivo do boletim avulso: a escola baixa no próprio computador o que digitou (alunos,
 * disciplinas, notas, faltas, observações e "Aprovado na prova final") e abre de novo depois,
 * sem redigitar. Tudo acontece no navegador: o arquivo não passa pelo servidor nem fica no banco.
 */

/** nota: nota do trimestre digitada direto (só vale com trabalho, teste e prova em branco). */
export type CelulaAvulso = { trabalho: string; teste: string; prova: string; nota?: string; faltas: string };
/** aprovadoProvaFinal[d]: "Aprovado" lançado depois da prova final na disciplina d. */
export type AlunoAvulso = { nome: string; notas: CelulaAvulso[][]; observacoes: string; aprovadoProvaFinal?: boolean[] };
export type ComumAvulso = { turma: string; localData: string; professor: string; coordenacao: string; responsavelPedagogico: string; aulasDadas: string[] };
export type RascunhoAvulso = { ano: number; disciplinas: string[]; comum: ComumAvulso; alunos: AlunoAvulso[] };

export const FORMATO_ARQUIVO_AVULSO = "classlink-boletim-avulso";
export const VERSAO_ARQUIVO_AVULSO = 1;
/** Um arquivo destes tem poucos KB; acima disso não é um lançamento salvo por esta tela. */
export const TAMANHO_MAXIMO_ARQUIVO = 2 * 1024 * 1024;

/** Célula nova: faltas já em 0 (frequência 100%), igual ao boletim do app e ao modelo impresso. */
export const celulaVazia = (): CelulaAvulso => ({ trabalho: "", teste: "", prova: "", nota: "", faltas: "0" });
export const linhaVazia = (): CelulaAvulso[] => [celulaVazia(), celulaVazia(), celulaVazia()];

const campo = (max: number) => z.string().max(max).catch("");
const celulaSchema = z
  .object({ trabalho: campo(8), teste: campo(8), prova: campo(8), nota: campo(8), faltas: campo(8) })
  .partial()
  .transform((c): CelulaAvulso => ({ trabalho: c.trabalho ?? "", teste: c.teste ?? "", prova: c.prova ?? "", nota: c.nota ?? "", faltas: c.faltas ?? "" }));

const arquivoSchema = z.object({
  formato: z.literal(FORMATO_ARQUIVO_AVULSO),
  versao: z.number().int(),
  ano: z.number().int().min(2000).max(2100),
  disciplinas: z.array(z.string().max(80)).min(1).max(LIMITES.disciplinas),
  comum: z.object({
    turma: z.string().max(80),
    localData: z.string().max(120),
    professor: z.string().max(120),
    coordenacao: z.string().max(120),
    responsavelPedagogico: z.string().max(120),
    aulasDadas: z.array(z.string().max(3)).max(3),
  }),
  alunos: z
    .array(
      z.object({
        nome: z.string().max(120),
        notas: z.array(z.array(celulaSchema).max(3)).max(LIMITES.disciplinas),
        observacoes: z.string().max(LIMITES.observacoes),
        aprovadoProvaFinal: z.array(z.boolean()).max(LIMITES.disciplinas).optional(),
      }),
    )
    .min(1)
    .max(LIMITES.boletinsPorPdf),
});

/** Conteúdo do arquivo .json que a escola guarda no computador. */
export function rascunhoParaArquivo(r: RascunhoAvulso, agora: Date = new Date()): string {
  return JSON.stringify(
    { formato: FORMATO_ARQUIVO_AVULSO, versao: VERSAO_ARQUIVO_AVULSO, salvoEm: agora.toISOString(), ano: r.ano, disciplinas: r.disciplinas, comum: r.comum, alunos: r.alunos },
    null,
    2,
  );
}

/** Nome sugerido: boletins-avulsos-2026-5-ano-2026-11-30.json */
export function nomeDoArquivoAvulso(r: RascunhoAvulso, agora: Date = new Date()): string {
  const turma = r.comum.turma
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
  return `boletins-avulsos-${r.ano}${turma ? `-${turma}` : ""}-${dia}.json`;
}

function numero(v: string): number | null {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export type LeituraArquivoAvulso = { ok: true; rascunho: RascunhoAvulso; avisos: string[] } | { ok: false; erro: string };

/** Lê o arquivo salvo, confere a estrutura e acerta o tamanho das listas de notas. */
export function lerArquivoAvulso(texto: string): LeituraArquivoAvulso {
  if (texto.length > TAMANHO_MAXIMO_ARQUIVO) return { ok: false, erro: "Arquivo grande demais para um boletim avulso salvo por esta tela." };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, erro: "Este arquivo não é um boletim avulso salvo pelo app (formato inválido)." };
  }
  if (!bruto || typeof bruto !== "object" || (bruto as { formato?: unknown }).formato !== FORMATO_ARQUIVO_AVULSO) {
    return { ok: false, erro: "Este arquivo não é um boletim avulso salvo pelo app." };
  }
  const versao = (bruto as { versao?: unknown }).versao;
  if (typeof versao === "number" && versao > VERSAO_ARQUIVO_AVULSO) {
    return { ok: false, erro: "Este arquivo foi salvo por uma versão mais nova do app. Recarregue a página e tente de novo." };
  }
  const p = arquivoSchema.safeParse(bruto);
  if (!p.success) return { ok: false, erro: "O arquivo está incompleto ou foi alterado fora do app e não pode ser aberto." };

  const { ano, disciplinas, comum, alunos } = p.data;
  const qtd = disciplinas.length;
  const aulasDadas = [0, 1, 2].map((i) => comum.aulasDadas[i] ?? "");
  const rascunho: RascunhoAvulso = {
    ano,
    disciplinas,
    comum: { ...comum, aulasDadas },
    alunos: alunos.map((a) => ({
      nome: a.nome,
      observacoes: a.observacoes,
      // Backup antigo com faltas em branco abre no padrão atual (0 faltas, 100%); notas não mudam.
      notas: Array.from({ length: qtd }, (_, d) =>
        [0, 1, 2].map((t) => {
          const c = a.notas[d]?.[t] ?? celulaVazia();
          return c.faltas.trim() ? c : { ...c, faltas: "0" };
        }),
      ),
      aprovadoProvaFinal: Array.from({ length: qtd }, (_, d) => Boolean(a.aprovadoProvaFinal?.[d])),
    })),
  };

  const avisos: string[] = [];
  if (alunos.some((a) => a.notas.length > qtd)) avisos.push("Havia notas sem disciplina correspondente no arquivo; elas foram ignoradas.");
  let acima = 0;
  for (const a of rascunho.alunos)
    for (const linha of a.notas)
      for (const c of linha)
        for (const k of ["trabalho", "teste", "prova"] as const) {
          const n = numero(c[k]);
          if (n !== null && n > NOTA_MAXIMA[k]) acima++;
        }
  if (acima > 0) avisos.push(`${acima} nota(s) acima do máximo (trabalho 3, teste 7, prova 10). Confira antes de gerar o PDF.`);
  return { ok: true, rascunho, avisos };
}

/** Aluno incluído na lista e nunca preenchido (sem nome, notas ou observações; faltas 0 é o padrão). */
export function alunoEmBranco(a: AlunoAvulso): boolean {
  if (a.nome.trim() || a.observacoes.trim() || a.aprovadoProvaFinal?.some(Boolean)) return false;
  return a.notas.every((linha) =>
    linha.every((c) => !c.trabalho.trim() && !c.teste.trim() && !c.prova.trim() && !(c.nota ?? "").trim() && (!c.faltas.trim() || c.faltas.trim() === "0")),
  );
}

/**
 * Disciplinas do rascunho (tela ou arquivo salvo) com os nomes e a ordem do app. As notas, faltas
 * e "Aprovado na prova final" de cada disciplina vão junto com ela; nenhum valor muda. Disciplinas
 * que não existem no app ficam no fim (a escola decide se tira); as do app que faltavam entram em branco.
 */
export function alinharRascunhoAoApp(r0: RascunhoAvulso, disciplinasDoApp: string[]): { rascunho: RascunhoAvulso; avisos: string[] } {
  // Rascunho/arquivo antigo com faltas em branco entra no padrão atual (0 faltas, 100%).
  const r: RascunhoAvulso = {
    ...r0,
    alunos: r0.alunos.map((a) => ({
      ...a,
      notas: a.notas.map((linha) => linha.map((c) => (c.faltas.trim() ? c : { ...c, faltas: "0" }))),
    })),
  };
  const al = alinharDisciplinas(r.disciplinas, disciplinasDoApp);
  if (!al.mudou) return { rascunho: r, avisos: [] };
  const rascunho: RascunhoAvulso = {
    ...r,
    disciplinas: al.disciplinas,
    alunos: r.alunos.map((a) => ({
      ...a,
      notas: reordenar(a.notas, al.origem, linhaVazia),
      ...(a.aprovadoProvaFinal ? { aprovadoProvaFinal: reordenar(a.aprovadoProvaFinal, al.origem, () => false) } : {}),
    })),
  };
  const avisos: string[] = ["Disciplinas acertadas para os mesmos nomes e a mesma ordem do boletim do app. Nenhuma nota foi alterada."];
  if (al.renomeadas.length) avisos.push(`Nomes trocados: ${al.renomeadas.map(([de, para]) => `${de} → ${para}`).join("; ")}.`);
  if (al.incluidas.length) avisos.push(`Incluídas em branco (existem no app): ${al.incluidas.join(", ")}.`);
  if (al.extras.length) avisos.push(`Não existem no app (ficaram no fim; tire se não devem sair no boletim): ${al.extras.join(", ")}.`);
  return { rascunho, avisos };
}
