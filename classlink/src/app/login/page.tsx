"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { apiJson } from "@/lib/api-client";
import { destinoPosLogin } from "@/lib/destino-pos-login";
import { linkPedirAcesso } from "@/lib/whatsapp-escola";
import { LogoEspacoKids, LogoInstitutoFokus } from "@/components/Logos";
import { GlassCard } from "@/components/liquid-glass/glass-card";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiJson("/api/auth/login", { method: "POST", body: JSON.stringify({ identifier, password }) });
      router.push(destinoPosLogin(searchParams.get("next")));
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao entrar");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-1 items-center justify-center overflow-hidden px-4 py-8">
      {/* Fundo azul-marinho com respiro dourado/laranja (identidade da escola)
          para o vidro do cartão refratar. */}
      <div
        aria-hidden
        className="absolute inset-0 bg-[radial-gradient(40rem_24rem_at_85%_-10%,rgba(201,162,39,0.5),transparent_60%),radial-gradient(36rem_22rem_at_-10%_110%,rgba(240,138,60,0.4),transparent_60%),linear-gradient(150deg,#081c33_0%,#14365e_45%,#1f4e79_100%)]"
      />
      <GlassCard className="relative w-full max-w-sm p-8 text-slate-800">
        <div className="mb-4 flex items-center justify-center gap-4">
          <LogoEspacoKids className="h-16" />
          <span className="h-12 w-px bg-slate-200 dark:bg-slate-800" />
          <LogoInstitutoFokus className="h-16" />
        </div>
        <h1 className="text-center text-lg font-semibold text-slate-800 dark:text-slate-100">Área da família</h1>
        <p className="mb-6 text-center text-sm text-slate-500">Comunicação entre escola e família</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-identificador" className="mb-1 block text-sm font-medium">E-mail ou telefone</label>
            <input
              id="login-identificador"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white/85 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              placeholder="voce@escola.com ou (21) 90000-0000"
            />
          </div>
          <div>
            <label htmlFor="login-senha" className="mb-1 block text-sm font-medium">Senha</label>
            <input
              id="login-senha"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-slate-300 bg-white/85 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              placeholder="••••••••"
            />
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {loading ? "Entrando..." : "Entrar"}
          </button>
          <Link href="/esqueci-senha" className="block text-center text-sm text-indigo-600 hover:underline">
            Esqueci minha senha
          </Link>
          <a
            href={linkPedirAcesso()}
            target="_blank"
            rel="noopener noreferrer"
            className="block text-center text-sm font-medium text-emerald-700 hover:underline"
          >
            Primeiro acesso? Receba sua senha pelo WhatsApp
          </a>
        </form>

        <a
          href="/matriculas"
          className="mt-6 block rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-center text-sm font-semibold text-amber-900 hover:bg-amber-100"
        >
          📣 Matrículas e rematrícula 2027 — saiba mais
        </a>

        <Link href="/privacidade" className="mt-4 block text-center text-xs text-slate-500 hover:underline">
          Política de Privacidade
        </Link>
      </GlassCard>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
