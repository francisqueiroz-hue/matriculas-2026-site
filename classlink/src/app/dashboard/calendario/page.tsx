"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import { apiJson } from "@/lib/api-client";
import {
  ANO_CALENDARIO_PADRAO,
  ANOS_CALENDARIO,
  COR_TIPO_CALENDARIO,
  ENDERECO_CALENDARIO,
  NOMES_MESES,
  OBSERVACAO_CALENDARIO,
  ROTULO_TIPO_CALENDARIO,
  SUBTITULO_CALENDARIO,
  TEXTO_BRANCO_TIPO,
  TIPOS_EVENTO_CALENDARIO,
  TITULO_CALENDARIO,
  contaLetivoPadrao,
  eventosDoMes,
  rotuloDiasEvento,
  semanasDoMes,
  tipoDoDia,
  type EventoCalendario,
  type TipoEventoCalendario,
} from "@/lib/calendario-2027";

/**
 * Calendário escolar do ano (Educação Infantil e Fundamental I), no modelo do calendário
 * impresso da escola: grade dos 12 meses com os dias pintados por tipo, principais datas de
 * cada mês, legenda e dias letivos. Equipe e famílias visualizam e imprimem (botão
 * Imprimir/PDF, A4); direção e coordenação editam as datas aqui mesmo — os dias letivos são
 * recalculados a cada mudança.
 */

interface CalendarioTela {
  ano: number;
  inicioLetivo: string;
  fimLetivo: string;
  eventos: EventoCalendario[];
  diasLetivosPorMes: number[];
  totalDiasLetivos: number;
}

interface FormEvento {
  id: string | null;
  inicio: string;
  fim: string;
  descricao: string;
  tipo: TipoEventoCalendario;
  contaLetivo: boolean;
}

const AZUL_ESCOLA = "#14365e";
const CAMPO =
  "w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";
const DIAS_SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

