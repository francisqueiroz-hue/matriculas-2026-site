"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCurrentUser } from "@/components/UserContext";
import { RelatorioVisualizacao } from "@/components/RelatorioVisualizacao";
import { BaixarBoletimPdf } from "@/components/BaixarBoletimPdf";
import { apiFetch, apiJson } from "@/lib/api-client";
import { ehCoordenacao, ehDirecao, perfilAcessoDe } from "@/lib/equipe";
import {
  CAMPOS_EXPERIENCIA,
  CODIGO_TEXTO_IGUAL_CONFIRMAVEL,
  LIMITES_RELATORIO,
  ROTULO_SEMESTRE,
  SEMESTRES,
  anoAtualNaEscola,
  anoAnterior,
  anosDoSeletorRelatorio,
  conteudoInicial,
  nomeArquivoRelatorio,
  pendenciasParaLiberar,
  semestreAtualNaEscola,
  type ConteudoRelatorio,
  type RelatorioSalvo,
  type Semestre,
} from "@/lib/relatorio-infantil";
import {
  ErroImportacao,
  MIME_DOCX,
  aplicarImportacao,
  lerRelatorioDocx,
  nomeConfere,
  problemaNoArquivo,
  resumoImportacao,
} from "@/lib/relatorio-docx";

type Situacao = "SEM_RELATORIO" | "RASCUNHO" | "LIBERADO";

interface AlunoLista {
  id: string;
  name: string;
  turma: string | null;
  professoras?: string[];
  situacao?: Situacao;
}

interface RespostaRelatorios {
  papel: "ESCOLA" | "FAMILIA";
  aluno: { id: string; name: string; turma: string | null };
  relatorios: RelatorioSalvo[];
}

const SITUACAO: Record<Situacao, { rotulo: string; classe: string }> = {
  SEM_RELATORIO: { rotulo: "Sem relatório", classe: "bg-slate-100 text-slate-600" },
  RASCUNHO: { rotulo: "Rascunho, não liberado", classe: "bg-amber-100 text-amber-800" },
  LIBERADO: { rotulo: "Liberado à família", classe: "bg-emerald-100 text-emerald-800" },
};

const CAMPO_TEXTO =
  "mt-1 w-full rounded-md border border-slate-300 px-2 py-2 text-sm dark:border-slate-700 dark:bg-slate-800";

export default function RelatorioPage() {
  return (
    <Suspense fallback={<p className="text-sm text-slate-500">Carregando...</p>}>
      <RelatorioConteudo />
    </Suspense>
  );
}

/**
 * Relatório individual da Educação Infantil (modelo da escola). A professora digita o rascunho
 * dos alunos da turma, um por vez; a direção e a coordenação corrigem, liberam para a família e
 * baixam o PDF para imprimir. A família lê e baixa o PDF só do próprio filho, depois de liberado.
 */
