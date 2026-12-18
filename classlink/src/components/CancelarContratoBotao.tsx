"use client";

import { useState } from "react";
import { apiJson } from "@/lib/api-client";

/**
 * Ícone de cancelar/reativar o envio do contrato (aluno não irá se rematricular).
 * Só aparece nas telas da administração (direção/secretaria). Não apaga aluno nem histórico.
 */
export function CancelarContratoBotao({
  contratoId,
  nomeAluno,
  cancelado,
  onMudou,
  onErro,
}: {
  contratoId: string;
  nomeAluno: string;
  cancelado: boolean;
  onMudou: () => void;
  onErro?: (mensagem: string) => void;
}) {
  const [salvando, setSalvando] = useState(false);

  async function agir() {
    if (cancelado) {
      if (!confirm(`Reenviar o contrato de ${nomeAluno} usando os dados já guardados?\n\nÉ o mesmo contrato, com cadastro, dados preenchidos e PDFs preservados — nada para redigitar. Ele volta a aparecer para a família assinar e ela é avisada no app.`)) return;
    } else {
      const motivo = prompt(
        `Cancelar o envio do contrato de ${nomeAluno} porque não irá se rematricular?\n\n` +
          "O contrato some para a família e não poderá ser assinado nem reenviado. " +
          "Aluno, arquivos e histórico NÃO são apagados, e dá para reativar depois.\n\n" +
          "Motivo (opcional):",
        "",
      );
      if (motivo === null) return;
      setSalvando(true);
      try {
        await apiJson(`/api/admin/contratos/${contratoId}/cancelamento`, {
          method: "PATCH",
          body: JSON.stringify({ acao: "CANCELAR", motivo: motivo.trim() || undefined }),
        });
        onMudou();
      } catch (err) {
        onErro?.(err instanceof Error ? err.message : "Erro ao cancelar o envio do contrato");
      } finally {
        setSalvando(false);
      }
      return;
    }
    setSalvando(true);
    try {
      await apiJson(`/api/admin/contratos/${contratoId}/cancelamento`, {
        method: "PATCH",
        body: JSON.stringify({ acao: "REATIVAR" }),
      });
      onMudou();
    } catch (err) {
      onErro?.(err instanceof Error ? err.message : "Erro ao reenviar o contrato");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <button
      type="button"
      disabled={salvando}
      onClick={agir}
      title={cancelado ? "Reenviar contrato com os dados guardados" : "Cancelar envio — não irá se rematricular"}
      aria-label={cancelado ? `Reenviar contrato de ${nomeAluno} com os dados guardados` : `Cancelar envio do contrato de ${nomeAluno}: não irá se rematricular`}
      className={`inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 ${
        cancelado
          ? "border border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 focus-visible:outline-emerald-600"
          : "border border-red-200 bg-white text-red-700 hover:bg-red-50 focus-visible:outline-red-600"
      }`}
    >
      <span aria-hidden="true" className="text-base leading-none">{cancelado ? "↩" : "⊘"}</span>
      {salvando ? "Salvando…" : cancelado ? "Reenviar (dados guardados)" : "Não irá se rematricular"}
    </button>
  );
}
