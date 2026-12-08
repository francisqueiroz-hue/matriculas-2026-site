"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useCurrentUser } from "@/components/UserContext";
import { apiJson } from "@/lib/api-client";
import { podeExportarBoletim } from "@/lib/equipe";
import { PdfErro, abrirArquivo, obterPdf, salvarArquivo } from "@/lib/pdf-client";
import { LIMITES, avulsoParaEditavel, avisosDoBoletimAvulso, calcularLinhas, errosDoBoletimAvulso, formatarNumero, notaDoTrimestreAvulso, temPartesAvulso, type BoletimAvulso, type ModeloBoletim } from "@/lib/boletim-modelo";
import { NOTA_MAXIMA, REGRA_NOTA_TEXTO } from "@/lib/notas";
import { ModeloBoletimEditor } from "@/components/ModeloBoletimEditor";
import {
  TAMANHO_MAXIMO_ARQUIVO,
  alinharRascunhoAoApp,
  alunoEmBranco,
  lerArquivoAvulso,
  linhaVazia,
  nomeDoArquivoAvulso,
  rascunhoParaArquivo,
  type AlunoAvulso,
  type CelulaAvulso,
  type ComumAvulso,
  type RascunhoAvulso,
} from "@/lib/boletim-avulso-arquivo";

/**
 * Boletim avulso (alunos sem cadastro no app, ex.: 5º ano de saída). Tudo é digitado aqui e vai
 * direto para o PDF: nada é gravado no sistema. O rascunho fica só nesta aba do navegador
 * (sessionStorage), para não se perder ao recarregar, e some quando a aba é fechada.
 * Para continuar depois (ex.: após a prova final), a escola salva um arquivo .json no próprio
 * computador e abre de novo aqui: o arquivo é lido no navegador e não é enviado ao servidor.
 */

type Celula = CelulaAvulso;
// Mesmos rótulos da tela de Notas do app.
const CAMPOS = [
  { campo: "trabalho", rotulo: "Trabalho" },
  { campo: "teste", rotulo: "Teste" },
  { campo: "prova", rotulo: "Prova" },
] as const;

// Situação com as mesmas cores e nomes da tela de Notas do app.
const SITUACAO_STYLE: Record<string, string> = {
  Aprovado: "bg-green-100 text-green-700",
  "Prova final": "bg-amber-100 text-amber-800",
  "Em andamento": "bg-slate-100 text-slate-500",
};
type Aluno = AlunoAvulso;
type Comum = ComumAvulso;
type Rascunho = RascunhoAvulso;

const CHAVE_RASCUNHO = "classlink:boletim-avulso:v2";
const TURMA_PADRAO = "5º ano";

const entrada = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800";
const celula = "w-12 rounded border border-slate-300 px-1 py-1 text-center text-sm dark:border-slate-700 dark:bg-slate-800";

const alunoVazio = (qtdDisciplinas: number): Aluno => ({ nome: "", notas: Array.from({ length: qtdDisciplinas }, linhaVazia), observacoes: "" });

function lerRascunho(): Rascunho | null {
  try {
    const t = sessionStorage.getItem(CHAVE_RASCUNHO);
    if (!t) return null;
    const r = JSON.parse(t) as Rascunho;
    return Array.isArray(r.disciplinas) && Array.isArray(r.alunos) && r.alunos.length > 0 && r.comum ? r : null;
  } catch {
    return null;
  }
}

function gravarRascunho(r: Rascunho | null) {
  try {
    if (r) sessionStorage.setItem(CHAVE_RASCUNHO, JSON.stringify(r));
    else sessionStorage.removeItem(CHAVE_RASCUNHO);
  } catch {
    /* navegador sem armazenamento: segue sem rascunho */
  }
}

export default function BoletimAvulsoPage() {
  const user = useCurrentUser();
  const perfil = { role: user.role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) };
  if (!podeExportarBoletim(perfil)) {
    return <p className="text-sm text-slate-500">Somente a direção e a coordenação imprimem o boletim.</p>;
  }
  return <EditorAvulso />;
}

