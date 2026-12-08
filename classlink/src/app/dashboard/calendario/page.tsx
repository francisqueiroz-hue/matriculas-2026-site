import { CALENDARIO_2027, type TipoDataCalendario } from "@/lib/calendario-2027";

/**
 * Calendário escolar do ano (Educação Infantil e Fundamental I), para equipe e famílias.
 * Somente leitura: as datas vivem em lib/calendario-2027.ts e são ajustadas pela direção.
 */

const COR_TIPO: Record<TipoDataCalendario, string> = {
  aulas: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  feriado: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200",
  recesso: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  ferias: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200",
  reuniao: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200",
  avaliacao: "bg-indigo-100 text-indigo-900 dark:bg-indigo-950 dark:text-indigo-200",
  festa: "bg-pink-100 text-pink-900 dark:bg-pink-950 dark:text-pink-200",
  conselho: "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
  outro: "bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200",
};

const ROTULO_TIPO: Record<TipoDataCalendario, string> = {
  aulas: "Aulas",
  feriado: "Feriado",
  recesso: "Recesso",
  ferias: "Férias",
  reuniao: "Reunião de pais",
  avaliacao: "Testes e provas",
  festa: "Festa",
  conselho: "Conselho de classe",
  outro: "Data especial",
};

export default function CalendarioPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">
          {CALENDARIO_2027.titulo} — {CALENDARIO_2027.subtitulo}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Principais datas do ano letivo: início das aulas, feriados, recessos, férias, reuniões de pais, testes e
          provas do Fundamental I, conselhos de classe e festas. Total de {CALENDARIO_2027.totalDiasLetivos} dias
          letivos.
        </p>
        <p className="mt-1 text-sm font-medium text-amber-700 dark:text-amber-300">{CALENDARIO_2027.observacao}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {CALENDARIO_2027.meses.map((mes) => (
          <section
            key={mes.nome}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold">{mes.nome}</h2>
              <span className="text-xs text-slate-500">
                {mes.diasLetivos} {mes.diasLetivos === 1 ? "dia letivo" : "dias letivos"}
              </span>
            </div>
            <ul className="space-y-2">
              {mes.datas.map((data) => (
                <li key={`${data.dias}-${data.descricao}`} className="flex items-start gap-2 text-sm">
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold ${COR_TIPO[data.tipo]}`}
                    title={ROTULO_TIPO[data.tipo]}
                  >
                    {data.dias}
                  </span>
                  <span className="text-slate-700 dark:text-slate-200">{data.descricao}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
