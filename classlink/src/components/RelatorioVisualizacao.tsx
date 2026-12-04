import { CAMPOS_EXPERIENCIA, ROTULO_SEMESTRE, tituloRelatorio, type ConteudoRelatorio, type Semestre } from "@/lib/relatorio-infantil";

/** O relatório como a família lê no app (mesma ordem do PDF). */
export function RelatorioVisualizacao({
  nomeAluno,
  ano,
  semestre,
  conteudo: c,
}: {
  nomeAluno: string;
  ano: number;
  semestre: Semestre;
  conteudo: ConteudoRelatorio;
}) {
  const paragrafos = (t: string) =>
    t
      .split(/\n+/)
      .filter((p) => p.trim())
      .map((p, i) => (
        <p key={i} className="leading-relaxed sm:text-justify">
          {p}
        </p>
      ));
  return (
    <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      <header className="space-y-1 border-b border-slate-200 pb-3 dark:border-slate-700">
        <h3 className="text-center text-base font-semibold">{tituloRelatorio(c)}</h3>
        <ul className="list-disc space-y-0.5 pl-5">
          {c.escola && <li>ESCOLA: {c.escola}</li>}
          <li>
            NOME: <strong>{nomeAluno}</strong>
          </li>
          {c.professora && <li>PROFESSOR(A): {c.professora}</li>}
          <li>
            SÉRIE: {c.serie}
            {c.turno && <span className="ml-6">TURNO: {c.turno}</span>}
          </li>
          <li>
            Período avaliativo: {ROTULO_SEMESTRE[semestre]} de {ano}
          </li>
        </ul>
      </header>
      {c.eixos && (
        <section className="space-y-1">
          <h4 className="font-semibold">Eixos Estruturantes Avaliados:</h4>
          {paragrafos(c.eixos)}
        </section>
      )}
      {c.introducao && paragrafos(c.introducao)}
      {CAMPOS_EXPERIENCIA.filter(({ chave }) => c.campos[chave]).map(({ chave, titulo }) => (
        <section key={chave} className="space-y-1">
          <h4 className="font-semibold">Campo de Experiência: {titulo}</h4>
          {paragrafos(c.campos[chave])}
        </section>
      ))}
      {c.consideracoes && (
        <section className="space-y-1">
          <h4 className="font-semibold">Considerações Finais</h4>
          {paragrafos(c.consideracoes)}
        </section>
      )}
      {c.assinatura && <p className="whitespace-pre-line">{c.assinatura}</p>}
    </article>
  );
}
