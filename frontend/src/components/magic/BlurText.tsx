import { motion, useReducedMotion } from "motion/react";

// Título que entra palavra por palavra saindo do desfoque
// (adaptado do BlurText da React Bits). Cada linha é um item de `lines`.
export function BlurText({ lines, className = "", delay = 0 }: { lines: string[]; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  let index = 0;
  return (
    <span className={className} aria-label={lines.join(" ")}>
      {lines.map((line, li) => (
        <span key={li} className="block lg:whitespace-nowrap" aria-hidden="true">
          {line.split(" ").map((word) => {
            const i = index++;
            return (
              <motion.span
                key={i}
                className="inline-block pr-[0.25em] last:pr-0"
                initial={reduce ? false : { opacity: 0, filter: "blur(12px)", y: 18 }}
                animate={{ opacity: 1, filter: "blur(0px)", y: 0 }}
                transition={{ duration: 0.7, delay: delay + i * 0.09, ease: [0.16, 1, 0.3, 1] }}
              >
                {word}
              </motion.span>
            );
          })}
        </span>
      ))}
    </span>
  );
}
