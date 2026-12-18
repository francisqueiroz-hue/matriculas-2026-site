"use client";

import { Fragment, useEffect, useState } from "react";
import { useCurrentUser } from "@/components/UserContext";
import { apiJson } from "@/lib/api-client";
import { podeExportarBoletim, podeLancarNotas } from "@/lib/equipe";
import Link from "next/link";
import { BaixarBoletimPdf } from "@/components/BaixarBoletimPdf";
import { NOTA_MAXIMA, REGRA_NOTA_TEXTO } from "@/lib/notas";
import { turmaDoFundamentalI } from "@/lib/relatorio-infantil";
import { filtrarAnosReais } from "@/lib/ano-letivo";

interface ClassOption {
  id: string;
  name: string;
  year: number;
}
interface StudentOption {
  id: string;
  name: string;
  /** Preenchida só para quem já passou para outra turma (ex.: 2º ano de 2027). */
}
interface TrimestreValores {
  trabalho: number | null;
  teste: number | null;
  prova: number | null;
  media: number | null;
}
type Trimestre = "PRIMEIRO" | "SEGUNDO" | "TERCEIRO";
interface BoletimLinha {
  disciplinaId: string;
  nome: string;
  trimestres: Record<Trimestre, TrimestreValores>;
  mediaFinal: number | null;
  situacao: "APROVADO" | "PROVA_FINAL" | "EM_ANDAMENTO";
  aprovadoProvaFinal?: boolean;
}

const TRIMESTRES: Trimestre[] = ["PRIMEIRO", "SEGUNDO", "TERCEIRO"];
const TRIMESTRE_LABEL: Record<Trimestre, string> = {
  PRIMEIRO: "1º Trimestre",
  SEGUNDO: "2º Trimestre",
  TERCEIRO: "3º Trimestre",
};
const CAMPOS = ["trabalho", "teste", "prova"] as const;
const CAMPO_LABEL: Record<(typeof CAMPOS)[number], string> = { trabalho: "Trabalho", teste: "Teste", prova: "Prova" };

const SITUACAO_STYLE: Record<BoletimLinha["situacao"], string> = {
  APROVADO: "bg-green-100 text-green-700",
  PROVA_FINAL: "bg-amber-100 text-amber-800",
  EM_ANDAMENTO: "bg-slate-100 text-slate-500",
};
const SITUACAO_LABEL: Record<BoletimLinha["situacao"], string> = {
  APROVADO: "Aprovado",
  PROVA_FINAL: "Prova final",
  EM_ANDAMENTO: "Em andamento",
};

/**
 * Notas: direção e coordenação lançam; secretaria e professores (das próprias turmas) só veem.
 * O servidor confere as duas coisas: quem lança (requireLancarNotas) e de quais alunos vê.
 */
