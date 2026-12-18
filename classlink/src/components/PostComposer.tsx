"use client";

import { useEffect, useState } from "react";
import { useCurrentUser } from "@/components/UserContext";
import { ehGestao, perfilAcessoDe } from "@/lib/equipe";
import { apiJson } from "@/lib/api-client";
import { uploadMediaFile } from "@/lib/upload-client";
import { converterPdfEmImagens, mensagemErroPdf } from "@/lib/pdf-para-imagens";
import { MAX_BYTES_VIDEO, MAX_PAGINAS_PDF, tipoDoAnexo, type TipoAnexoAviso } from "@/lib/midia-aviso";
import type { PostItem } from "@/components/PostCard";

interface ClassOption {
  id: string;
  name: string;
  year: number;
}

export function PostComposer({ onCreated }: { onCreated: (post: PostItem) => void }) {
  const user = useCurrentUser();
  const gestao = ehGestao(perfilAcessoDe(user));
  // Gestão (direção, secretaria e coordenação) publica para a escola toda e em qualquer turma.
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"SCHOOL" | "CLASS">(!gestao ? "CLASS" : "SCHOOL");
  // Ano letivo: filtra o seletor de turma pelo campo year (os nomes se repetem
  // entre os anos) — mesmo padrão das páginas de Turmas e Frequência.
  const [year, setYear] = useState(new Date().getFullYear());
  const [classId, setClassId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  // Progresso do envio direto de arquivos grandes (vídeos); null = sem barra.
  const [progresso, setProgresso] = useState<number | null>(null);
  // Etapa visível durante o envio (conversão do PDF, envio das páginas).
  const [etapa, setEtapa] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);

  function escolherArquivo(arquivo: File | null) {
    setError(null);
    if (!arquivo) return setFile(null);
    const tipo = tipoDoAnexo(arquivo);
    if (typeof tipo === "object") {
      setFile(null);
      setError(tipo.erro);
      return;
    }
    setFile(arquivo);
  }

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setProgresso(null);
    setLoading(true);
    try {
      let mediaUrl: string | undefined;
      let mediaType: TipoAnexoAviso | undefined;
      let mediaPaginas: string[] | undefined;
      let mediaNome: string | undefined;
      const tipo = file ? tipoDoAnexo(file) : null;
      if (tipo && typeof tipo === "object") throw new Error(tipo.erro);
      if (file && tipo === "pdf") {
        setEtapa("Preparando o PDF…");
        const paginas = await converterPdfEmImagens(file, (n, total) => setEtapa(`Convertendo página ${n} de ${total}…`)).catch(
          (err: unknown) => {
            throw new Error(mensagemErroPdf(err));
          },
        );
        mediaPaginas = [];
        for (const [i, pagina] of paginas.entries()) {
          setEtapa(`Enviando página ${i + 1} de ${paginas.length}…`);
          const enviada = await uploadMediaFile(pagina, { escolaId: user.schoolId }).catch((err: unknown) => {
            throw new Error(`Não foi possível enviar a página ${i + 1} do PDF: ${err instanceof Error ? err.message : String(err)}`);
          });
          mediaPaginas.push(enviada.path);
        }
        mediaType = "pdf";
        mediaNome = file.name;
        setEtapa("Publicando...");
      } else if (file) {
        const uploaded = await uploadMediaFile(file, { escolaId: user.schoolId, aoProgredir: setProgresso }).catch((err: unknown) => {
          throw new Error(`Não foi possível enviar o anexo: ${err instanceof Error ? err.message : String(err)}`);
        });
        mediaUrl = uploaded.path;
        mediaType = uploaded.mediaType;
      }

      const data = await apiJson<{ post: PostItem }>("/api/posts", {
        method: "POST",
        body: JSON.stringify({
          title,
          body,
          audience,
          anoLetivo: audience === "SCHOOL" ? year : undefined,
          classId: audience === "CLASS" ? classId : undefined,
          mediaUrl,
          mediaType,
          mediaPaginas,
          mediaNome,
        }),
      });

      onCreated(data.post);
      setTitle("");
      setBody("");
      setFile(null);
      setAberto(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao publicar");
    } finally {
      setLoading(false);
      setProgresso(null);
      setEtapa(null);
    }
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
      >
        <span aria-hidden="true">＋</span> Novo aviso
      </button>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-500">Publicar novo aviso</h2>
        <button type="button" onClick={() => setAberto(false)} className="text-xs text-slate-500 hover:underline">
          Cancelar
        </button>
      </div>
      <input
        required
        aria-label="Título do aviso"
        placeholder="Título"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
      />
      <textarea
        required
        aria-label="Mensagem do aviso"
        placeholder="Mensagem"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={3}
        className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
      />

      <div className="flex flex-wrap items-center gap-3">
        {gestao && (
          <select
            aria-label="Quem recebe"
            value={audience}
            onChange={(e) => setAudience(e.target.value as "SCHOOL" | "CLASS")}
            className="rounded-md border border-slate-300 px-2 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="SCHOOL">Toda a escola</option>
            <option value="CLASS">Turma específica</option>
          </select>
        )}

        {(
          <select
            aria-label="Ano letivo"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              // Limpa a turma escolhida: ela pode ser do outro ano.
              setClassId("");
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

        {audience === "CLASS" && (
          <select
            required
            aria-label="Turma"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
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

        <label className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 focus-within:outline focus-within:outline-2 focus-within:outline-indigo-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
          <span aria-hidden="true">📎</span>
          <span className="truncate">{file ? file.name : "Anexar foto, vídeo ou PDF"}</span>
          <input
            type="file"
            aria-label="Anexar foto, vídeo ou PDF"
            aria-describedby="dica-anexo-aviso"
            accept="image/jpeg,image/png,image/webp,image/*,video/mp4,video/quicktime,video/webm,video/*,application/pdf,.pdf"
            onChange={(e) => {
              escolherArquivo(e.target.files?.[0] ?? null);
              e.target.value = ""; // permite escolher o mesmo arquivo de novo depois de remover
            }}
            className="sr-only"
          />
        </label>
        {file && (
          <button type="button" onClick={() => setFile(null)} className="text-xs text-slate-500 hover:underline">
            Remover anexo
          </button>
        )}
      </div>
      <p id="dica-anexo-aviso" className="text-xs text-slate-500">
        Foto, vídeo (até {MAX_BYTES_VIDEO / 1024 / 1024} MB) ou PDF (até {MAX_PAGINAS_PDF} páginas). O PDF aparece no
        mural como imagem, uma por página.
      </p>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {loading
          ? etapa ?? (progresso !== null && progresso < 100 ? `Enviando arquivo… ${progresso}%` : "Publicando...")
          : "Publicar"}
      </button>
      {loading && (
        <p aria-live="polite" className="sr-only">
          {etapa ?? "Publicando"}
        </p>
      )}
    </form>
  );
}
