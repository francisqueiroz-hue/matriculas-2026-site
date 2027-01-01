"use client";

import { anoLetivoCorrente, anosDoSeletorArquivo } from "@/lib/ano-letivo";

/** Filtro de ano para a escola consultar o arquivo (família não vê: o ano anterior arquiva). */
export function FiltroAnoArquivo({ ano, onChange }: { ano: string; onChange: (ano: string) => void }) {
  const atual = anoLetivoCorrente();
  const anos = anosDoSeletorArquivo();
  return (
    <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
      Ano letivo
      <select
        aria-label="Ano letivo do arquivo"
        value={ano}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
      >
        <option value="todos">Todos</option>
        {anos.map((y) => (
          <option key={y} value={y}>
            {y}
            {y < atual ? " (arquivado)" : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