function RelatorioConteudo() {
  const user = useCurrentUser();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const alunoParam = params.get("aluno");
  const familia = user.role === "GUARDIAN";
  const perfil = perfilAcessoDe(user);
  const gestao = ehDirecao(perfil) || ehCoordenacao(perfil);
  const professora = user.role === "STAFF" && !user.isCoordenacao && user.funcao !== "AUXILIAR";
  const escola = gestao || professora;
  const [ano, setAno] = useState(() => anoAtualNaEscola());
  const [semestre, setSemestre] = useState<Semestre>(() => semestreAtualNaEscola());
  // Ano seguinte já abre no 1º semestre, pronto para lançar; ano anterior (só aparece se
  // houver relatório lançado nele, e a escola pode completar/editar) abre no 2º semestre; ano
  // atual, no semestre corrente da escola.
  const trocarAno = (novoAno: number) => {
    setAno(novoAno);
    setSemestre(novoAno > anoAtualNaEscola() ? 1 : novoAno < anoAtualNaEscola() ? 2 : semestreAtualNaEscola());
  };
  const [alunos, setAlunos] = useState<AlunoLista[] | null>(null);
  const [anosComRelatorio, setAnosComRelatorio] = useState<number[]>([]);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [turma, setTurma] = useState("");

  const carregarLista = useCallback(() => {
    if (!familia && !escola) return;
    apiJson<{ alunos: AlunoLista[]; anosComRelatorio?: number[] }>(escola ? `/api/relatorio?ano=${ano}&semestre=${semestre}` : "/api/relatorio")
      .then((d) => {
        setAlunos(d.alunos);
        if (d.anosComRelatorio) setAnosComRelatorio(d.anosComRelatorio);
      })
      .catch((e) => setErroLista(e instanceof Error ? e.message : "Não foi possível carregar os alunos"));
  }, [familia, escola, ano, semestre]);
  useEffect(carregarLista, [carregarLista]);

  const turmas = useMemo(() => [...new Set((alunos ?? []).map((a) => a.turma ?? "Sem turma"))].sort(), [alunos]);
  const doAlunoParam = alunos?.find((a) => a.id === alunoParam);
  const turmaAtual = turma || (doAlunoParam ? (doAlunoParam.turma ?? "Sem turma") : "");
  const daTurma = (alunos ?? []).filter((a) => (a.turma ?? "Sem turma") === turmaAtual);
  const abrir = (id: string) => router.replace(`${pathname}?aluno=${id}`, { scroll: false });

  if (!familia && !escola) {
    return (
      <p className="text-sm text-slate-500">
        O relatório individual é escrito pela professora da turma, lançado pela direção e pela coordenação e lido só pela família do aluno.
      </p>
    );
  }

  const selecionado = familia ? (alunoParam ?? (alunos?.length === 1 ? alunos[0].id : null)) : alunoParam;
  const alunoSelecionado = alunos?.find((a) => a.id === selecionado) ?? null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">Relatório individual</h1>
        <p className="mt-1 text-sm text-slate-500">
          {familia
            ? "O relatório do desenvolvimento do seu filho na Educação Infantil, por semestre. Só a família do aluno tem acesso."
            : gestao
              ? "Educação Infantil. Revise o rascunho da professora, um aluno por vez, e libere para a família quando estiver pronto. A família só vê depois de liberado."
              : "Educação Infantil. Digite o rascunho do relatório de cada aluno da sua turma, um por vez. A direção ou a coordenação revisa e libera para a família."}
        </p>
      </div>

      {erroLista && (
        <p role="alert" className="text-sm text-red-600">
          {erroLista}
        </p>
      )}

      {escola && (
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-sm">
            <span className="text-slate-500">Ano</span>
            <select value={ano} onChange={(e) => trocarAno(Number(e.target.value))} className={CAMPO_TEXTO}>
              {anosDoSeletorRelatorio(anosComRelatorio).map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            <span className="text-slate-500">Semestre</span>
            <select value={semestre} onChange={(e) => setSemestre(Number(e.target.value) as Semestre)} className={CAMPO_TEXTO}>
              {SEMESTRES.map((s) => (
                <option key={s} value={s}>
                  {ROTULO_SEMESTRE[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="text-slate-500">Turma (Educação Infantil)</span>
            <select value={turmaAtual} onChange={(e) => setTurma(e.target.value)} className={CAMPO_TEXTO}>
              <option value="">Escolha a turma</option>
              {turmas.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {escola && alunos && alunos.length === 0 && <p className="text-sm text-slate-500">{professora ? "Nenhum aluno da Educação Infantil nas suas turmas." : "Nenhum aluno da Educação Infantil cadastrado."}</p>}

      {escola && turmaAtual && (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-700">
          {daTurma.map((a) => {
            const s = SITUACAO[a.situacao ?? "SEM_RELATORIO"];
            return (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => abrir(a.id)}
                  aria-current={a.id === selecionado}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm ${a.id === selecionado ? "bg-indigo-50 font-medium dark:bg-indigo-950" : "hover:bg-slate-50 dark:hover:bg-slate-800"}`}
                >
                  <span>{a.name}</span>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${s.classe}`}>{s.rotulo}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {familia && alunos && alunos.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Escolha o filho">
          {alunos.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={f.id === selecionado}
              onClick={() => abrir(f.id)}
              className={`rounded-full border px-3 py-1.5 text-sm ${f.id === selecionado ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300"}`}
            >
              {f.name}
            </button>
          ))}
        </div>
      )}
      {familia && alunos?.length === 0 && (
        <p className="text-sm text-slate-500">O relatório individual é da Educação Infantil. Para o Fundamental I, veja o Boletim.</p>
      )}

      {selecionado && familia && <RelatoriosDaFamilia key={selecionado} alunoId={selecionado} />}
      {selecionado && escola && (
        <EditorRelatorio
          key={`${selecionado}-${ano}-${semestre}`}
          alunoId={selecionado}
          ano={ano}
          semestre={semestre}
          professora={(alunoSelecionado?.professoras ?? []).join(" e ")}
          gestao={gestao}
          onMudou={carregarLista}
        />
      )}
    </div>
  );
}

function RelatoriosDaFamilia({ alunoId }: { alunoId: string }) {
  const [dados, setDados] = useState<RespostaRelatorios | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    apiJson<RespostaRelatorios>(`/api/alunos/${alunoId}/relatorio`)
      .then(setDados)
      .catch((e) => setErro(e instanceof Error ? e.message : "Não foi possível carregar o relatório"));
  }, [alunoId]);

  if (erro)
    return (
      <p role="alert" className="text-sm text-red-600">
        {erro}
      </p>
    );
  if (!dados) return <p className="text-sm text-slate-500">Carregando relatório...</p>;
  if (dados.relatorios.length === 0) return <p className="text-sm text-slate-500">A escola ainda não liberou nenhum relatório.</p>;

  return (
    <div className="space-y-6">
      {dados.relatorios.map((r) => (
        <section key={`${r.ano}-${r.semestre}`} className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {ROTULO_SEMESTRE[r.semestre]} de {r.ano}
            </h2>
            <BaixarBoletimPdf
              url={`/api/alunos/${alunoId}/relatorio/pdf?ano=${r.ano}&semestre=${r.semestre}`}
              nomeArquivo={nomeArquivoRelatorio(dados.aluno.name, r.ano, r.semestre)}
              rotulo="Baixar PDF"
            />
          </div>
          <RelatorioVisualizacao nomeAluno={dados.aluno.name} ano={r.ano} semestre={r.semestre} conteudo={r.conteudo} />
        </section>
      ))}
    </div>
  );
}

function EditorRelatorio({
  alunoId,
  ano,
  semestre,
  professora,
  gestao,
  onMudou,
}: {
  alunoId: string;
  ano: number;
  semestre: Semestre;
  professora: string;
  gestao: boolean;
  onMudou: () => void;
}) {
  const [dados, setDados] = useState<RespostaRelatorios | null>(null);
  const [erroCarga, setErroCarga] = useState<string | null>(null);
  const [conteudo, setConteudo] = useState<ConteudoRelatorio | null>(null);
  const [alterado, setAlterado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [verComoFamilia, setVerComoFamilia] = useState(false);
  const [importacao, setImportacao] = useState<{ arquivo: string; resumo: string; avisos: string[] } | null>(null);
  const seletorArquivo = useRef<HTMLInputElement>(null);

  const carregar = useCallback(() => {
    apiJson<RespostaRelatorios>(`/api/alunos/${alunoId}/relatorio`)
      .then((d) => {
        setDados(d);
        const salvo = d.relatorios.find((r) => r.ano === ano && r.semestre === semestre);
        setConteudo(salvo ? salvo.conteudo : conteudoInicial(d.aluno, professora));
        setAlterado(false);
      })
      .catch((e) => setErroCarga(e instanceof Error ? e.message : "Não foi possível carregar o relatório"));
  }, [alunoId, ano, semestre, professora]);
  useEffect(carregar, [carregar]);

  // Aviso do navegador ao sair com texto não salvo.
  useEffect(() => {
    if (!alterado) return;
    const antes = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", antes);
    return () => window.removeEventListener("beforeunload", antes);
  }, [alterado]);

  if (erroCarga)
    return (
      <p role="alert" className="text-sm text-red-600">
        {erroCarga}
      </p>
    );
  if (!dados || !conteudo) return <p className="text-sm text-slate-500">Carregando relatório...</p>;

  const salvo = dados.relatorios.find((r) => r.ano === ano && r.semestre === semestre) ?? null;
  const liberado = Boolean(salvo?.liberadoEm);
  const faltas = pendenciasParaLiberar(conteudo);
  // Ano anterior com relatório lançado continua editável pela escola (completar informação
  // que faltou, liberar/recolher e baixar), mas sem acesso da família. Como nos demais anos,
  // relatório já liberado só a direção e a coordenação corrigem.
  const ehAnoAnterior = anoAnterior(ano);
  const somenteLeitura = liberado && !gestao;

  const mudar = (parcial: Partial<ConteudoRelatorio>) => {
    setConteudo({ ...conteudo, ...parcial });
    setAlterado(true);
    setAviso(null);
  };
  /**
   * Importa o .docx escolhido no computador ou no celular: lê no próprio aparelho, confere o
   * nome e o semestre e preenche a tela. Nada é gravado até clicar em Salvar.
   */
  async function importarArquivo(arquivo: File) {
    setErro(null);
    setAviso(null);
    setImportacao(null);
    const problema = problemaNoArquivo(arquivo);
    if (problema) {
      setErro(problema);
      return;
    }
    let lido;
    try {
      lido = lerRelatorioDocx(new Uint8Array(await arquivo.arrayBuffer()), ano);
    } catch (e) {
      setErro(e instanceof ErroImportacao ? e.message : "Não foi possível ler o arquivo. Confira se é um documento do Word (.docx).");
      return;
    }
    const nomeAluno = dados!.aluno.name;
    if (lido.semestre && lido.semestre !== semestre) {
      setErro(
        `O arquivo é do ${ROTULO_SEMESTRE[lido.semestre]}, e a tela está no ${ROTULO_SEMESTRE[semestre]}. Troque o semestre lá em cima e importe de novo.`,
      );
      return;
    }
    if (!lido.nome) {
      if (!window.confirm(`O arquivo não traz o nome do aluno. Importar mesmo assim para ${nomeAluno}?`)) return;
    } else if (!nomeConfere(lido.nome, nomeAluno)) {
      if (!window.confirm(`O nome no arquivo é "${lido.nome}", e o relatório aberto é de ${nomeAluno}. É a mesma criança? Importar mesmo assim?`)) return;
    }
    if ((salvo || alterado) && !window.confirm("Substituir o texto da tela pelo do arquivo? Nada é gravado até você clicar em Salvar.")) return;
    setConteudo(aplicarImportacao(conteudo!, lido.conteudo));
    setAlterado(true);
    setImportacao({ arquivo: arquivo.name, resumo: resumoImportacao(lido), avisos: lido.avisos });
  }

  const mudarCampo = (chave: keyof ConteudoRelatorio["campos"], valor: string) => mudar({ campos: { ...conteudo.campos, [chave]: valor } });

  async function enviar(metodo: "PUT" | "PATCH" | "DELETE", corpo?: unknown, qs = "") {
    setErro(null);
    setAviso(null);
    setOcupado(true);
    try {
      const resp = await apiFetch(`/api/alunos/${alunoId}/relatorio${qs}`, {
        method: metodo,
        ...(corpo !== undefined && { body: JSON.stringify(corpo) }),
      });
      const json = (await resp.json().catch(() => ({}))) as { error?: string; codigo?: string; familiaAvisada?: boolean };
      // Só a direção recebe este código: pode confirmar e gravar texto igual ao de outro aluno.
      if (resp.status === 409 && json.codigo === CODIGO_TEXTO_IGUAL_CONFIRMAVEL && metodo === "PUT" && corpo && typeof corpo === "object") {
        if (!window.confirm(`${json.error}\n\nO relatório deveria ser individual. Só a direção pode gravar texto igual.`)) return null;
        return await enviar(metodo, { ...(corpo as object), confirmarTextoIgual: true }, qs);
      }
      if (!resp.ok) throw new Error(json.error ?? "Não foi possível concluir. Tente de novo.");
      return json;
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível concluir. Tente de novo.");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function salvar() {
    const r = await enviar("PUT", { ano, semestre, conteudo });
    if (!r) return;
    setImportacao(null);
    setAviso(
      ehAnoAnterior
        ? "Relatório do ano anterior salvo pela escola. A família não tem acesso a este ano."
        : liberado
          ? "Correção salva. A família já vê a versão nova."
          : gestao
            ? "Relatório salvo. Ainda não está visível para a família."
            : "Rascunho salvo. A direção ou a coordenação revisa e libera para a família.",
    );
    carregar();
    onMudou();
  }

  async function liberar() {
    if (alterado) {
      setErro("Salve as alterações antes de liberar.");
      return;
    }
    const confirmacao = ehAnoAnterior
      ? `Liberar o relatório de ${dados!.aluno.name} (${ROTULO_SEMESTRE[semestre]} de ${ano}) no cadastro da escola? A família não tem acesso ao ano anterior.`
      : `Liberar o relatório de ${dados!.aluno.name} (${ROTULO_SEMESTRE[semestre]} de ${ano}) para a família?`;
    if (!window.confirm(confirmacao)) return;
    const r = await enviar("PATCH", { ano, semestre, acao: "LIBERAR" });
    if (!r) return;
    setAviso(
      ehAnoAnterior
        ? "Relatório do ano anterior liberado no cadastro da escola. A família não tem acesso a este ano."
        : r.familiaAvisada
          ? "Relatório liberado. A família foi avisada no app."
          : "Relatório liberado para a família.",
    );
    carregar();
    onMudou();
  }

  async function recolher() {
    const confirmacao = ehAnoAnterior
      ? "Recolher o relatório do ano anterior? A família já não tem acesso a este ano."
      : "Recolher o relatório? A família deixa de ver e de baixar até você liberar de novo.";
    if (!window.confirm(confirmacao)) return;
    const r = await enviar("PATCH", { ano, semestre, acao: "RECOLHER" });
    if (!r) return;
    setAviso(
      ehAnoAnterior
        ? "Relatório do ano anterior recolhido. A família não tem acesso a este ano."
        : "Relatório recolhido. A família não vê mais até você liberar de novo.",
    );
    carregar();
    onMudou();
  }

  async function apagar() {
    if (!window.confirm("Apagar este relatório lançado (ainda não liberado)?")) return;
    const r = await enviar("DELETE", undefined, `?ano=${ano}&semestre=${semestre}`);
    if (!r) return;
    setAviso("Relatório apagado.");
    carregar();
    onMudou();
  }

  const area = (rotulo: string, valor: string, onChange: (v: string) => void, max: number, linhas = 6, dica?: string) => (
    <label className="block text-sm">
      <span className="font-medium">{rotulo}</span>
      {dica && <span className="ml-1 text-xs text-slate-500">{dica}</span>}
      <textarea value={valor} onChange={(e) => onChange(e.target.value)} maxLength={max} rows={linhas} readOnly={somenteLeitura} className={`${CAMPO_TEXTO} read-only:bg-slate-50`} />
      <span className="block text-right text-[11px] text-slate-400">
        {valor.length}/{max}
      </span>
    </label>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {dados.aluno.name}
          {dados.aluno.turma && <span className="ml-2 text-sm font-normal text-slate-500">{dados.aluno.turma}</span>}
        </h2>
        <span className={`rounded-full px-2 py-0.5 text-xs ${SITUACAO[!salvo ? "SEM_RELATORIO" : liberado ? "LIBERADO" : "RASCUNHO"].classe}`}>
          {SITUACAO[!salvo ? "SEM_RELATORIO" : liberado ? "LIBERADO" : "RASCUNHO"].rotulo}
        </span>
      </div>
      <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-100">
        {ehAnoAnterior && (
          <>
            <strong className="mb-1 block">Ano anterior: a escola pode visualizar, completar, editar{gestao ? " e baixar o PDF" : ""}.</strong>
            A família não tem mais acesso ao relatório de {ano}, mesmo com o aluno matriculado.
            {!salvo && <span className="mt-1 block">Não há relatório lançado neste semestre; a escola pode lançar a informação que faltou.</span>}
          </>
        )}
        {somenteLeitura && (
          <strong className="mb-1 block">Liberado para a família: correções agora só pela direção ou pela coordenação.</strong>
        )}
        Lançamento individual: este relatório é só de {dados.aluno.name}. Não há lançamento em grupo, e um texto igual ao de outro
        aluno no mesmo semestre é recusado{gestao ? " (só a direção pode gravar mesmo assim, confirmando)" : ""}.
        {salvo && (
          <span className="mt-1 block text-xs">
            Lançado por {salvo.lancadoPorNome}
            {salvo.liberadoEm && ` · liberado por ${salvo.liberadoPorNome ?? "escola"} em ${new Date(salvo.liberadoEm).toLocaleDateString("pt-BR")}`}
          </span>
        )}
      </p>

      {aviso && (
        <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
          {aviso}
        </p>
      )}
      {erro && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">
          {erro}
        </p>
      )}

      {!somenteLeitura && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={seletorArquivo}
            type="file"
            accept={`.docx,${MIME_DOCX}`}
            className="sr-only"
            tabIndex={-1}
            aria-label="Arquivo do relatório no Word (.docx)"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void importarArquivo(f);
            }}
          />
          <button
            type="button"
            onClick={() => seletorArquivo.current?.click()}
            disabled={ocupado}
            className="inline-flex min-h-11 items-center gap-2 rounded-md border border-indigo-300 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-700 dark:bg-indigo-950 dark:text-indigo-200"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
            Importar arquivo do Word (.docx)
          </button>
          <span className="text-xs text-slate-500">Preenche a tela com o relatório no modelo da escola. Você confere e salva.</span>
        </div>
      )}

      {importacao && (
        <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
          <strong className="block">Arquivo &quot;{importacao.arquivo}&quot; importado. Ainda não foi salvo.</strong>
          <span className="block">{importacao.resumo} Confira o texto abaixo e clique em {liberado ? "Salvar correção" : gestao ? "Salvar" : "Salvar rascunho"}.</span>
          {!liberado && <span className="block">Ao salvar, entra como rascunho: a família só vê depois que a direção ou a coordenação liberar.</span>}
          {importacao.avisos.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {importacao.avisos.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <fieldset className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-700">
        <legend className="px-1 text-sm font-semibold">Cabeçalho</legend>
        <div className="text-sm sm:col-span-2">
          <span className="font-medium">Título</span>
          <div className="mt-1 flex gap-4">
            {(["ALUNA", "ALUNO"] as const).map((t) => (
              <label key={t} className="flex items-center gap-1">
                <input type="radio" name="tratamento" checked={conteudo.tratamento === t} disabled={somenteLeitura} onChange={() => mudar({ tratamento: t })} />
                Relatório individual {t === "ALUNA" ? "da aluna" : "do aluno"}
              </label>
            ))}
          </div>
        </div>
        {(
          [
            ["escola", "Escola"],
            ["professora", "Professor(a)"],
            ["serie", "Série"],
            ["turno", "Turno"],
          ] as const
        ).map(([campo, rotulo]) => (
          <label key={campo} className="text-sm">
            <span className="font-medium">{rotulo}</span>
            <input
              value={conteudo[campo]}
              readOnly={somenteLeitura}
              onChange={(e) => mudar({ [campo]: e.target.value })}
              maxLength={campo === "turno" ? 40 : LIMITES_RELATORIO.cabecalho}
              list={campo === "turno" ? "turnos" : undefined}
              className={CAMPO_TEXTO}
            />
          </label>
        ))}
        <datalist id="turnos">
          <option value="MANHÃ" />
          <option value="TARDE" />
          <option value="INTEGRAL" />
        </datalist>
        <p className="text-xs text-slate-500 sm:col-span-2">
          Período avaliativo: {ROTULO_SEMESTRE[semestre]} de {ano} (escolhido acima).
        </p>
        <div className="sm:col-span-2">{area("Eixos estruturantes avaliados", conteudo.eixos, (v) => mudar({ eixos: v }), LIMITES_RELATORIO.eixos, 2)}</div>
      </fieldset>

      {area("Apresentação", conteudo.introducao, (v) => mudar({ introducao: v }), LIMITES_RELATORIO.introducao, 4)}
      {CAMPOS_EXPERIENCIA.map(({ chave, titulo }) => (
        <div key={chave}>{area(`Campo de Experiência: ${titulo}`, conteudo.campos[chave], (v) => mudarCampo(chave, v), LIMITES_RELATORIO.campo)}</div>
      ))}
      {area("Considerações finais", conteudo.consideracoes, (v) => mudar({ consideracoes: v }), LIMITES_RELATORIO.consideracoes, 10, "(um parágrafo por linha)")}
      {area("Assinatura", conteudo.assinatura, (v) => mudar({ assinatura: v }), LIMITES_RELATORIO.assinatura, 2, '(ex.: "Com carinho," e o nome da professora)')}

      {faltas.length > 0 && !somenteLeitura && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {ehAnoAnterior ? "Para concluir o relatório do ano anterior, falta preencher: " : "Para liberar à família, falta preencher: "}
          {faltas.join("; ")}.
        </p>
      )}

      <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-slate-200 bg-white/95 py-3 dark:border-slate-700 dark:bg-slate-900/95">
        {!somenteLeitura && (
          <button
            type="button"
            onClick={salvar}
            disabled={ocupado || !alterado}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {ocupado ? "Salvando..." : liberado ? "Salvar correção" : gestao ? "Salvar" : "Salvar rascunho"}
          </button>
        )}
        {gestao && salvo && !liberado && (
          <button
            type="button"
            onClick={liberar}
            disabled={ocupado || alterado || faltas.length > 0}
            className="rounded-md border border-emerald-600 px-4 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:text-emerald-300"
          >
            Liberar para a família
          </button>
        )}
        {gestao && liberado && (
          <button type="button" onClick={recolher} disabled={ocupado} className="rounded-md border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-50">
            Recolher
          </button>
        )}
        {gestao && salvo && !liberado && (
          <button type="button" onClick={apagar} disabled={ocupado} className="rounded-md px-3 py-2 text-sm text-red-600 hover:underline disabled:opacity-50">
            Apagar
          </button>
        )}
        {gestao && salvo && !alterado && (
          <BaixarBoletimPdf
            url={`/api/alunos/${alunoId}/relatorio/pdf?ano=${ano}&semestre=${semestre}`}
            nomeArquivo={nomeArquivoRelatorio(dados.aluno.name, ano, semestre)}
            rotulo="PDF para imprimir"
          />
        )}
        <button type="button" onClick={() => setVerComoFamilia((v) => !v)} className="ml-auto rounded-md px-3 py-2 text-sm text-indigo-700 hover:underline dark:text-indigo-300">
          {verComoFamilia ? "Fechar prévia" : "Ver como a família vai ver"}
        </button>
      </div>

      {verComoFamilia && <RelatorioVisualizacao nomeAluno={dados.aluno.name} ano={ano} semestre={semestre} conteudo={conteudo} />}
    </div>
  );
}
