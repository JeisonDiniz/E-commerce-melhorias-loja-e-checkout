// Capa provisória para produto sem foto: monograma com as iniciais do nome
// (ex. "Calça Cargo" -> "CC") sobre um degradê tingido pela cor principal
// do produto. Some sozinho assim que o produto ganha imagem pelo painel admin.
function initials(name: string): string {
  const words = name.split(/\s+/).filter((w) => w.length > 2);
  return (words.length ? words : [name]).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

const SIZE_CLASSES = {
  sm: "text-base",
  md: "text-2xl",
  lg: "text-6xl sm:text-7xl",
  xl: "text-8xl sm:text-9xl",
};

export function ProductPlaceholder({
  name,
  color,
  size = "lg",
}: {
  name: string;
  color?: string;
  size?: keyof typeof SIZE_CLASSES;
}) {
  const tint = color ?? "var(--text-muted)";
  return (
    <div
      role="img"
      aria-label={`${name} (sem foto)`}
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[var(--surface-muted)]"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background: `radial-gradient(120% 80% at 30% 0%, color-mix(in srgb, ${tint} 38%, transparent), transparent 65%),
                       radial-gradient(90% 70% at 100% 100%, color-mix(in srgb, ${tint} 22%, transparent), transparent 70%)`,
        }}
      />
      <span
        aria-hidden="true"
        className={`relative font-display leading-none text-[color-mix(in_srgb,var(--text-primary)_14%,transparent)] ${SIZE_CLASSES[size]}`}
      >
        {initials(name)}
      </span>
    </div>
  );
}