function EditorAvulso() {
  const [modelo, setModelo] = useState<ModeloBoletim | null>(null);
  const [inicial, setInicial] = useState<Rascunho | null>(null);
  const [r, setR] = useState<Rascunho | null>(null);
  const [atual, setAtual] = useState(0);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  /** Disciplinas cadastradas em Notas (as do boletim do app), na ordem do app. */
  const [doApp, setDoApp] = useState<string[]>([]);
  const [avisoArquivo, setAvisoArquivo] = useState<{ tipo: "ok" | "erro"; textos: string[] } | null>(null);
  const seletorArquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiJson<{ modelo: ModeloBoletim; ano: number; disciplinas: string[]; localData: string }>("/api/notas/boletim-avulso")
      .then((d) => {
        setModelo(d.modelo);
        const base: Rascunho = {
          ano: d.ano,
          disciplinas: d.disciplinas.slice(0, LIMITES.disciplinas),
          comum: {
            turma: TURMA_PADRAO,
            localData: d.localData,
            professor: "",
            coordenacao: d.modelo.coordenacao,
            responsavelPedagogico: d.modelo.responsavelPedagogico,
            aulasDadas: ["", "", ""],
          },
          alunos: [alunoVazio(Math.min(d.disciplinas.length, LIMITES.disciplinas))],
        };
        setInicial(base);
        setDoApp(d.disciplinas);
        // Rascunho de antes (nesta aba): disciplinas com os nomes e a ordem do app, notas iguais.
        const salvo = lerRascunho();
        if (salvo) {
          const { rascunho, avisos } = alinharRascunhoAoApp(salvo, d.disciplinas);
          setR(rascunho);
          if (avisos.length) setAvisoArquivo({ tipo: "ok", textos: avisos });
        } else setR(base);
      })
      .catch((err) => setErro(err instanceof Error ? err.message : "Não foi possível abrir o boletim avulso."));
  }, []);

  useEffect(() => {
    if (r) gravarRascunho(r);
  }, [r]);

  const boletins: BoletimAvulso[] = useMemo(
    () =>
      r
        ? r.alunos.map((a) => ({
            aluno: a.nome.trim(),
            turma: r.comum.turma,
            linhas: r.disciplinas.map((disciplina, i) => ({ disciplina: disciplina.trim(), trimestres: a.notas[i] ?? linhaVazia(), aprovadoProvaFinal: Boolean(a.aprovadoProvaFinal?.[i]) })),
            aulasDadas: r.comum.aulasDadas,
            observacoes: a.observacoes,
            localData: r.comum.localData,
            professor: r.comum.professor,
            coordenacao: r.comum.coordenacao,
            responsavelPedagogico: r.comum.responsavelPedagogico,
          }))
        : [],
    [r],
  );

  if (erro) return <p role="alert" className="text-sm text-red-600">{erro}</p>;
  if (!modelo || !r || !inicial) return <p className="text-sm text-slate-500">Carregando...</p>;

  const indice = Math.min(atual, r.alunos.length - 1);
  const a = r.alunos[indice];
  const b = boletins[indice];
  const calculadas = calcularLinhas(avulsoParaEditavel(b));
  const errosAtual = errosDoBoletimAvulso(b);
  const avisosAtual = avisosDoBoletimAvulso(b);
  // "PDF de todos": alunos em branco (ex.: "+ Próximo aluno" tocado sem querer) ficam de fora;
  // quem tem pendência aparece na lista abaixo dos botões, com atalho para corrigir.
  const preenchidos = boletins.map((x, i) => ({ x, i })).filter(({ i }) => !alunoEmBranco(r.alunos[i]));
  const emBranco = r.alunos.length - preenchidos.length;
  const pendencias = preenchidos.flatMap(({ x, i }) => {
    const e = errosDoBoletimAvulso(x);
    return e.length ? [{ i, nome: x.aluno || `Aluno ${i + 1} (sem nome)`, erro: e[0], mais: e.length - 1 }] : [];
  });
  const comAviso = preenchidos.filter(({ x }) => avisosDoBoletimAvulso(x).length > 0).map(({ x, i }) => ({ i, nome: x.aluno || `Aluno ${i + 1} (sem nome)` }));

  const mudar = (fn: (x: Rascunho) => Rascunho) => setR((v) => (v ? fn(v) : v));
  const mudarAluno = (fn: (x: Aluno) => Aluno) => mudar((x) => ({ ...x, alunos: x.alunos.map((al, i) => (i === indice ? fn(al) : al)) }));
  const mudarComum = (campo: keyof Comum, valor: Comum[keyof Comum]) => mudar((x) => ({ ...x, comum: { ...x.comum, [campo]: valor } }));

  function mudarCelula(d: number, t: number, campo: keyof Celula, valor: string) {
    mudarAluno((al) => ({
      ...al,
      notas: al.notas.map((linha, li) => (li !== d ? linha : linha.map((c, ti) => (ti !== t ? c : { ...c, [campo]: valor })))),
    }));
  }

  /** Média final abaixo de 6 com "Aprovado" lançado depois da prova final (igual ao app). */
  function aprovadoAposProvaFinal(d: number) {
    const m = calculadas[d]?.media;
    return Boolean(a.aprovadoProvaFinal?.[d]) && m !== null && m !== undefined && m < 6;
  }

  function lancarAprovado(d: number, aprovado: boolean) {
    const nome = r!.disciplinas[d];
    // Mesmas perguntas da tela de Notas do app.
    const pergunta = aprovado
      ? `Lançar ${nome} como APROVADO depois da prova final? A média final continua ${formatarNumero(calculadas[d]?.media ?? null)}.`
      : `Desfazer o "Aprovado" de ${nome}? A situação volta para "Prova final".`;
    if (!window.confirm(pergunta)) return;
    mudarAluno((x) => ({ ...x, aprovadoProvaFinal: r!.disciplinas.map((_, i) => (i === d ? aprovado : Boolean(x.aprovadoProvaFinal?.[i]))) }));
  }

  function removerDisciplina(d: number) {
    if (!window.confirm(`Tirar "${r!.disciplinas[d]}" do boletim de todos os alunos desta lista?`)) return;
    mudar((x) => ({
      ...x,
      disciplinas: x.disciplinas.filter((_, i) => i !== d),
      alunos: x.alunos.map((al) => ({ ...al, notas: al.notas.filter((_, i) => i !== d), aprovadoProvaFinal: al.aprovadoProvaFinal?.filter((_, i) => i !== d) })),
    }));
  }

  function novoAluno() {
    if (r!.alunos.length >= LIMITES.boletinsPorPdf) return;
    mudar((x) => ({ ...x, alunos: [...x.alunos, alunoVazio(x.disciplinas.length)] }));
    setAtual(r!.alunos.length);
    setAviso(null);
  }

  function removerAluno() {
    const nome = a.nome.trim() || `Aluno ${indice + 1}`;
    if (!window.confirm(`Apagar ${nome} desta lista? As notas digitadas dele serão perdidas.`)) return;
    mudar((x) => ({ ...x, alunos: x.alunos.length > 1 ? x.alunos.filter((_, i) => i !== indice) : [alunoVazio(x.disciplinas.length)] }));
    setAtual(Math.max(0, indice - 1));
  }

  function limparTudo() {
    if (!window.confirm("Apagar todos os alunos e notas digitados nesta tela? Isso não pode ser desfeito.")) return;
    gravarRascunho(null);
    setR(inicial);
    setAtual(0);
    setAviso(null);
  }

  function salvarLancamentos() {
    const arquivo = new File([rascunhoParaArquivo(r!)], nomeDoArquivoAvulso(r!), { type: "application/json" });
    salvarArquivo(arquivo);
    setAvisoArquivo({
      tipo: "ok",
      textos: [`Arquivo "${arquivo.name}" baixado com ${r!.alunos.length} aluno(s). Guarde-o no computador da escola: ele tem nomes e notas dos alunos.`],
    });
  }

  async function abrirLancamentos(arquivo: File | undefined) {
    if (!arquivo) return;
    if (arquivo.size > TAMANHO_MAXIMO_ARQUIVO) {
      setAvisoArquivo({ tipo: "erro", textos: ["Arquivo grande demais para um boletim avulso salvo por esta tela."] });
      return;
    }
    let texto: string;
    try {
      texto = await arquivo.text();
    } catch {
      setAvisoArquivo({ tipo: "erro", textos: ["Não foi possível ler o arquivo. Tente de novo."] });
      return;
    }
    const lidoBruto = lerArquivoAvulso(texto);
    if (!lidoBruto.ok) {
      setAvisoArquivo({ tipo: "erro", textos: [lidoBruto.erro] });
      return;
    }
    // Arquivo salvo antes da uniformização: disciplinas passam a ter o nome e a ordem do app.
    // As notas, faltas e "Aprovado na prova final" vão junto com cada disciplina, sem mudar.
    const alinhado = alinharRascunhoAoApp(lidoBruto.rascunho, doApp);
    const lido = { rascunho: alinhado.rascunho, avisos: [...lidoBruto.avisos, ...alinhado.avisos] };
    const temAlgo = r!.alunos.some((x) => !alunoEmBranco(x));
    if (temAlgo && !window.confirm("Abrir o arquivo substitui o que está digitado nesta tela agora. Continuar?")) return;
    // Campos comuns deixados em branco no arquivo (local e data, coordenação...) vêm do modelo da escola.
    const comum = { ...lido.rascunho.comum };
    for (const k of ["turma", "localData", "professor", "coordenacao", "responsavelPedagogico"] as const) if (!comum[k].trim()) comum[k] = inicial!.comum[k];
    setR({ ...lido.rascunho, comum });
    setAtual(0);
    setAviso(null);
    setAvisoArquivo({ tipo: "ok", textos: [`Arquivo "${arquivo.name}" aberto: ${lido.rascunho.alunos.length} aluno(s).`, ...lido.avisos] });
  }

  async function gerarPdf(lista: BoletimAvulso[]) {
    setAviso(null);
    setGerando(true);
    try {
      const nome = lista.length === 1 ? `boletim-${r!.ano}-${lista[0].aluno}.pdf` : `boletins-avulsos-${r!.ano}.pdf`;
      const arquivo = await obterPdf("/api/notas/boletim-avulso", nome, { method: "POST", body: JSON.stringify({ modelo, ano: r!.ano, boletins: lista }) });
      if (!abrirArquivo(arquivo)) salvarArquivo(arquivo);
    } catch (err) {
      setAviso(err instanceof PdfErro ? err.message : "Não foi possível gerar o PDF. Tente de novo.");
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-5">
      <Link href="/dashboard/notas" className="text-sm text-indigo-600 hover:underline">← Notas</Link>
      <div className="space-y-2">
        <h1 className="text-xl font-bold">Boletim avulso (aluno sem cadastro)</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Para alunos que não estão no app, como o 5º ano de saída. Digite o nome e as notas e gere o PDF no modelo da escola. O boletim sai igual ao dos alunos do app: mesmas disciplinas (as cadastradas em Notas), mesma ordem, mesmo cálculo e mesmo PDF. {REGRA_NOTA_TEXTO} Se só tiver a nota do trimestre, deixe trabalho, teste e prova em branco e digite na coluna &quot;Média&quot;. Média final é a média dos 3 trimestres: com 6 ou mais, aprovado; abaixo de 6, prova final. Depois do resultado, lance &quot;Aprovado&quot; na disciplina.
        </p>
        <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200">
          <strong>Nada é gravado no sistema</strong> e nenhum cadastro é criado. O que você digita fica só nesta aba do navegador
          (para não se perder se a página recarregar) e some ao fechar a aba ou ao tocar em &quot;Limpar tudo&quot;. Para continuar
          depois (por exemplo, após a prova final), use <strong>&quot;Salvar lançamentos em arquivo&quot;</strong>: o arquivo fica no seu
          computador e, ao abri-lo aqui, tudo volta para a tela.
        </p>
      </div>

      <section className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <button type="button" onClick={salvarLancamentos} className="rounded-md border border-emerald-600 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300">
          Salvar lançamentos em arquivo
        </button>
        <button type="button" onClick={() => seletorArquivo.current?.click()} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
          Abrir lançamentos salvos
        </button>
        <input
          ref={seletorArquivo}
          type="file"
          accept=".json,application/json"
          aria-label="Arquivo de lançamentos salvos"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void abrirLancamentos(f);
          }}
        />
        <span className="text-xs text-slate-500">O arquivo é lido só neste navegador; nada é enviado ao sistema.</span>
        {avisoArquivo && (
          <ul role={avisoArquivo.tipo === "erro" ? "alert" : "status"} className={`w-full space-y-0.5 text-sm ${avisoArquivo.tipo === "erro" ? "text-red-700 dark:text-red-400" : "text-emerald-800 dark:text-emerald-300"}`}>
            {avisoArquivo.textos.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        )}
      </section>

      <ModeloBoletimEditor modelo={modelo} onMudar={setModelo} />

      <section className="grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-2 dark:border-slate-800">
        <h2 className="font-semibold md:col-span-2">Dados iguais para todos os boletins desta lista</h2>
        <label className="block text-sm">
          Turma / série
          <input className={entrada} value={r.comum.turma} maxLength={80} onChange={(e) => mudarComum("turma", e.target.value)} />
        </label>
        <label className="block text-sm">
          Ano letivo
          <input
            className={entrada}
            inputMode="numeric"
            value={r.ano}
            maxLength={4}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ""));
              if (n) mudar((x) => ({ ...x, ano: n }));
            }}
          />
        </label>
        <label className="block text-sm md:col-span-2">
          Local e data
          <input className={entrada} value={r.comum.localData} maxLength={120} onChange={(e) => mudarComum("localData", e.target.value)} />
        </label>
        <label className="block text-sm">
          Professor(a)
          <input className={entrada} value={r.comum.professor} maxLength={120} onChange={(e) => mudarComum("professor", e.target.value)} />
        </label>
        <label className="block text-sm">
          Coordenação
          <input className={entrada} value={r.comum.coordenacao} maxLength={120} onChange={(e) => mudarComum("coordenacao", e.target.value)} />
        </label>
        <label className="block text-sm">
          Responsável pedagógico
          <input className={entrada} value={r.comum.responsavelPedagogico} maxLength={120} onChange={(e) => mudarComum("responsavelPedagogico", e.target.value)} />
        </label>
        <fieldset className="text-sm">
          <legend>Aulas dadas por trimestre (para a % de frequência)</legend>
          <div className="mt-1 flex gap-2">
            {r.comum.aulasDadas.map((v, i) => (
              <label key={i} className="text-xs text-slate-500">
                {i + 1}º
                <input
                  inputMode="numeric"
                  aria-label={`Aulas dadas no ${i + 1}º trimestre`}
                  className={`${celula} block`}
                  value={v}
                  maxLength={3}
                  onChange={(e) => mudarComum("aulasDadas", r.comum.aulasDadas.map((x, j) => (j === i ? e.target.value : x)))}
                />
              </label>
            ))}
          </div>
        </fieldset>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-end gap-3">
          {r.alunos.length > 1 && (
            <label className="text-sm">
              Aluno ({indice + 1} de {r.alunos.length})
              <select className={entrada} value={indice} onChange={(e) => setAtual(Number(e.target.value))}>
                {r.alunos.map((x, i) => (
                  <option key={i} value={i}>{x.nome.trim() || `Aluno ${i + 1} (sem nome)`}</option>
                ))}
              </select>
            </label>
          )}
          <label className="min-w-64 flex-1 text-sm">
            Nome completo do aluno
            <input
              className={entrada}
              value={a.nome}
              maxLength={120}
              placeholder="Digite o nome como deve sair no boletim"
              onChange={(e) => mudarAluno((x) => ({ ...x, nome: e.target.value }))}
            />
          </label>
          <button type="button" onClick={novoAluno} disabled={r.alunos.length >= LIMITES.boletinsPorPdf} className="rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:text-indigo-300">
            + Próximo aluno
          </button>
          <button type="button" onClick={removerAluno} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
            Apagar este aluno
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr className="bg-sky-700 text-white">
                <th rowSpan={2} className="bg-amber-400 px-2 py-1 text-left text-slate-900">Disciplina</th>
                {[1, 2, 3].map((t) => (
                  <th key={t} colSpan={5} className="border-l border-sky-500 px-2 py-1">{t}º Trimestre</th>
                ))}
                <th rowSpan={2} className="px-2 py-1">Média final</th>
                <th rowSpan={2} className="px-2 py-1">Situação</th>
                <th rowSpan={2} className="px-1 py-1"><span className="sr-only">Remover</span></th>
              </tr>
              <tr className="bg-sky-700 text-xs text-white">
                {[1, 2, 3].map((t) => (
                  <NotaFaltas key={t} />
                ))}
              </tr>
            </thead>
            <tbody>
              {r.disciplinas.map((disciplina, d) => (
                <tr key={d} className="border-b border-slate-200 dark:border-slate-800">
                  <td className="whitespace-nowrap px-2 py-1 font-medium">
                    {disciplina}
                    {doApp.length > 0 && !doApp.includes(disciplina) && <span className="block text-[10px] font-normal text-amber-700">não existe no app</span>}
                  </td>
                  {(a.notas[d] ?? linhaVazia()).map((c, t) => (
                    <Fragment key={t}>
                      {CAMPOS.map(({ campo }) => (
                        <td key={campo} className={`px-0.5 py-1 text-center ${campo === "trabalho" ? "border-l border-slate-200 dark:border-slate-800" : ""}`}>
                          <input
                            inputMode="decimal"
                            aria-label={`${disciplina}, ${t + 1}º trimestre, ${campo} (até ${NOTA_MAXIMA[campo]})`}
                            className={celula}
                            value={c[campo]}
                            maxLength={5}
                            placeholder="—"
                            onChange={(e) => mudarCelula(d, t, campo, e.target.value)}
                          />
                        </td>
                      ))}
                      <td className="px-0.5 py-1 text-center font-semibold text-sky-800 dark:text-sky-300">
                        {temPartesAvulso(c) ? (
                          formatarNumero(notaDoTrimestreAvulso(c))
                        ) : (
                          <input
                            inputMode="decimal"
                            aria-label={`${disciplina}, ${t + 1}º trimestre, nota do trimestre (sem trabalho/teste/prova, até 10)`}
                            title="Nota do trimestre direto (use quando não houver trabalho, teste e prova separados)"
                            className={`${celula} font-semibold text-sky-800 dark:text-sky-300`}
                            value={c.nota ?? ""}
                            maxLength={5}
                            placeholder="—"
                            onChange={(e) => mudarCelula(d, t, "nota", e.target.value)}
                          />
                        )}
                      </td>
                      <td className="px-0.5 py-1 text-center">
                        <input
                          inputMode="numeric"
                          aria-label={`${disciplina}, ${t + 1}º trimestre, faltas`}
                          className={celula}
                          value={c.faltas}
                          maxLength={3}
                          placeholder="—"
                          onChange={(e) => mudarCelula(d, t, "faltas", e.target.value)}
                        />
                      </td>
                    </Fragment>
                  ))}
                  <td className={`px-2 py-1 text-center font-semibold ${(calculadas[d]?.media ?? 10) < 6 ? "text-red-600" : ""}`}>
                    {formatarNumero(calculadas[d]?.media ?? null)}
                  </td>
                  <td className="px-2 py-1 text-center">
                    {calculadas[d] && (
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SITUACAO_STYLE[calculadas[d].situacao]}`}>{calculadas[d].situacao}</span>
                    )}
                    {aprovadoAposProvaFinal(d) && <span className="mt-0.5 block text-[10px] text-slate-500">após prova final</span>}
                    {(calculadas[d]?.situacao === "Prova final" || aprovadoAposProvaFinal(d)) && (
                      <button
                        type="button"
                        onClick={() => lancarAprovado(d, !a.aprovadoProvaFinal?.[d])}
                        className={`mt-1 block w-full whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium ${a.aprovadoProvaFinal?.[d] ? "border-slate-300 text-slate-600 hover:bg-slate-50" : "border-green-600 text-green-700 hover:bg-green-50"}`}
                      >
                        {a.aprovadoProvaFinal?.[d] ? "Desfazer" : "Lançar aprovado"}
                      </button>
                    )}
                  </td>
                  <td className="px-1 py-1 text-center">
                    {doApp.length > 0 && !doApp.includes(disciplina) && (
                      <button type="button" onClick={() => removerDisciplina(d)} aria-label={`Tirar ${disciplina} do boletim`} className="rounded px-2 text-slate-400 hover:bg-red-50 hover:text-red-600">
                        ×
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-slate-500">
          As disciplinas são as mesmas do boletim do app (cadastradas em Notas), na mesma ordem. Para incluir uma disciplina, adicione em Notas: ela passa a valer para todos os boletins.
        </p>

        <label className="block text-sm">
          Observações (opcional, sai no boletim deste aluno)
          <textarea rows={2} maxLength={LIMITES.observacoes} className={entrada} value={a.observacoes} onChange={(e) => mudarAluno((x) => ({ ...x, observacoes: e.target.value }))} />
        </label>
      </section>

      {errosAtual.length > 0 && (
        <ul role="alert" className="list-disc space-y-1 rounded-md bg-red-50 p-3 pl-6 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {errosAtual.slice(0, 8).map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {avisosAtual.length > 0 && (
        <div role="status" className="rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-medium">Lançamento incompleto (não impede o PDF; a nota desse trimestre sai em branco):</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {avisosAtual.slice(0, 8).map((e) => (
              <li key={e}>{e}</li>
            ))}
            {avisosAtual.length > 8 && <li>e mais {avisosAtual.length - 8}</li>}
          </ul>
        </div>
      )}
      {aviso && <p role="status" className="text-sm text-slate-700 dark:text-slate-300">{aviso}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={gerando || errosAtual.length > 0} onClick={() => gerarPdf([b])} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
          {gerando ? "Gerando PDF..." : `Gerar PDF de ${b.aluno || "este aluno"}`}
        </button>
        {r.alunos.length > 1 && (
          <button
            type="button"
            disabled={gerando || pendencias.length > 0 || preenchidos.length === 0}
            onClick={() => gerarPdf(preenchidos.map((p) => p.x))}
            className="rounded-md border border-indigo-600 px-4 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:text-indigo-300"
          >
            PDF de todos ({preenchidos.length} {preenchidos.length === 1 ? "aluno" : "alunos"})
          </button>
        )}
        <button type="button" onClick={limparTudo} className="ml-auto rounded-md px-3 py-2 text-sm text-red-700 hover:bg-red-50 dark:text-red-400">
          Limpar tudo
        </button>
      </div>
      {r.alunos.length > 1 && emBranco > 0 && (
        <p className="text-xs text-slate-500">
          {emBranco === 1 ? "1 aluno em branco fica" : `${emBranco} alunos em branco ficam`} de fora do PDF de todos.
        </p>
      )}
      {r.alunos.length > 1 && comAviso.length > 0 && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Com lançamento incompleto (sai no PDF com a nota em branco): {comAviso.map((c) => c.nome).join(", ")}.
        </p>
      )}
      {r.alunos.length > 1 && pendencias.length > 0 && (
        <div role="alert" className="space-y-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <p className="font-semibold">
            Para gerar o PDF de todos, corrija {pendencias.length === 1 ? "1 aluno" : `${pendencias.length} alunos`}:
          </p>
          <ul className="space-y-1">
            {pendencias.slice(0, 12).map((p) => (
              <li key={p.i} className="flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => setAtual(p.i)} className="rounded border border-amber-400 px-2 py-0.5 text-xs font-medium hover:bg-amber-100 dark:hover:bg-amber-900">
                  Ir para {p.nome}
                </button>
                <span>
                  {p.erro}
                  {p.mais > 0 ? ` (e mais ${p.mais})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function NotaFaltas() {
  return (
    <>
      {CAMPOS.map(({ campo, rotulo }) => (
        <th key={campo} className={`px-1 py-1 font-medium ${campo === "trabalho" ? "border-l border-sky-500" : ""}`}>
          {rotulo}
          <span className="block text-[10px] font-normal opacity-80">até {NOTA_MAXIMA[campo]}</span>
        </th>
      ))}
      <th className="px-1 py-1 font-semibold">
        Média
        <span className="block text-[10px] font-normal opacity-80">ou direto</span>
      </th>
      <th className="px-1 py-1 font-medium">Faltas</th>
    </>
  );
}
