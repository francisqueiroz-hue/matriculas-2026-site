"use client";

import { useSyncExternalStore } from "react";
import { ehEpocaDeNatal } from "@/lib/natal";

// Posição do gorro em % do tamanho da logo, para acompanhar qualquer altura (h-8, h-16…).
const POSICOES = {
  // Sobre a "cabeça" do binóculo do Instituto Fokus.
  fokus: "left-[24%] -top-[27%] w-[45%] -rotate-12",
  // Sobre a cabeça do menino do Espaço Kids.
  kids: "left-[16%] -top-[9%] w-[21%] -rotate-[14deg]",
} as const;

const nadaMuda = () => () => {};

/**
 * Gorro de Natal decorativo sobre a logo. Aparece só em dezembro (horário de
 * Brasília). No servidor não é desenhado, então a página nunca "congela" a data
 * do build: quem decide é o relógio do aparelho, a cada abertura.
 */
export function GorroNatal({ logo }: { logo: keyof typeof POSICOES }) {
  const mostrar = useSyncExternalStore(nadaMuda, () => ehEpocaDeNatal(), () => false);
  if (!mostrar) return null;
  return (
    <svg
      viewBox="0 0 100 80"
      aria-hidden="true"
      focusable="false"
      data-gorro-natal={logo}
      className={`pointer-events-none absolute h-auto select-none drop-shadow-sm ${POSICOES[logo]}`}
    >
      <path d="M12 62 Q22 18 60 9 Q86 3 90 30 Q80 20 68 24 Q66 44 86 62 Z" fill="#d62828" />
      <path d="M60 9 Q86 3 90 30 Q80 20 68 24 Q62 14 60 9 Z" fill="#b51f1f" />
      <rect x="5" y="55" width="88" height="17" rx="8.5" fill="#fff" stroke="#d1d5db" strokeWidth="1.5" />
      <circle cx="89" cy="33" r="9" fill="#fff" stroke="#d1d5db" strokeWidth="1.5" />
    </svg>
  );
}
