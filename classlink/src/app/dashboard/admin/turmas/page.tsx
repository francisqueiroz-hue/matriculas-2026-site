"use client";

import { useEffect, useState } from "react";
import { AdminGuard } from "@/components/AdminGuard";
import { AcoesPdf } from "@/components/AcoesPdf";
import { apiJson } from "@/lib/api-client";
import { useCurrentUser } from "@/components/UserContext";
import { ehDirecao } from "@/lib/equipe";
import { nomeTurmaSemAno } from "@/lib/nome-turma";
import { rotuloTurno } from "@/lib/turno-aluno";
import { filtrarAnosReais } from "@/lib/ano-letivo";

interface ClassItem {
  id: string;
  name: string;
  year: number;
  _count: { students: number };
}

interface AlunoDaTurma {
  id: string;
  name: string;
  birthDate: string | null;
  turno: string | null;
}

type ListaAlunos = { alunos: AlunoDaTurma[]; total: number } | "carregando" | "erro";

// birthDate é gravada como data (meia-noite UTC): formata em UTC para não voltar um dia.
const dataBR = (iso: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", dateStyle: "short" }).format(new Date(iso));

function TurmasContent() {
  const usuario = useCurrentUser();
  // Excluir turma é só da direção e só de turma vazia (o servidor confere; aqui só esconde o botão).
  const souDirecao = ehDirecao({ role: usuario.role, funcao: usuario.funcao ?? null });
  const [classes, setClasses] = useState<ClassItem[] | null>(null);
  const [name, setName] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [error, setError] = useState<string | null>(null);
  // Turma aberta (clique mostra os alunos matriculados) e a lista já buscada de cada uma.
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [listas, setListas] = useState<Record<string, ListaAlunos>>({});

  const years = filtrarAnosReais([...(classes?.map((c) => c.year) ?? []), new Date().getFullYear()]);
  const visibleClasses = classes?.filter((c) => c.year === year) ?? [];

  function load() {
    apiJson<{ classes: ClassItem[] }>("/api/admin/classes").then((data) => setClasses(data.classes));
  }
  useEffect(load, []);

  async function buscarAlunos(id: string) {
    setListas((atual) => ({ ...atual, [id]: "carregando" }));
    try {
      const data = await apiJson<{ alunos: AlunoDaTurma[]; total: number }>(`/api/admin/classes/${id}/alunos`);
      setListas((atual) => ({ ...atual, [id]: { alunos: data.alunos, total: data.total } }));
    } catch {
      setListas((atual) => ({ ...atual, [id]: "erro" }));
    }
  }

  function alternarTurma(id: string) {
    if (abertaId === id) {
      setAbertaId(null);
      return;
    }
    setAbertaId(id);
    const lista = listas[id];
    if (!lista || lista === "erro") void buscarAlunos(id);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiJson("/api/admin/classes", { method: "POST", body: JSON.stringify({ name, year }) });
      setName("");
      setListas({});
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao criar turma");
    }
  }

  async function handleDelete(c: ClassItem) {
    setError(null);
    if (c._count.students > 0) {
      setError(`A turma ${c.name} tem ${c._count.students} aluno(s). Mova os alunos para outra turma antes de excluir.`);
      return;
    }
    if (!confirm(`Excluir a turma ${c.name}? Só é possível excluir turma sem alunos.`)) return;
    try {
      await apiJson(`/api/admin/classes/${c.id}`, { method: "DELETE" });
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir turma");
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Turmas</h1>

      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <label htmlFor="turma-nome" className="mb-1 block text-xs font-medium">Nome</label>
          <input
            id="turma-nome"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex: 3º Ano A"
            className="rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <div>
          <label htmlFor="turma-ano" className="mb-1 block text-xs font-medium">Ano letivo</label>
          <select
            id="turma-ano"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              setAbertaId(null);
            }}
            className="w-28 rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
          Criar turma
        </button>
        {error && <p className="text-sm text-red-600">{error}</p>}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          {classes === null
            ? "Carregando turmas…"
            : `${visibleClasses.length} turma(s) em ${year} — clique numa turma para ver os alunos matriculados`}
        </p>
        <AcoesPdf
          url={`/api/admin/planilha-alunos/pdf?ano=${year}`}
          nome={`planilha-de-alunos-${year}.pdf`}
          rotuloBaixar="Imprimir planilha de alunos (PDF)"
          rotuloAbrir="Abrir planilha (PDF)"
          tituloCompartilhar={`Planilha de Alunos ${year}`}
          classePrimario="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          classeSecundario="rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700"
        />
      </div>

      <ul className="space-y-2">
        {classes !== null && visibleClasses.length === 0 && (
          <li className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            Nenhuma turma em {year}.
          </li>
        )}
        {visibleClasses.map((c) => {
          const aberta = abertaId === c.id;
          const lista = listas[c.id];
          return (
            <li
              key={c.id}
              className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => alternarTurma(c.id)}
                  aria-expanded={aberta}
                  className="flex-1 text-left hover:underline"
                  title={aberta ? "Fechar a lista de alunos" : "Ver os alunos matriculados nesta turma"}
                >
                  <span aria-hidden="true" className="mr-1 text-xs text-slate-500">{aberta ? "▾" : "▸"}</span>
                  {nomeTurmaSemAno(c.name, c.year)}{" "}
                  <span className="text-xs text-slate-500">· {c._count.students} aluno(s)</span>
                </button>
                {souDirecao && (
                  <button type="button" onClick={() => handleDelete(c)} className="text-xs text-red-600 hover:underline">
                    Remover
                  </button>
                )}
              </div>

              {aberta && (
                <div className="mt-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                  {(!lista || lista === "carregando") && (
                    <p className="text-sm text-slate-500">Carregando alunos…</p>
                  )}
                  {lista === "erro" && (
                    <p className="text-sm text-red-600">
                      Não foi possível carregar os alunos desta turma.{" "}
                      <button type="button" onClick={() => void buscarAlunos(c.id)} className="underline">
                        Tentar de novo
                      </button>
                    </p>
                  )}
                  {lista && lista !== "carregando" && lista !== "erro" && (
                    <>
                      <p className="mb-2 text-sm font-medium">
                        {lista.total} aluno(s) matriculado(s) em {nomeTurmaSemAno(c.name, c.year)}
                      </p>
                      {lista.alunos.length === 0 ? (
                        <p className="text-sm text-slate-500">Nenhum aluno matriculado nesta turma.</p>
                      ) : (
                        <ol className="list-decimal space-y-1 pl-5 text-sm">
                          {lista.alunos.map((aluno) => (
                            <li key={aluno.id}>
                              {aluno.name}
                              {aluno.turno && (
                                <span className="text-xs text-slate-500"> · {rotuloTurno(aluno.turno)}</span>
                              )}
                              {aluno.birthDate && (
                                <span className="text-xs text-slate-500"> · Nascimento: {dataBR(aluno.birthDate)}</span>
                              )}
                            </li>
                          ))}
                        </ol>
                      )}
                      <div className="mt-3">
                        <AcoesPdf
                          url={`/api/admin/planilha-alunos/pdf?turmaId=${c.id}`}
                          nome={`planilha-de-alunos-${c.year}.pdf`}
                          rotuloBaixar="Imprimir esta turma (PDF)"
                          rotuloAbrir={null}
                          tituloCompartilhar={`Planilha de Alunos ${c.year} — ${nomeTurmaSemAno(c.name, c.year)}`}
                          classePrimario="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium dark:border-slate-700"
                          classeSecundario="rounded-md border border-slate-300 px-3 py-1.5 text-xs dark:border-slate-700"
                        />
                      </div>
                    </>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export default function TurmasPage() {
  return (
    <AdminGuard>
      <TurmasContent />
    </AdminGuard>
  );
}