export default function CalendarioPage() {
  const [ano, setAno] = useState(ANO_CALENDARIO_PADRAO);
  const [calendario, setCalendario] = useState<CalendarioTela | null>(null);
  const [podeEditar, setPodeEditar] = useState(false);
  const [anosVisiveis, setAnosVisiveis] = useState<number[]>(ANOS_CALENDARIO);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<FormEvento | null>(null);
  const [periodo, setPeriodo] = useState<{ inicioLetivo: string; fimLetivo: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(() => {
    apiJson<{ podeEditar: boolean; anosVisiveis?: number[]; calendario: CalendarioTela | null }>(`/api/calendario?ano=${ano}`)
      .then((d) => {
        setPodeEditar(d.podeEditar);
        if (d.anosVisiveis?.length) setAnosVisiveis(d.anosVisiveis);
        setCalendario(d.calendario);
        setErro(d.calendario ? null : "O calendário desse ano ainda não foi criado.");
      })
      .catch((e) => setErro(e instanceof Error ? e.message : "Não foi possível carregar o calendário"));
  }, [ano]);
  useEffect(carregar, [carregar]);

  async function salvarEvento() {
    if (!form || salvando) return;
    setSalvando(true);
    try {
      const corpo = JSON.stringify({
        inicio: form.inicio,
        fim: form.fim || form.inicio,
        descricao: form.descricao,
        tipo: form.tipo,
        contaLetivo: form.contaLetivo,
      });
      if (form.id) await apiJson(`/api/calendario/${form.id}`, { method: "PUT", body: corpo });
      else await apiJson(`/api/calendario?ano=${ano}`, { method: "POST", body: corpo });
      setForm(null);
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar a data");
    } finally {
      setSalvando(false);
    }
  }

  async function excluirEvento() {
    if (!form?.id || salvando) return;
    if (!window.confirm(`Excluir "${form.descricao}" do calendário?`)) return;
    setSalvando(true);
    try {
      await apiJson(`/api/calendario/${form.id}`, { method: "DELETE" });
      setForm(null);
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível excluir a data");
    } finally {
      setSalvando(false);
    }
  }

  async function salvarPeriodo() {
    if (!periodo || salvando) return;
    setSalvando(true);
    try {
      await apiJson(`/api/calendario?ano=${ano}`, { method: "PATCH", body: JSON.stringify(periodo) });
      setPeriodo(null);
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar o período letivo");
    } finally {
      setSalvando(false);
    }
  }

  if (!calendario) {
    return <p className="text-sm text-slate-500">{erro ?? "Carregando o calendário…"}</p>;
  }

  return (
    <div className="space-y-3">
      {/* Impressão em A4 no modelo do calendário da escola: sem menu, sem botões, cores fiéis. */}
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 8mm; }
          main { max-width: none !important; padding: 0 !important; }
          .calendario-imprimir, .calendario-imprimir * {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="flex overflow-hidden rounded-md border border-slate-300 dark:border-slate-700" role="tablist" aria-label="Ano do calendário">
          {anosVisiveis.map((a) => (
            <button
              key={a}
              type="button"
              role="tab"
              aria-selected={ano === a}
              onClick={() => { setAno(a); setForm(null); setPeriodo(null); }}
              className={ano === a
                ? "bg-indigo-600 px-4 py-2 text-sm font-semibold text-white"
                : "bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"}
            >
              {a}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          🖨️ Imprimir / PDF
        </button>
        {podeEditar && (
          <>
            <button
              type="button"
              onClick={() =>
                setForm({
                  id: null,
                  inicio: `${calendario.ano}-01-01`,
                  fim: `${calendario.ano}-01-01`,
                  descricao: "",
                  tipo: "OUTRO",
                  contaLetivo: true,
                })
              }
              className="rounded-md border border-indigo-200 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950"
            >
              Adicionar data
            </button>
            <button
              type="button"
              onClick={() =>
                setPeriodo(
                  periodo
                    ? null
                    : { inicioLetivo: calendario.inicioLetivo, fimLetivo: calendario.fimLetivo },
                )
              }
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Período letivo
            </button>
            <span className="text-xs text-slate-500">Toque numa data da lista para editar ou excluir.</span>
          </>
        )}
      </div>

      {erro && (
        <p role="alert" className="text-sm text-red-600 print:hidden">
          {erro}
        </p>
      )}

      {podeEditar && periodo && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 print:hidden">
          <h2 className="mb-2 text-sm font-semibold">Período letivo de {calendario.ano}</h2>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              <span className="text-slate-500">Início do ano letivo</span>
              <input
                type="date"
                value={periodo.inicioLetivo}
                onChange={(e) => setPeriodo({ ...periodo, inicioLetivo: e.target.value })}
                className={CAMPO}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-500">Encerramento do ano letivo</span>
              <input
                type="date"
                value={periodo.fimLetivo}
                onChange={(e) => setPeriodo({ ...periodo, fimLetivo: e.target.value })}
                className={CAMPO}
              />
            </label>
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={salvarPeriodo}
                disabled={salvando}
                className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                Salvar período
              </button>
              <button
                type="button"
                onClick={() => setPeriodo(null)}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Os dias letivos são os dias de semana entre o início e o encerramento, sem feriados, recessos, férias e
            conselhos com recesso, mais os sábados de festa/sábado letivo.
          </p>
        </section>
      )}

      {podeEditar && form && (
        <section className="rounded-xl border border-indigo-200 bg-white p-4 dark:border-indigo-900 dark:bg-slate-900 print:hidden">
          <h2 className="mb-2 text-sm font-semibold">{form.id ? "Editar data" : "Adicionar data"}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm">
              <span className="text-slate-500">Primeiro dia</span>
              <input
                type="date"
                value={form.inicio}
                onChange={(e) => setForm({ ...form, inicio: e.target.value, fim: form.fim < e.target.value ? e.target.value : form.fim })}
                className={CAMPO}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-500">Último dia</span>
              <input
                type="date"
                value={form.fim}
                min={form.inicio}
                onChange={(e) => setForm({ ...form, fim: e.target.value })}
                className={CAMPO}
              />
            </label>
            <label className="text-sm">
              <span className="text-slate-500">Tipo</span>
              <select
                value={form.tipo}
                onChange={(e) => {
                  const tipo = e.target.value as TipoEventoCalendario;
                  setForm({ ...form, tipo, contaLetivo: contaLetivoPadrao(tipo) });
                }}
                className={CAMPO}
              >
                {TIPOS_EVENTO_CALENDARIO.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {ROTULO_TIPO_CALENDARIO[tipo]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input
                type="checkbox"
                checked={form.contaLetivo}
                onChange={(e) => setForm({ ...form, contaLetivo: e.target.checked })}
                className="h-4 w-4"
              />
              <span>Conta como dia letivo</span>
            </label>
            <label className="text-sm sm:col-span-2 lg:col-span-4">
              <span className="text-slate-500">Descrição</span>
              <input
                type="text"
                value={form.descricao}
                maxLength={200}
                placeholder="Ex.: Festa Junina (sábado letivo)"
                onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                className={CAMPO}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Desmarque &ldquo;conta como dia letivo&rdquo; para feriado, recesso, férias e conselho com recesso: esses dias de
            semana saem da conta. Sábado de festa/sábado letivo marcado entra na conta.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={salvarEvento}
              disabled={salvando || form.descricao.trim().length < 2}
              className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              Salvar
            </button>
            {form.id && (
              <button
                type="button"
                onClick={excluirEvento}
                disabled={salvando}
                className="rounded-md border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950"
              >
                Excluir data
              </button>
            )}
            <button
              type="button"
              onClick={() => setForm(null)}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
            >
              Cancelar
            </button>
          </div>
        </section>
      )}

      <div className="calendario-imprimir space-y-3 bg-white text-slate-900">
        <header
          className="flex items-center gap-3 rounded-t-lg px-3 py-2 text-white print:rounded-none"
          style={{ backgroundColor: AZUL_ESCOLA, color: "#fff" }}
        >
          <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white p-1 print:h-12 print:w-12">
            <Image
              src="/logos/logo-espaco-kids.png"
              alt="Espaço Kids"
              width={366}
              height={164}
              className="h-auto w-full object-contain"
            />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold leading-tight text-white print:text-lg" style={{ color: "#fff" }}>
              {TITULO_CALENDARIO} {calendario.ano}
            </h1>
            <p className="truncate text-sm text-white print:text-xs">{SUBTITULO_CALENDARIO}</p>
            <p className="truncate text-xs text-slate-200">{ENDERECO_CALENDARIO}</p>
          </div>
          <p className="shrink-0 text-right text-lg font-bold leading-tight text-white print:text-base">
            {calendario.totalDiasLetivos} dias
            <br />
            letivos
          </p>
        </header>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 print:grid-cols-4 print:gap-2">
          {NOMES_MESES.map((nome, indice) => {
            const mes = indice + 1;
            const eventos = eventosDoMes(calendario.eventos, calendario.ano, mes);
            const diasLetivos = calendario.diasLetivosPorMes[indice];
            return (
              <section key={nome} className="flex flex-col border border-slate-800 bg-white">
                <h2
                  className="py-1 text-center text-sm font-bold text-white print:text-xs"
                  style={{ backgroundColor: AZUL_ESCOLA }}
                >
                  {nome}
                </h2>
                <table className="w-full table-fixed border-collapse text-center text-xs print:text-[10px]">
                  <thead>
                    <tr>
                      {DIAS_SEMANA.map((dia) => (
                        <th key={dia} className="border border-slate-300 py-0.5 font-normal text-slate-600">
                          {dia}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {semanasDoMes(calendario.ano, mes).map((semana, s) => (
                      <tr key={s}>
                        {semana.map((dia, d) => {
                          const tipo = dia ? tipoDoDia(calendario.eventos, dia) : null;
                          return (
                            <td
                              key={d}
                              className="border border-slate-300 py-0.5"
                              style={
                                tipo
                                  ? {
                                      backgroundColor: COR_TIPO_CALENDARIO[tipo],
                                      color: TEXTO_BRANCO_TIPO[tipo] ? "#fff" : "#111827",
                                      fontWeight: 600,
                                    }
                                  : undefined
                              }
                              title={tipo ? ROTULO_TIPO_CALENDARIO[tipo] : undefined}
                            >
                              {dia ? Number(dia.slice(8, 10)) : ""}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="flex-1 space-y-0.5 px-1.5 py-1 text-xs leading-snug print:text-[9px]">
                  {eventos.map((evento) => {
                    const texto = `${rotuloDiasEvento(evento)} - ${evento.descricao}`;
                    return (
                      <li key={evento.id}>
                        {podeEditar ? (
                          <button
                            type="button"
                            onClick={() => setForm({ ...evento })}
                            className="text-left hover:text-indigo-700 hover:underline print:pointer-events-none"
                            title="Editar esta data"
                          >
                            {texto}
                          </button>
                        ) : (
                          texto
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="py-1 text-center text-xs font-bold print:text-[10px]">
                  {diasLetivos === 0 && mes === 1
                    ? "Início das atividades escolares (não letivo)"
                    : `Dias Letivos: ${diasLetivos}`}
                </p>
              </section>
            );
          })}
        </div>

        <footer className="space-y-1 text-xs print:text-[9px]">
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {TIPOS_EVENTO_CALENDARIO.filter((tipo) => tipo !== "OUTRO").map((tipo) => (
              <li key={tipo} className="flex items-center gap-1">
                <span
                  className="inline-block h-3 w-3 border border-slate-400"
                  style={{ backgroundColor: COR_TIPO_CALENDARIO[tipo] }}
                />
                {ROTULO_TIPO_CALENDARIO[tipo]}
              </li>
            ))}
          </ul>
          <p className="text-slate-600">{OBSERVACAO_CALENDARIO}</p>
        </footer>
      </div>
    </div>
  );
}
