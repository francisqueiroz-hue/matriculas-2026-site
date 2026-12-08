"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useCurrentUser } from "@/components/UserContext";
import { apiJson } from "@/lib/api-client";
import { podeEmitirHistorico } from "@/lib/equipe";
import { PdfErro, abrirArquivo, obterPdf, salvarArquivo } from "@/lib/pdf-client";
import {
  LIMITES_HISTORICO,
  ajustarColunas,
  nomeArquivoHistorico,
  pendenciasDoHistorico,
  vazios,
  type HistoricoAvulso,
  type ModeloHistorico,
} from "@/lib/historico-escolar";
import {
  TAMANHO_MAXIMO_ARQUIVO_HISTORICO,
  backupHistoricoParaArquivo,
  lerBackupHistorico,
  nomeDoBackupHistorico,
} from "@/lib/historico-avulso-arquivo";

const entrada = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800";
const celula = "w-16 rounded border border-slate-300 px-1 py-1 text-center text-sm dark:border-slate-700 dark:bg-slate-800";
const botaoSecundario = "rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800";

/**
 * Histórico escolar avulso: aluno sem cadastro no app (ex.: ex-aluno, 5º ano de saída), mesma
 * função do boletim avulso. Só direção e coordenação. Tudo é digitado e vai direto para o PDF:
 * nada é gravado no banco e nenhum cadastro é criado. Como no boletim avulso, o backup é um
 * arquivo .json baixado no computador da escola (também baixado ao gerar o PDF) e reaberto
 * aqui para visualizar, corrigir ou gerar o PDF de novo; ele não passa pelo servidor.
 */
export default function HistoricoAvulsoPage() {
  const user = useCurrentUser();
  const podeEditar = podeEmitirHistorico({ role: user.role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) });
  if (!podeEditar) {
    return <p className="text-sm text-slate-500">Somente a direção e a coordenação emitem o histórico escolar avulso.</p>;
  }
  return <FormularioAvulso />;
}

