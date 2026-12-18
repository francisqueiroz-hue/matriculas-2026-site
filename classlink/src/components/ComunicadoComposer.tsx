"use client";

import { useEffect, useState } from "react";
import { useCurrentUser } from "@/components/UserContext";
import { ehGestao, perfilAcessoDe } from "@/lib/equipe";
import { apiJson } from "@/lib/api-client";

interface ClassOption {
  id: string;
  name: string;
  year: number;
}
interface StudentOption {
  id: string;
  name: string;
}

const TIPOS = [
  { value: "AUTORIZACAO_PASSEIO", label: "Passeio ou evento (a família responde Autorizo / Não autorizo)" },
  { value: "CONFIRMACAO_REUNIAO", label: "Reunião (a família confirma presença)" },
  { value: "CIRCULAR", label: "Circular (só leitura: o app registra quando a família abrir)" },
];

export function ComunicadoComposer({ onCreated }: { onCreated: () => void }) {
  const user = useCurrentUser();
  const gestao = ehGestao(perfilAcessoDe(user));
  // Gestão (direção, secretaria e coordenação) publica para a escola toda e em qualquer turma.
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [tipo, setTipo] = useState("CIRCULAR");
  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [audience, setAudience] = useState<"SCHOOL" | "CLASS" | "STUDENT">(!gestao ? "CLASS" : "SCHOOL");
  // Ano letivo: filtra o seletor de turma pelo campo year (os nomes se repetem
  // entre os anos) — mesmo padrão das páginas de Turmas e Frequência.
  const [year, setYear] = useState(new Date().getFullYear());
  const [classId, setClassId] = useState("");
  const [alunoId, setAlunoId] = useState("");
  const [prazoResposta, setPrazoResposta] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiJson<{ classes: ClassOption[] }>("/api/admin/classes")
      .then((data) => {
        setClasses(data.classes);
        if (data.classes.length && !gestao) {
          // A lista vem do ano mais novo para o mais antigo; sem gestão, a turma
          // inicial é a primeira do ano atual, não a do ano seguinte.
          const inicial = data.classes.find((c) => c.year === new Date().getFullYear()) ?? data.classes[0];
          setYear(inicial.year);
          setClassId(inicial.id);
        }
      })
      .catch(() => setError("Não foi possível carregar as turmas. Atualize a página para tentar de novo."));
  }, [gestao]);

  useEffect(() => {
    if (audience !== "STUDENT" || !classId) return;
    apiJson<{ students: StudentOption[] }>(`/api/admin/students?classId=${classId}`)
      .then((data) => setStudents(data.students))
      .catch(() => setError("Não foi possível carregar os alunos da turma. Selecione a turma de novo."));
  }, [audience, classId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiJson("/api/comunicados", {
        method: "POST",
        body: JSON.stringify({
          tipo,
          titulo,
          descricao,
          audience,
          anoLetivo: audience === "SCHOOL" ? year : undefined,
          classId: audience === "CLASS" || audience === "STUDENT" ? classId : undefined,
          alunoId: audience === "STUDENT" ? alunoId : undefined,
          prazoResposta: prazoResposta ? new Date(prazoResposta).toISOString() : undefined,
        }),
      });
      setTitulo("");
      setDescricao("");
      setPrazoResposta("");
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao publicar comunicado");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <h2 className="text-sm font-semibold text-slate-500">Novo comunicado</h2>

      <select
        aria-label="Tipo de comunicado"
        value={tipo}
        onChange={(e) => setTipo(e.target.value)}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
      >
        {TIPOS.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>

      <input
        required
        aria-label="Título do comunicado"
        placeholder="Título"
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
      />
      <textarea
        required
        aria-label="Descrição do comunicado"
        placeholder="Descrição"
        value={descricao}
        onChange={(e) => setDescricao(e.target.value)}
        rows={3}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
      />

      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Quem recebe"
          value={audience}
          onChange={(e) => {
            const value = e.target.value as "SCHOOL" | "CLASS" | "STUDENT";
            setAudience(value);
            setAlunoId("");
            if (value === "SCHOOL") setClassId("");
          }}
          className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          {gestao && <option value="SCHOOL">Toda a escola</option>}
          <option value="CLASS">Turma específica</option>
          <option value="STUDENT">Aluno individual (aos responsáveis)</option>
        </select>

        {(
          <select
            aria-label="Ano letivo"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              // Limpa a turma e o aluno escolhidos: podem ser do outro ano.
              setClassId("");
              setAlunoId("");
            }}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            {Array.from(new Set([new Date().getFullYear(), new Date().getFullYear() + 1, ...classes.map((c) => c.year)]))
              .filter((y) => y >= new Date().getFullYear())
              .sort((a, b) => a - b)
              .map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
          </select>
        )}

        {(audience === "CLASS" || audience === "STUDENT") && (
          <select
            required
            aria-label="Turma"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setAlunoId("");
            }}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">Selecione a turma</option>
            {classes
              .filter((c) => c.year === year)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        )}

        {audience === "STUDENT" && (
          <select
            required
            aria-label="Aluno"
            value={alunoId}
            onChange={(e) => setAlunoId(e.target.value)}
            disabled={!classId}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="">Selecione o aluno</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        )}

        <label className="flex items-center gap-2 text-xs text-slate-500">
          Prazo de resposta (opcional)
          <input
            type="datetime-local"
            value={prazoResposta}
            onChange={(e) => setPrazoResposta(e.target.value)}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </label>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {loading ? "Publicando..." : "Publicar comunicado"}
      </button>
    </form>
  );
}
