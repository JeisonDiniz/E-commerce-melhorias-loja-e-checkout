import type { ReactNode } from "react";

// Faixa em rolagem contínua (adaptado do Marquee da Magic UI).
// O conteúdo é repetido para o loop não ter "buraco"; as cópias extras
// ficam ocultas para leitores de tela. Pausa ao passar o mouse.
export function Marquee({
  children,
  repeat = 4,
  duration = 40,
  className = "",
}: {
  children: ReactNode;
  repeat?: number;
  duration?: number;
  className?: string;
}) {
  return (
    <div
      className={`group flex overflow-hidden [--gap:2.5rem] [gap:var(--gap)] ${className}`}
      style={{ ["--duration" as string]: `${duration}s` }}
    >
      {Array.from({ length: repeat }, (_, i) => (
        <div
          key={i}
          aria-hidden={i > 0}
          className="animate-marquee flex shrink-0 items-center justify-around [gap:var(--gap)] group-hover:[animation-play-state:paused]"
        >
          {children}
        </div>
      ))}
    </div>
  );
}
