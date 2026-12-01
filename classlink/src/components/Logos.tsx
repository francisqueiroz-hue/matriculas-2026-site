import Image from "next/image";
import { GorroNatal } from "@/components/GorroNatal";

// Logos institucionais. Dimensões = tamanho real dos arquivos em /public/logos,
// para o navegador reservar o espaço certo (sem salto de layout).
// A altura visual é controlada por `className` (ex.: "h-8").
// Em dezembro ganham um gorro de Natal decorativo (ver GorroNatal); os arquivos
// das logos e os PDFs oficiais não mudam.
type Props = { className?: string };

export function LogoEspacoKids({ className = "h-8" }: Props) {
  return (
    <span className="relative inline-flex shrink-0">
      <Image
        src="/logos/logo-espaco-kids.png"
        alt="Espaço Kids"
        width={366}
        height={164}
        className={`${className} w-auto object-contain`}
      />
      <GorroNatal logo="kids" />
    </span>
  );
}

export function LogoInstitutoFokus({ className = "h-8" }: Props) {
  return (
    <span className="relative inline-flex shrink-0">
      <Image
        src="/logos/logo-instituto-fokus.png"
        alt="Instituto Fokus"
        width={189}
        height={188}
        className={`${className} w-auto object-contain`}
      />
      <GorroNatal logo="fokus" />
    </span>
  );
}