function NotasContent({ podeEditar, podeExportar }: { podeEditar: boolean; podeExportar: boolean }) {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  // Ano letivo: filtra o seletor de turma pelo campo year (os nomes se repetem
  // entre os anos) — mesmo padrão das páginas de Turmas e Frequência.
  const [year, setYear] = useState(new Date().getFullYear());
  const [classId, setClassId] = useState("");
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [studentId, setStudentId] = useState("");
  const [novaDisciplina, setNovaDisciplina] = useState("");
  const [boletim, setBoletim] = useState<BoletimLinha[] | null>(null);
  const [salvando, setSalvando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const years = filtrarAnosReais([...classes.map((c) => c.year), new Date().getFullYear()]);
  const classesDoAno = classes.filter((c) => c.year === year);

  // Ao trocar o ano letivo, limpa turma, aluno e boletim carregado para não
  // lançar nota em turma do ano errado. Reset durante a renderização, sem
  // useEffect (padrão recomendado do React; o lint reprova setState em efeito).
  const [prevYear, setPrevYear] = useState(year);
  if (prevYear !== year) {
    setPrevYear(year);
    setClassId("");
    setStudents([]);
    setStudentId("");
    setBoletim(null);
    setErro(null);
  }

  useEffect(() => {
    // Notas só no Fundamental I: as turmas da Educação Infantil usam o Relatório individual.
    apiJson<{ classes: ClassOption[] }>("/api/admin/classes").then((data) => setClasses(data.classes.filter((c) => turmaDoFundamentalI(c.name))));
  }, []);

  useEffect(() => {
    if (!classId) return;
    let cancelado = false;
    // Quem estudou na turma, inclusive quem já passou para a turma do ano seguinte: as notas
    // daquele ano continuam sendo lançadas e impressas aqui.
    apiJson<{ students: StudentOption[] }>(`/api/notas/turma/${classId}/alunos`).then((data) => {
      if (!cancelado) setStudents(data.students);
    });
    return () => {
      cancelado = true;
    };
  }, [classId]);

  // Sempre no contexto da turma escolhida: o ano das notas é o da turma (2026 no 1º ano de 2026,
  // mesmo para quem já foi movido para a turma de 2027).
  function loadBoletim(id: string, turma: string) {
    apiJson<{ boletim: BoletimLinha[] }>(`/api/notas/${id}?turma=${turma}`).then((data) => setBoletim(data.boletim));
  }

  useEffect(() => {
    if (!studentId || !classId) return;
    loadBoletim(studentId, classId);
  }, [studentId, classId]);

  async function handleAddDisciplina(e: React.FormEvent) {
    e.preventDefault();
    if (!novaDisciplina.trim()) return;
    setErro(null);
    try {
      await apiJson("/api/admin/disciplinas", { method: "POST", body: JSON.stringify({ nome: novaDisciplina.trim() }) });
      setNovaDisciplina("");
      if (studentId) loadBoletim(studentId, classId);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao criar disciplina");
    }
  }

  async function handleExcluirDisciplina(linha: BoletimLinha) {
    if (!window.confirm(`Excluir a disciplina "${linha.nome}"? Só é possível se ela não tiver nenhuma nota ou prova final lançada.`)) return;
    setErro(null);
    setSalvando(`excluir-${linha.disciplinaId}`);
    try {
      await apiJson(`/api/admin/disciplinas/${linha.disciplinaId}`, { method: "DELETE" });
      if (studentId) loadBoletim(studentId, classId);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível excluir a disciplina.");
    } finally {
      setSalvando(null);
    }
  }

  async function handleProvaFinal(linha: BoletimLinha, aprovado: boolean) {
    const pergunta = aprovado
      ? `Lançar ${linha.nome} como APROVADO depois da prova final? A média final continua ${linha.mediaFinal ?? "—"}.`
      : `Desfazer o "Aprovado" de ${linha.nome}? A situação volta para "Prova final".`;
    if (!window.confirm(pergunta)) return;
    setErro(null);
    setSalvando(`pf-${linha.disciplinaId}`);
    try {
      const data = await apiJson<{ boletim: BoletimLinha[] }>(`/api/notas/${studentId}/prova-final`, {
        method: "PUT",
        body: JSON.stringify({ disciplinaId: linha.disciplinaId, aprovado, turmaId: classId }),
      });
      setBoletim(data.boletim);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Não foi possível lançar o resultado da prova final.");
    } finally {
      setSalvando(null);
    }
  }

  async function handleSalvarCelula(
    disciplinaId: string,
    trimestre: Trimestre,
    campo: (typeof CAMPOS)[number],
    valorTexto: string,
  ) {
    const valor = valorTexto.trim() === "" ? null : Number(valorTexto.replace(",", "."));
    const maximo = NOTA_MAXIMA[campo];
    if (valor !== null && (Number.isNaN(valor) || valor < 0 || valor > maximo)) {
      setErro(`${CAMPO_LABEL[campo]} vale de 0 a ${maximo.toLocaleString("pt-BR")}.`);
      return;
    }
    setErro(null);
    const key = `${disciplinaId}-${trimestre}-${campo}`;
    setSalvando(key);
    try {
      await apiJson(`/api/notas/${studentId}?disciplinaId=${disciplinaId}&turma=${classId}`, {
        method: "PUT",
        body: JSON.stringify({ trimestre, [campo]: valor }),
      });
      loadBoletim(studentId, classId);
    } catch (err) {
      setErro(err instanceof Error ? err.message : "Erro ao salvar nota");
    } finally {
      setSalvando(null);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{podeEditar ? "Lançamento de notas" : "Notas e boletim"}</h1>
      {!podeEditar && (
        <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          Somente leitura. Quem lança as notas é a direção ou a coordenação.
        </p>
      )}
      <p className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950 dark:text-indigo-100">
        Notas e boletim são só do Fundamental I. As turmas da Educação Infantil (berçário, maternal e pré) não aparecem aqui
        {podeExportar ? (
          <>
            {": "}
            o acompanhamento delas é pelo{" "}
            <Link href="/dashboard/relatorio" className="font-medium underline">
              Relatório individual
            </Link>
            .
          </>
        ) : (
          "."
        )}
      </p>
      <p className="text-sm text-slate-500">
        {REGRA_NOTA_TEXTO} Média final é a média dos 3 trimestres: com 6 ou mais, aprovado; abaixo de 6, prova final. Depois do resultado, lance &quot;Aprovado&quot; na disciplina.
      </p>
      {podeExportar && (
        <p className="text-sm">
          <Link href="/dashboard/notas/boletim-avulso" className="font-medium text-indigo-700 hover:underline dark:text-indigo-300">
            Boletim avulso para aluno sem cadastro no app (ex.: 5º ano) →
          </Link>
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <div>
          <label htmlFor="notas-ano" className="mb-1 block text-xs font-medium">Ano letivo</label>
          <select
            id="notas-ano"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="w-28 rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="notas-turma" className="mb-1 block text-xs font-medium">Turma</label>
          <select
            id="notas-turma"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setStudents([]);
              setStudentId("");
              setBoletim(null);
            }}
            className="rounded-md border border-slate-300 px-2 py-2 text-sm"
          >
            <option value="">Selecione</option>
            {classesDoAno.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="notas-aluno" className="mb-1 block text-xs font-medium">Aluno</label>
          <select
            id="notas-aluno"
            value={studentId}
            onChange={(e) => {
              setStudentId(e.target.value);
              setBoletim(null);
            }}
            disabled={!classId}
            className="rounded-md border border-slate-300 px-2 py-2 text-sm disabled:opacity-50"
          >
            <option value="">Selecione</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>


      {classes.length > 0 && classesDoAno.length === 0 && (
        <p className="text-sm text-slate-500">Nenhuma turma do Fundamental I em {year}.</p>
      )}

      {podeExportar && classId && (
        <div className="flex flex-wrap items-start gap-2">
          {studentId && (
            <Link
              href={`/dashboard/notas/boletim?aluno=${studentId}&turma=${classId}`}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
            >
              Revisar e imprimir boletim do aluno
            </Link>
          )}
          {studentId && (
            <Link
              href={`/dashboard/historico?aluno=${studentId}`}
              className="rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300"
            >
              Histórico escolar do aluno
            </Link>
          )}
          <Link
            href={`/dashboard/notas/boletim?turma=${classId}`}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Revisar e imprimir boletins da turma
          </Link>
          {studentId && (
            <BaixarBoletimPdf
              url={`/api/notas/${studentId}/pdf?turma=${classId}`}
              nomeArquivo={`boletim-${students.find((s) => s.id === studentId)?.name ?? "aluno"}.pdf`}
              rotulo="PDF direto do aluno"
            />
          )}
          <BaixarBoletimPdf
            url={`/api/notas/turma/${classId}/pdf`}
            nomeArquivo={`boletins-${classes.find((c) => c.id === classId)?.name ?? "turma"}.pdf`}
            rotulo="PDF direto da turma"
          />
        </div>
      )}

      {podeEditar && (
      <form onSubmit={handleAddDisciplina} className="flex items-end gap-2">
        <div>
          <label htmlFor="notas-nova-disciplina" className="mb-1 block text-xs font-medium">Nova disciplina</label>
          <input
            id="notas-nova-disciplina"
            value={novaDisciplina}
            onChange={(e) => setNovaDisciplina(e.target.value)}
            placeholder="Ex: Matemática"
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded-md border border-indigo-600 px-3 py-1.5 text-sm font-medium text-indigo-600 hover:bg-indigo-50"
        >
          Adicionar disciplina
        </button>
      </form>
      )}

      {erro && <p className="text-sm text-red-600">{erro}</p>}

      {!studentId && <p className="text-sm text-slate-500">Selecione uma turma e um aluno para {podeEditar ? "lançar" : "ver"} as notas.</p>}
      {studentId && boletim === null && <p className="text-sm text-slate-500">Carregando boletim...</p>}

      {studentId && boletim && (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[900px] border-collapse text-left text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th rowSpan={2} className="border-b border-slate-200 px-3 py-2 align-bottom">
                  Disciplina
                </th>
                {TRIMESTRES.map((t) => (
                  <th key={t} colSpan={4} className="border-b border-l border-slate-200 px-3 py-2 text-center">
                    {TRIMESTRE_LABEL[t]}
                  </th>
                ))}
                <th rowSpan={2} className="border-b border-l border-slate-200 px-3 py-2 align-bottom">
                  Média final
                </th>
                <th rowSpan={2} className="border-b border-l border-slate-200 px-3 py-2 align-bottom">
                  Situação
                </th>
              </tr>
              <tr>
                {TRIMESTRES.map((t) => (
                  <Fragment key={t}>
                    {CAMPOS.map((campo) => (
                      <th key={campo} className="border-b border-l border-slate-200 px-2 py-1 text-center text-xs font-normal">
                        {CAMPO_LABEL[campo]}
                        <span className="block text-[10px] text-slate-500">até {NOTA_MAXIMA[campo]}</span>
                      </th>
                    ))}
                    <th className="border-b border-slate-200 px-2 py-1 text-center text-xs font-normal">Média</th>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {boletim.map((linha) => (
                <tr key={linha.disciplinaId} className="border-t border-slate-100">
                  <td className="px-3 py-2 font-medium">
                    {linha.nome}
                    {podeEditar && (
                      <button
                        type="button"
                        disabled={salvando === `excluir-${linha.disciplinaId}`}
                        onClick={() => handleExcluirDisciplina(linha)}
                        aria-label={`Excluir disciplina ${linha.nome}`}
                        className="mt-1 block text-[11px] font-medium text-red-600 hover:underline disabled:opacity-50"
                      >
                        Excluir disciplina
                      </button>
                    )}
                  </td>
                  {TRIMESTRES.map((t) => {
                    const v = linha.trimestres[t];
                    return (
                      <Fragment key={t}>
                        {CAMPOS.map((campo) => (
                          <td key={campo} className="border-l border-slate-100 px-1 py-1">
                            {!podeEditar ? (
                              <span className="block w-14 px-1 py-1 text-center text-sm">{v[campo] ?? "—"}</span>
                            ) : (
                            <input
                              key={`${studentId}-${linha.disciplinaId}-${t}-${campo}-${v[campo] ?? ""}`}
                              type="text"
                              aria-label={`${linha.nome}, ${TRIMESTRE_LABEL[t]}, ${CAMPO_LABEL[campo]}`}
                              inputMode="decimal"
                              defaultValue={v[campo] ?? ""}
                              onBlur={(e) => handleSalvarCelula(linha.disciplinaId, t, campo, e.target.value)}
                              disabled={salvando === `${linha.disciplinaId}-${t}-${campo}`}
                              title={v[campo] !== null && v[campo]! > NOTA_MAXIMA[campo] ? `Acima do máximo (${NOTA_MAXIMA[campo]}): confira esta nota.` : undefined}
                              className={`w-14 rounded border px-1 py-1 text-center text-sm disabled:opacity-50 ${v[campo] !== null && v[campo]! > NOTA_MAXIMA[campo] ? "border-red-500 bg-red-50 text-red-700" : "border-slate-200"}`}
                            />
                            )}
                          </td>
                        ))}
                        <td className="border-l border-slate-100 px-2 py-1 text-center text-slate-500">{v.media ?? "—"}</td>
                      </Fragment>
                    );
                  })}
                  <td className="border-l border-slate-100 px-3 py-2 text-center font-semibold">{linha.mediaFinal ?? "—"}</td>
                  <td className="border-l border-slate-100 px-3 py-2 text-center">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SITUACAO_STYLE[linha.situacao]}`}>
                      {SITUACAO_LABEL[linha.situacao]}
                    </span>
                    {linha.aprovadoProvaFinal && <span className="mt-0.5 block text-[10px] text-slate-500">após prova final</span>}
                    {podeEditar && (linha.situacao === "PROVA_FINAL" || linha.aprovadoProvaFinal) && (
                      <button
                        type="button"
                        disabled={salvando === `pf-${linha.disciplinaId}`}
                        onClick={() => handleProvaFinal(linha, !linha.aprovadoProvaFinal)}
                        className={`mt-1 block w-full whitespace-nowrap rounded border px-1.5 py-0.5 text-[11px] font-medium disabled:opacity-50 ${linha.aprovadoProvaFinal ? "border-slate-300 text-slate-600 hover:bg-slate-50" : "border-green-600 text-green-700 hover:bg-green-50"}`}
                      >
                        {linha.aprovadoProvaFinal ? "Desfazer" : "Lançar aprovado"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {boletim.length === 0 && (
                <tr>
                  <td colSpan={14} className="px-3 py-4 text-center text-slate-500">
                    Nenhuma disciplina cadastrada ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function NotasPage() {
  const user = useCurrentUser();
  if (user.role !== "ADMIN" && user.role !== "STAFF") {
    return <p className="text-sm text-slate-500">Área restrita à equipe da escola.</p>;
  }
  const perfil = { role: user.role, funcao: user.funcao ?? null, isCoordenacao: Boolean(user.isCoordenacao) };
  // Exportar o boletim em PDF (impressão): só direção e coordenação; o servidor também confere.
  return <NotasContent podeEditar={podeLancarNotas(perfil)} podeExportar={podeExportarBoletim(perfil)} />;
}
