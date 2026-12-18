"use client";

/**
 * Renovação de sessão em andamento (uma só por vez: vários 401 ao mesmo tempo esperam a
 * mesma) e trava usada pelo logout, para que nenhuma renovação reabra a sessão enquanto
 * a pessoa sai da conta.
 */
let renovacaoEmAndamento: Promise<boolean> | null = null;
let renovacaoSuspensa = false;

function renovarSessao(): Promise<boolean> {
  if (renovacaoSuspensa) return Promise.resolve(false);
  if (!renovacaoEmAndamento) {
    renovacaoEmAndamento = fetch("/api/auth/refresh", { method: "POST", credentials: "include", signal: sinalComTempoLimite(TEMPO_LIMITE_API_MS) })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        renovacaoEmAndamento = null;
      });
  }
  return renovacaoEmAndamento;
}

/** Logout: impede novas renovações (ou volta a permitir, se o logout não se confirmou). */
export function suspenderRenovacaoDeSessao(suspensa: boolean) {
  renovacaoSuspensa = suspensa;
}

/** Espera a renovação que já estava em andamento terminar (o logout só sai depois dela). */
export async function aguardarRenovacaoEmAndamento(): Promise<void> {
  if (renovacaoEmAndamento) await renovacaoEmAndamento;
}

/**
 * Tempo máximo de espera de uma chamada (auditoria 18/12/2026): com internet ruim a tela
 * mostrava "carregando" sem fim. Leitura (GET) espera até 25 s; gravações têm mais folga porque
 * algumas rodam até 60 s no servidor (lote de contratos, boletos do ano, Banco Inter); envio
 * de arquivo (FormData), mais ainda.
 */
export const TEMPO_LIMITE_API_MS = 25_000;
export const TEMPO_LIMITE_GRAVACAO_MS = 75_000;
export const TEMPO_LIMITE_ENVIO_ARQUIVO_MS = 120_000;
export const MENSAGEM_TEMPO_ESGOTADO = "Sem conexão ou o servidor demorou a responder. Confira a internet e tente de novo.";

/** Sinal que aborta no tempo limite, somado ao sinal de quem chamou (se houver). */
export function sinalComTempoLimite(ms: number, sinalDeQuemChamou?: AbortSignal | null): AbortSignal | undefined {
  if (typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") return sinalDeQuemChamou ?? undefined;
  const limite = AbortSignal.timeout(ms);
  if (!sinalDeQuemChamou) return limite;
  // Navegador antigo sem AbortSignal.any: respeita o sinal de quem chamou, sem tempo limite.
  return typeof AbortSignal.any === "function" ? AbortSignal.any([sinalDeQuemChamou, limite]) : sinalDeQuemChamou;
}

/** Erro de tempo esgotado vira mensagem clara; cancelamento pedido por quem chamou segue igual. */
function traduzirErroDeRede(err: unknown, sinalDeQuemChamou?: AbortSignal | null): unknown {
  if (sinalDeQuemChamou?.aborted) return err;
  if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return new Error(MENSAGEM_TEMPO_ESGOTADO);
  }
  return err;
}

/** Fetch autenticado por cookie, com uma tentativa de refresh automático em caso de 401. */
export async function apiFetch(path: string, init?: RequestInit) {
  const metodo = (init?.method ?? "GET").toUpperCase();
  const tempo =
    init?.body instanceof FormData
      ? TEMPO_LIMITE_ENVIO_ARQUIVO_MS
      : metodo === "GET" || metodo === "HEAD"
        ? TEMPO_LIMITE_API_MS
        : TEMPO_LIMITE_GRAVACAO_MS;
  const doFetch = () =>
    fetch(path, {
      ...init,
      signal: sinalComTempoLimite(tempo, init?.signal),
      credentials: "include",
      headers: { ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}), ...init?.headers },
    }).catch((err: unknown) => {
      throw traduzirErroDeRede(err, init?.signal);
    });

  let response = await doFetch();

  if (response.status === 401 && path !== "/api/auth/refresh" && path !== "/api/auth/login") {
    if (await renovarSessao()) {
      response = await doFetch();
    }
  }

  return response;
}

export async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(path, init);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error ?? `Erro ${response.status}`);
  }
  return data as T;
}
