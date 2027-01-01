"use client";

import { useEffect, useState } from "react";
import { useCurrentUser } from "@/components/UserContext";
import { perfilAcessoDe, podePublicar } from "@/lib/equipe";
import { apiJson } from "@/lib/api-client";
import { juntarPaginas } from "@/lib/paginacao";
import { PostCard, type PostItem } from "@/components/PostCard";
import { PostComposer } from "@/components/PostComposer";
import { IndiqueFamiliaCard } from "@/components/IndiqueFamiliaCard";
import { FiltroAnoArquivo } from "@/components/FiltroAnoArquivo";
import { anoLetivoCorrente } from "@/lib/ano-letivo";

type PaginaPosts = { posts: PostItem[]; nextCursor: string | null };

export default function MuralPage() {
  const user = useCurrentUser();
  const [posts, setPosts] = useState<PostItem[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [carregandoMais, setCarregandoMais] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Mural abre no ano corrente: aviso/cardápio de ano anterior é arquivo, só aparece
  // se a equipe escolher o ano arquivado (ou "Todos") no filtro.
  const [anoArquivo, setAnoArquivo] = useState(String(anoLetivoCorrente()));
  const equipe = user.role !== "GUARDIAN";

  useEffect(() => {
    apiJson<PaginaPosts>(`/api/posts${equipe && anoArquivo ? `?ano=${anoArquivo}` : ""}`)
      .then((data) => {
        setPosts(data.posts);
        setNextCursor(data.nextCursor);
      })
      .catch(() => setErro("Não foi possível carregar os avisos. Atualize a página."));
  }, [equipe, anoArquivo]);

  async function carregarMais() {
    if (!nextCursor || carregandoMais) return;
    setCarregandoMais(true);
    setErro(null);
    try {
      const data = await apiJson<PaginaPosts>(
        `/api/posts?cursor=${encodeURIComponent(nextCursor)}${equipe && anoArquivo ? `&ano=${anoArquivo}` : ""}`,
      );
      setPosts((prev) => juntarPaginas(prev ?? [], data.posts));
      setNextCursor(data.nextCursor);
    } catch {
      setErro("Não foi possível carregar mais avisos. Tente novamente.");
    } finally {
      setCarregandoMais(false);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">Mural de avisos</h1>

      <IndiqueFamiliaCard />

      {equipe && <FiltroAnoArquivo ano={anoArquivo} onChange={setAnoArquivo} />}

      {podePublicar(perfilAcessoDe(user)) && (
        <PostComposer onCreated={(post) => setPosts((prev) => [post, ...(prev ?? [])])} />
      )}

      {posts === null && !erro && <p className="text-sm text-slate-500">Carregando avisos...</p>}
      {posts?.length === 0 && <p className="text-sm text-slate-500">Nenhum aviso publicado ainda.</p>}

      <div className="space-y-3">
        {posts?.map((post) => (
          <PostCard
            key={post.id}
            post={post}
            onDeleted={(id) => setPosts((prev) => prev?.filter((p) => p.id !== id) ?? null)}
          />
        ))}
      </div>

      {erro && (
        <p role="alert" className="text-sm text-red-600">
          {erro}
        </p>
      )}

      {nextCursor && (
        <button
          type="button"
          onClick={carregarMais}
          disabled={carregandoMais}
          className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          {carregandoMais ? "Carregando..." : "Carregar mais avisos"}
        </button>
      )}
    </div>
  );
}