function FormularioAvulso() {
  const [modelo, setModelo] = useState<ModeloHistorico | null>(null);
  const [h, setH] = useState<HistoricoAvulso | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<"modelo" | "pdf" | null>(null);
  const [avisoArquivo, setAvisoArquivo] = useState<{ tipo: "ok" | "erro"; textos: string[] } | null>(null);
  const seletorArquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    apiJson<{ modelo: ModeloHistorico; historico: HistoricoAvulso }>("/api/historico/avulso")
      .then((d) => {
        setModelo(d.modelo);
        setH(d.historico);
      })
      .catch((err) => setErro(err instanceof Error ? err.message : "Não foi possível carregar o modelo do histórico."));
  }, []);

  const pendencias = useMemo(() => (h && modelo ? pendenciasDoHistorico(h, modelo) : []), [h, modelo]);

  if (erro) return <p role="alert" className="text-sm text-red-600">{erro}</p>;
  if (!modelo || !h) return <p className="text-sm text-slate-500">Carregando histórico avulso...</p>;

  function mudar(fn: (x: HistoricoAvulso) => HistoricoAvulso) {
    setH((x) => (x ? fn(x) : x));
  }
  const mudarAluno = (campo: keyof HistoricoAvulso["aluno"], valor: string) => mudar((x) => ({ ...x, aluno: { ...x.aluno, [campo]: valor } }));
  const mudarLinha = (campo: "cargaHoraria" | "frequencia" | "resultado", i: number, valor: string) =>
    mudar((x) => ({ ...x, [campo]: x[campo].map((v, j) => (j === i ? valor : v)) }));
  const mudarNota = (d: number, i: number, valor: string) =>
    mudar((x) => ({ ...x, disciplinas: x.disciplinas.map((dd, k) => (k !== d ? dd : { ...dd, notas: dd.notas.map((v, j) => (j === i ? valor : v)) })) }));

  async function salvarModelo() {
    setAviso(null);
    setOcupado("modelo");
    try {
      const d = await apiJson<{ modelo: ModeloHistorico }>("/api/historico/modelo", { method: "PUT", body: JSON.stringify(modelo) });
      setModelo(d.modelo);
      setAviso("Modelo salvo: os próximos históricos já saem assim.");
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "Não foi possível salvar o modelo.");
    } finally {
      setOcupado(null);
    }
  }

  function baixarBackup() {
    const arquivo = new File([backupHistoricoParaArquivo(modelo!, h!)], nomeDoBackupHistorico(h!), { type: "application/json" });
    salvarArquivo(arquivo);
    return arquivo.name;
  }

  function salvarBackup() {
    const nome = baixarBackup();
    setAvisoArquivo({
      tipo: "ok",
      textos: [`Backup "${nome}" baixado${h!.aluno.nome.trim() ? ` (${h!.aluno.nome.trim()})` : ""}. Guarde-o no computador da escola: ele tem identificação e notas do aluno. Para acessar depois, use "Abrir backup salvo" nesta tela.`],
    });
  }

  async function abrirBackup(arquivo: File | undefined) {
    if (!arquivo) return;
    if (arquivo.size > TAMANHO_MAXIMO_ARQUIVO_HISTORICO) {
      setAvisoArquivo({ tipo: "erro", textos: ["Arquivo grande demais para um backup de histórico avulso salvo por esta tela."] });
      return;
    }
    let texto: string;
    try {
      texto = await arquivo.text();
    } catch {
      setAvisoArquivo({ tipo: "erro", textos: ["Não foi possível ler o arquivo. Tente de novo."] });
      return;
    }
    const lido = lerBackupHistorico(texto);
    if (!lido.ok) {
      setAvisoArquivo({ tipo: "erro", textos: [lido.erro] });
      return;
    }
    const temAlgo = Boolean(h!.aluno.nome.trim() || h!.aluno.filiacao.trim() || h!.observacoes.trim());
    if (temAlgo && !window.confirm("Abrir o backup substitui o que está digitado nesta tela agora. Continuar?")) return;
    setModelo(lido.backup.modelo);
    setH(lido.backup.historico);
    const salvoEm = lido.backup.salvoEm ? new Date(lido.backup.salvoEm) : null;
    const quando = salvoEm && !Number.isNaN(salvoEm.getTime()) ? `, salvo em ${salvoEm.toLocaleString("pt-BR")}` : "";
    setAvisoArquivo({
      tipo: "ok",
      textos: [`Backup "${arquivo.name}" aberto${lido.backup.historico.aluno.nome.trim() ? `: ${lido.backup.historico.aluno.nome.trim()}` : ""}${quando}. Confira os dados e gere o PDF quando quiser.`],
    });
  }

  async function gerarPdf() {
    if (!h!.aluno.nome.trim()) {
      setAviso("Informe o nome do aluno.");
      return;
    }
    setAviso(null);
    setOcupado("pdf");
    try {
      const arquivo = await obterPdf("/api/historico/avulso", nomeArquivoHistorico(h!.aluno.nome), {
        method: "POST",
        body: JSON.stringify({ modelo, historico: h }),
      });
      if (!abrirArquivo(arquivo)) salvarArquivo(arquivo);
      const nomeBackup = baixarBackup();
      setAviso(`PDF gerado e backup "${nomeBackup}" baixado no computador. Nada foi gravado no app; para acessar depois, abra o backup nesta tela.`);
    } catch (err) {
      setAviso(err instanceof PdfErro || err instanceof Error ? err.message : "Não foi possível gerar o PDF. Tente de novo.");
    } finally {
      setOcupado(null);
    }
  }

  const linhasTexto = (v: string[]) => v.join("\n");
  const deTexto = (t: string, max: number) => t.split("\n").slice(0, max);
  const podeMaisAno = h.series.length < LIMITES_HISTORICO.series;

  return (
    <div className="max-w-5xl space-y-5">
      <Link href="/dashboard/historico" className="text-sm text-indigo-600 hover:underline">← Histórico escolar</Link>
      <div>
        <h1 className="text-xl font-bold">Histórico escolar avulso</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Para aluno sem cadastro no app (ex.: ex-aluno, 5º ano de saída). Preencha a identificação, as notas por ano e os estudos realizados e gere o PDF.
          Nada é gravado no sistema e nenhum cadastro é criado. Use <strong>X</strong> para componente cursado sem nota.
        </p>
        <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200">
          <strong>Backup como no boletim avulso:</strong> ao gerar o PDF, um arquivo de backup (.json) também é baixado no
          computador da escola. Se precisar acessar depois, use <strong>&quot;Abrir backup salvo&quot;</strong> aqui e tudo volta
          para a tela, para visualizar, corrigir ou gerar o PDF de novo. O backup não fica no sistema.
        </p>
      </div>

      <section className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <button type="button" onClick={salvarBackup} className="rounded-md border border-emerald-600 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300">
          Salvar backup em arquivo
        </button>
        <button type="button" onClick={() => seletorArquivo.current?.click()} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800">
          Abrir backup salvo
        </button>
        <input
          ref={seletorArquivo}
          type="file"
          accept=".json,application/json"
          aria-label="Arquivo de backup do histórico avulso"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            void abrirBackup(f);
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

      <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <summary className="cursor-pointer font-semibold">Modelo da escola (cabeçalho, assinaturas, componentes e anos)</summary>
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          <label className="block text-sm md:col-span-2">
            Cabeçalho: mantenedora, CNPJ, endereço, portaria (uma informação por linha, até {LIMITES_HISTORICO.linhasCabecalho})
            <textarea rows={6} className={entrada} value={linhasTexto(modelo.cabecalho)} onChange={(e) => setModelo({ ...modelo, cabecalho: deTexto(e.target.value, LIMITES_HISTORICO.linhasCabecalho) })} />
          </label>
          <label className="block text-sm">
            Título
            <input className={entrada} maxLength={120} value={modelo.titulo} onChange={(e) => setModelo({ ...modelo, titulo: e.target.value })} />
          </label>
          <label className="block text-sm">
            Cidade (para a data e os estudos)
            <input className={entrada} maxLength={80} value={modelo.cidade} onChange={(e) => setModelo({ ...modelo, cidade: e.target.value })} />
          </label>
          <label className="block text-sm">
            Nome da escola nos estudos realizados
            <input className={entrada} maxLength={120} value={modelo.estabelecimento} onChange={(e) => setModelo({ ...modelo, estabelecimento: e.target.value })} />
          </label>
          <span className="hidden md:block" />
          {modelo.assinantes.map((a, i) => (
            <fieldset key={i} className="space-y-2 rounded-md border border-slate-200 p-2 text-sm dark:border-slate-800">
              <legend className="px-1 font-medium">Assinatura {i + 1}</legend>
              {(["cargo", "nome", "registro"] as const).map((campo) => (
                <label key={campo} className="block">
                  {campo === "cargo" ? "Cargo" : campo === "nome" ? "Nome" : "Registro (ex.: Reg. 1234567)"}
                  <input
                    className={entrada}
                    maxLength={campo === "nome" ? 120 : 60}
                    value={a[campo]}
                    onChange={(e) => setModelo({ ...modelo, assinantes: modelo.assinantes.map((x, j) => (j === i ? { ...x, [campo]: e.target.value } : x)) })}
                  />
                </label>
              ))}
            </fieldset>
          ))}
          <label className="block text-sm">
            Componentes padrão (um por linha)
            <textarea rows={6} className={entrada} value={linhasTexto(modelo.disciplinas)} onChange={(e) => setModelo({ ...modelo, disciplinas: deTexto(e.target.value, LIMITES_HISTORICO.disciplinas) })} />
          </label>
          <label className="block text-sm">
            Anos padrão (um por linha)
            <textarea rows={6} className={entrada} value={linhasTexto(modelo.series)} onChange={(e) => setModelo({ ...modelo, series: deTexto(e.target.value, LIMITES_HISTORICO.series) })} />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">Componentes e anos padrão valem para históricos novos; neste histórico, ajuste na tabela abaixo.</p>
        <button type="button" onClick={salvarModelo} disabled={ocupado !== null} className="mt-3 rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:text-indigo-300">
          {ocupado === "modelo" ? "Salvando..." : "Salvar como padrão da escola"}
        </button>
      </details>

      <section className="grid gap-3 rounded-lg border border-slate-200 p-3 md:grid-cols-3 dark:border-slate-800">
        <h2 className="font-semibold md:col-span-3">Identificação do aluno</h2>
        <label className="block text-sm md:col-span-2">
          Nome completo
          <input className={entrada} maxLength={150} value={h.aluno.nome} onChange={(e) => mudarAluno("nome", e.target.value)} />
        </label>
        <label className="block text-sm">
          Código Censo INEP do aluno
          <input className={entrada} maxLength={20} value={h.aluno.codigoInep} onChange={(e) => mudarAluno("codigoInep", e.target.value)} />
        </label>
        <label className="block text-sm">
          Natural de (cidade/UF)
          <input className={entrada} maxLength={80} value={h.aluno.naturalidade} onChange={(e) => mudarAluno("naturalidade", e.target.value)} />
        </label>
        <label className="block text-sm">
          Nacionalidade
          <input className={entrada} maxLength={40} value={h.aluno.nacionalidade} onChange={(e) => mudarAluno("nacionalidade", e.target.value)} />
        </label>
        <label className="block text-sm">
          Data de nascimento
          <input className={entrada} inputMode="numeric" maxLength={10} placeholder="dd/mm/aaaa" value={h.aluno.nascimento} onChange={(e) => mudarAluno("nascimento", e.target.value)} />
        </label>
        <label className="block text-sm md:col-span-3">
          Filiação
          <input className={entrada} maxLength={300} value={h.aluno.filiacao} onChange={(e) => mudarAluno("filiacao", e.target.value)} />
        </label>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto font-semibold">Notas por ano</h2>
          <button type="button" className={botaoSecundario} disabled={!podeMaisAno} onClick={() => mudar((x) => ajustarColunas(x, [...x.series, `${x.series.length + 1}º ano`]))}>
            + Ano
          </button>
          <button type="button" className={botaoSecundario} disabled={h.series.length <= 1} onClick={() => mudar((x) => ajustarColunas(x, x.series.slice(0, -1)))}>
            − Último ano
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full border-collapse text-sm">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800">
                <th className="px-2 py-1 text-left">Componente</th>
                {h.series.map((s, i) => (
                  <th key={i} className="px-1 py-1">
                    <input
                      aria-label={`Nome da coluna ${i + 1}`}
                      className={`${celula} w-20 font-semibold`}
                      maxLength={20}
                      value={s}
                      onChange={(e) => mudar((x) => ({ ...x, series: x.series.map((v, j) => (j === i ? e.target.value : v)) }))}
                    />
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {h.disciplinas.map((d, di) => (
                <tr key={di} className="border-b border-slate-200 dark:border-slate-800">
                  <td className="px-1 py-1">
                    <input
                      aria-label={`Componente ${di + 1}`}
                      className={`${entrada} min-w-40`}
                      maxLength={80}
                      value={d.nome}
                      onChange={(e) => mudar((x) => ({ ...x, disciplinas: x.disciplinas.map((dd, k) => (k === di ? { ...dd, nome: e.target.value } : dd)) }))}
                    />
                  </td>
                  {d.notas.map((v, i) => (
                    <td key={i} className="px-1 py-1 text-center">
                      <input aria-label={`${d.nome}, ${h.series[i]}`} className={celula} maxLength={12} placeholder="—" value={v} onChange={(e) => mudarNota(di, i, e.target.value)} />
                    </td>
                  ))}
                  <td className="px-1">
                    <button type="button" aria-label={`Tirar ${d.nome}`} className="text-slate-400 hover:text-red-600" onClick={() => mudar((x) => ({ ...x, disciplinas: x.disciplinas.filter((_, k) => k !== di) }))}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
              {(
                [
                  ["cargaHoraria", "Carga horária anual"],
                  ["frequencia", "Média de frequência anual"],
                  ["resultado", "Resultado"],
                ] as const
              ).map(([campo, rotulo]) => (
                <tr key={campo} className="border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900">
                  <td className="px-2 py-1 font-semibold">{rotulo}</td>
                  {h[campo].map((v, i) => (
                    <td key={i} className="px-1 py-1 text-center">
                      <input
                        aria-label={`${rotulo}, ${h.series[i]}`}
                        className={`${celula} ${campo === "resultado" ? "w-24" : ""}`}
                        maxLength={campo === "resultado" ? 20 : 12}
                        placeholder="—"
                        value={v}
                        onChange={(e) => mudarLinha(campo, i, e.target.value)}
                      />
                    </td>
                  ))}
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button
          type="button"
          className={botaoSecundario}
          disabled={h.disciplinas.length >= LIMITES_HISTORICO.disciplinas}
          onClick={() => mudar((x) => ({ ...x, disciplinas: [...x.disciplinas, { nome: "Novo componente", notas: vazios(x.series.length) }] }))}
        >
          + Componente
        </button>
      </section>

      <section className="space-y-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <div>
          <h2 className="font-semibold">Estudos realizados</h2>
          <p className="text-xs text-slate-500">Uma linha por ano cursado, inclusive em outras escolas (nome e município).</p>
        </div>
        {h.estudos.map((e, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[6rem_5rem_1fr_10rem_auto]">
            {(
              [
                ["serie", "Série", 20],
                ["ano", "Ano", 9],
                ["estabelecimento", "Estabelecimento de ensino", 120],
                ["municipio", "Município", 80],
              ] as const
            ).map(([campo, rotulo, max]) => (
              <input
                key={campo}
                aria-label={`${rotulo}, linha ${i + 1}`}
                placeholder={rotulo}
                className={entrada}
                maxLength={max}
                value={e[campo]}
                onChange={(ev) => mudar((x) => ({ ...x, estudos: x.estudos.map((ee, k) => (k === i ? { ...ee, [campo]: ev.target.value } : ee)) }))}
              />
            ))}
            <button type="button" aria-label={`Tirar linha ${i + 1}`} className="text-slate-400 hover:text-red-600" onClick={() => mudar((x) => ({ ...x, estudos: x.estudos.filter((_, k) => k !== i) }))}>
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className={botaoSecundario}
          disabled={h.estudos.length >= LIMITES_HISTORICO.estudos}
          onClick={() => mudar((x) => ({ ...x, estudos: [...x.estudos, { serie: "", ano: "", estabelecimento: "", municipio: "" }] }))}
        >
          + Ano cursado
        </button>
      </section>

      <section className="grid gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
        <label className="block text-sm">
          Observações (opcional: transferência, adaptação, regime de progressão etc.)
          <textarea rows={3} maxLength={LIMITES_HISTORICO.observacoes} className={entrada} value={h.observacoes} onChange={(e) => mudar((x) => ({ ...x, observacoes: e.target.value }))} />
        </label>
        <label className="block text-sm">
          Local e data
          <input className={entrada} maxLength={120} value={h.localData} onChange={(e) => mudar((x) => ({ ...x, localData: e.target.value }))} />
        </label>
      </section>

      {pendencias.length > 0 && (
        <ul className="list-disc space-y-1 rounded-md bg-amber-50 p-3 pl-6 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          {pendencias.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {aviso && <p role="status" className="text-sm text-slate-700 dark:text-slate-300">{aviso}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={ocupado !== null} onClick={gerarPdf} className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
          {ocupado === "pdf" ? "Gerando PDF..." : "Gerar PDF"}
        </button>
        <span className="text-xs text-slate-500">Nada é gravado no app; o backup é baixado junto com o PDF.</span>
      </div>
    </div>
  );
}
