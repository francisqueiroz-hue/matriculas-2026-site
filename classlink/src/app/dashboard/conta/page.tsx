"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useCurrentUser } from "@/components/UserContext";
import { apiJson } from "@/lib/api-client";
import { limparCachesDoApp } from "@/lib/logout-client";
import { AvisosWhatsAppEquipe } from "@/components/AvisosWhatsAppEquipe";
import { NomeParaFamilias } from "@/components/NomeParaFamilias";
import { NotificacoesAparelho } from "@/components/NotificacoesAparelho";

export default function ContaPage() {
  const user = useCurrentUser();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState(false);
  const [pwLoading, setPwLoading] = useState(false);

  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailLoading, setEmailLoading] = useState(false);

  async function handleAddEmail(e: React.FormEvent) {
    e.preventDefault();
    setEmailError(null);
    setEmailLoading(true);
    try {
      await apiJson("/api/account/update-email", { method: "POST", body: JSON.stringify({ email: newEmail, currentPassword: emailPassword }) });
      setEmailPassword("");
      router.refresh();
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : "Erro ao salvar e-mail");
    } finally {
      setEmailLoading(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(false);
    setPwLoading(true);
    try {
      await apiJson("/api/account/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setPwSuccess(true);
      router.refresh(); // tira o aviso de senha provisória
    } catch (err) {
      setPwError(err instanceof Error ? err.message : "Erro ao trocar senha");
    } finally {
      setPwLoading(false);
    }
  }

  async function handleDelete(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiJson("/api/account/delete", { method: "POST", body: JSON.stringify({ password }) });
      // Conta excluída: apaga as caches do app neste aparelho (não lança erro).
      await limparCachesDoApp();
      router.push("/login");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir conta");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-lg space-y-6">
      <div>
        <h1 className="text-xl font-bold">Minha conta</h1>
        <p className="mt-1 text-sm text-slate-500">
          {user.name}
          {user.email ? ` · ${user.email}` : ""}
        </p>
        <p className="text-sm text-slate-500">{user.schoolName}</p>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="font-semibold">Privacidade e termos</h2>
        <p className="mt-1 text-sm text-slate-500">
          Consulte os documentos publicados quando quiser. Abrir para ler não registra aceite.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href="/privacidade"
            target="_blank"
            rel="noopener"
            className="rounded-md border border-indigo-300 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950"
          >
            Política de Privacidade
          </a>
          <a
            href="/termos"
            target="_blank"
            rel="noopener"
            className="rounded-md border border-indigo-300 px-3 py-1.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300 dark:hover:bg-indigo-950"
          >
            Termos de Uso
          </a>
        </div>
      </div>

      <NotificacoesAparelho />

      {!user.email && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="font-semibold">Adicionar e-mail</h2>
          <p className="mt-1 text-sm text-slate-500">
            Sua conta ainda não tem e-mail cadastrado. Adicione um para receber comunicados também por e-mail e
            poder recuperar sua senha por lá.
          </p>
          <form onSubmit={handleAddEmail} className="mt-3 space-y-2">
            <input
              type="email"
              aria-label="Seu e-mail"
              autoComplete="email"
              required
              placeholder="seuemail@exemplo.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="password"
              aria-label="Sua senha atual"
              autoComplete="current-password"
              required
              placeholder="Sua senha atual (para confirmar)"
              value={emailPassword}
              onChange={(e) => setEmailPassword(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            {emailError && <p className="text-sm text-red-600">{emailError}</p>}
            <button
              type="submit"
              disabled={emailLoading}
              className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {emailLoading ? "Salvando..." : "Salvar e-mail"}
            </button>
          </form>
        </div>
      )}

      {(user.role === "ADMIN" || user.role === "STAFF") && <NomeParaFamilias />}

      {(user.role === "ADMIN" || user.role === "STAFF") && <AvisosWhatsAppEquipe />}

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <h2 id="trocar-senha" className="scroll-mt-20 font-semibold">Trocar senha</h2>
        <form onSubmit={handleChangePassword} className="mt-3 space-y-2">
          <input
            type="password"
            aria-label="Senha atual"
            autoComplete="current-password"
            required
            placeholder="Senha atual"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          <input
            type="password"
            aria-label="Nova senha"
            autoComplete="new-password"
            required
            minLength={8}
            placeholder="Nova senha (mín. 8 caracteres)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
          {pwError && <p className="text-sm text-red-600">{pwError}</p>}
          {pwSuccess && <p className="text-sm text-green-600">Senha alterada com sucesso.</p>}
          <button
            type="submit"
            disabled={pwLoading}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {pwLoading ? "Salvando..." : "Salvar nova senha"}
          </button>
        </form>
      </div>

      <div className="rounded-xl border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950/40">
        <h2 className="font-semibold text-red-700 dark:text-red-400">Excluir minha conta</h2>
        <p className="mt-1 text-sm text-red-700/80 dark:text-red-300/80">
          Conforme a LGPD, você pode solicitar a exclusão dos seus dados a qualquer momento. Seus dados de
          identificação serão anonimizados e o acesso ao app será encerrado. Mensagens e avisos já publicados são
          mantidos de forma anonimizada para preservar o histórico da turma.
        </p>
        <p className="mt-2 text-sm text-red-700/80 dark:text-red-300/80">
          Como a escola trata os seus dados e os do aluno:{" "}
          <a href="/privacidade" target="_blank" rel="noopener" className="font-medium underline">
            Política de Privacidade
          </a>
          .
        </p>

        {!confirming ? (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="mt-3 rounded-md border border-red-400 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-100 dark:text-red-300"
          >
            Quero excluir minha conta
          </button>
        ) : (
          <form onSubmit={handleDelete} className="mt-3 space-y-2">
            <input
              type="password"
              aria-label="Confirme sua senha"
              autoComplete="current-password"
              required
              placeholder="Confirme sua senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-md border border-red-300 px-3 py-2 text-sm dark:border-red-800 dark:bg-slate-900"
            />
            {error && <p className="text-sm text-red-700">{error}</p>}
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={loading}
                className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {loading ? "Excluindo..." : "Confirmar exclusão"}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm dark:border-slate-700"
              >
                Cancelar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
