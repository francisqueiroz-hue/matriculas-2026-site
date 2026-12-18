"use client";

import { useState } from "react";
import Link from "next/link";
import { useCurrentUser } from "@/components/UserContext";
import { apiJson } from "@/lib/api-client";
import { VERSAO_TERMOS, VIGENCIA_TERMOS_TEXTO } from "@/lib/termos";

/**
 * Pede a ciência dos Termos de Uso e da Política de Privacidade vigentes ("Li e concordo").
 * Aparece a partir da vigência (lib/termos.ts) para quem ainda não confirmou essa versão; grava
 * versão, data e IP no servidor. Não bloqueia o uso do app.
 */
export function AceiteTermosBanner() {
  const user = useCurrentUser();
  const [marcado, setMarcado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aceito, setAceito] = useState(false);

  if (!user.precisaAceitarTermos || aceito) return null;

  async function confirmar() {
    setEnviando(true);
    setErro(null);
    try {
      await apiJson("/api/account/termos", { method: "POST", body: JSON.stringify({ versao: VERSAO_TERMOS }) });
      setAceito(true);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível registrar. Tente de novo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div role="region" aria-label="Termos de Uso e Política de Privacidade" className="mb-4 rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-indigo-950">
      <p className="text-sm">
        <strong>Atualizamos os Termos de Uso e a Política de Privacidade</strong> (vigentes desde {VIGENCIA_TERMOS_TEXTO}).
        Leia os{" "}
        <Link href="/termos" target="_blank" className="font-semibold underline">
          Termos de Uso
        </Link>{" "}
        e a{" "}
        <Link href="/privacidade" target="_blank" className="font-semibold underline">
          Política de Privacidade
        </Link>
        .
      </p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0"
            checked={marcado}
            onChange={(e) => setMarcado(e.target.checked)}
          />
          <span>Li e concordo com os Termos de Uso e a Política de Privacidade.</span>
        </label>
        <button
          type="button"
          onClick={confirmar}
          disabled={!marcado || enviando}
          className="shrink-0 rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {enviando ? "Registrando…" : "Confirmar"}
        </button>
      </div>
      {erro && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {erro}
        </p>
      )}
    </div>
  );
}
