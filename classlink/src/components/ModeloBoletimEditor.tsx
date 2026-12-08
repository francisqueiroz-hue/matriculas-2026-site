"use client";

import { useState } from "react";
import { apiJson } from "@/lib/api-client";
import type { ModeloBoletim } from "@/lib/boletim-modelo";

const entrada = "w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800";

/**
 * Editor do modelo da escola (cabeçalho, rodapé, cidade, gráfico e assinaturas padrão), o mesmo
 * na tela do boletim do app e na do boletim avulso: os dois boletins saem no mesmo modelo.
 * "Salvar como padrão da escola" grava para os próximos boletins dos dois tipos.
 */
export function ModeloBoletimEditor({
  modelo,
  onMudar,
  onSalvar,
}: {
  modelo: ModeloBoletim;
  onMudar: (m: ModeloBoletim) => void;
  /** Chamado depois de salvar o padrão (ex.: para avisar na tela). */
  onSalvar?: (m: ModeloBoletim) => void;
}) {
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const linhasTexto = (v: string[]) => v.join("\n");
  const deTexto = (t: string, max: number) => t.split("\n").slice(0, max);

  async function salvarModelo() {
    setAviso(null);
    setSalvando(true);
    try {
      const d = await apiJson<{ modelo: ModeloBoletim }>("/api/notas/boletim-modelo", { method: "PUT", body: JSON.stringify(modelo) });
      onMudar(d.modelo);
      onSalvar?.(d.modelo);
      setAviso("Modelo salvo: os próximos boletins já saem assim.");
    } catch (err) {
      setAviso(err instanceof Error ? err.message : "Não foi possível salvar o modelo.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <details className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
      <summary className="cursor-pointer font-semibold">Modelo da escola (cabeçalho, rodapé e assinaturas)</summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <label className="block text-sm md:col-span-2">
          Cabeçalho (uma linha por linha, até 5)
          <textarea rows={3} className={entrada} value={linhasTexto(modelo.cabecalho)} onChange={(e) => onMudar({ ...modelo, cabecalho: deTexto(e.target.value, 5) })} />
        </label>
        <label className="block text-sm md:col-span-2">
          Rodapé: endereço e contatos (até 3 linhas)
          <textarea rows={2} className={entrada} value={linhasTexto(modelo.rodape)} onChange={(e) => onMudar({ ...modelo, rodape: deTexto(e.target.value, 3) })} />
        </label>
        <label className="block text-sm">
          Cidade (para a data)
          <input className={entrada} value={modelo.cidade} maxLength={80} onChange={(e) => onMudar({ ...modelo, cidade: e.target.value })} />
        </label>
        <label className="flex items-center gap-2 self-end text-sm">
          <input type="checkbox" checked={modelo.mostrarGrafico} onChange={(e) => onMudar({ ...modelo, mostrarGrafico: e.target.checked })} />
          Mostrar o gráfico das médias
        </label>
        <label className="block text-sm">
          Nome da coordenação (padrão)
          <input className={entrada} value={modelo.coordenacao} maxLength={120} onChange={(e) => onMudar({ ...modelo, coordenacao: e.target.value })} />
        </label>
        <label className="block text-sm">
          Responsável pedagógico (padrão)
          <input className={entrada} value={modelo.responsavelPedagogico} maxLength={120} onChange={(e) => onMudar({ ...modelo, responsavelPedagogico: e.target.value })} />
        </label>
      </div>
      <button
        type="button"
        onClick={salvarModelo}
        disabled={salvando}
        className="mt-3 rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-60 dark:text-indigo-300"
      >
        {salvando ? "Salvando..." : "Salvar como padrão da escola"}
      </button>
      {aviso && (
        <p role="status" className="mt-2 text-sm text-slate-700 dark:text-slate-300">
          {aviso}
        </p>
      )}
    </details>
  );
}
