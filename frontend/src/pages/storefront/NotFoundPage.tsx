import { Link } from "react-router-dom";
import { IconArrowRight } from "../../components/ui/icons";

export function NotFoundPage() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center py-24 text-center">
      <p className="font-display text-[clamp(6rem,20vw,11rem)] leading-none text-[var(--brand)]">404</p>
      <h1 className="mt-4 font-display text-3xl">Página não encontrada</h1>
      <p className="mt-3 text-[var(--text-secondary)]">O endereço pode ter mudado ou o produto saiu do catálogo.</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          to="/"
          className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink)] px-6 text-sm font-medium text-[var(--on-ink)]"
        >
          Voltar ao início
          <IconArrowRight width={15} height={15} />
        </Link>
        <Link to="/colecoes" className="inline-flex h-11 items-center rounded-full border border-[var(--border-strong)] px-6 text-sm font-medium">
          Ver coleções
        </Link>
      </div>
    </div>
  );
}
