import { useEffect, useRef } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";

// Número que conta até o valor quando entra na tela (adaptado do Number Ticker da Magic UI).
// Escreve direto no DOM a cada quadro, sem re-renderizar o React.
export function NumberTicker({ value, className = "" }: { value: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  const fmt = (n: number) => Math.round(n).toLocaleString("pt-BR");

  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    if (reduce) {
      el.textContent = fmt(value);
      return;
    }
    const controls = animate(0, value, {
      duration: 1.6,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (n) => (el.textContent = fmt(n)),
    });
    return () => controls.stop();
  }, [inView, value, reduce]);

  return (
    <span ref={ref} className={`tabular-nums ${className}`}>
      {fmt(0)}
    </span>
  );
}
