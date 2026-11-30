import { Link } from "react-router-dom";
import type { Collection } from "../../data/collections";
import { coverOf } from "../../data/collections";
import type { Product } from "../../types";
import { IconArrowRight } from "../ui/icons";

// Card de coleção: mosaico com as fotos de 3 produtos dela + nome e contagem.
export function CollectionCard({
  collection,
  products,
  featured = false,
}: {
  collection: Collection;
  products: Product[];
  featured?: boolean;
}) {
  const covers = products.map(coverOf).filter(Boolean).slice(0, featured ? 4 : 3) as string[];

  return (
    <Link
      to={`/colecoes/${collection.slug}`}
      className="group flex h-full flex-col overflow-hidden rounded-[2rem] border border-[var(--border-hairline)] bg-[var(--surface-card)] p-2 transition-colors hover:border-[var(--border-strong)]"
    >
      <div className={`grid gap-2 ${featured ? "aspect-[4/3] grid-cols-2 grid-rows-2 md:aspect-[21/7] md:grid-cols-4 md:grid-rows-1" : "aspect-[4/3] grid-cols-3 grid-rows-2"}`}>
        {covers.map((src, i) => (
          <div
            key={src}
            className={`overflow-hidden rounded-[1.5rem] bg-[var(--surface-muted)] ${i === 0 && !featured ? "col-span-2 row-span-2" : ""}`}
          >
            <img
              src={src}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.06]"
              style={{ transitionDelay: `${i * 60}ms` }}
            />
          </div>
        ))}
      </div>
      <div className="flex items-end justify-between gap-4 px-4 pb-3 pt-5">
        <div>
          <p className="text-sm text-[var(--text-muted)]">{collection.tagline}</p>
          <h3 className={`mt-1 font-display ${featured ? "text-4xl md:text-5xl" : "text-3xl"}`}>{collection.name}</h3>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">{products.length} produtos</p>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-[var(--on-ink)] transition-all duration-300 group-hover:-rotate-45 group-hover:bg-[var(--brand)] group-hover:text-[var(--on-brand)]">
          <IconArrowRight width={17} height={17} />
        </span>
      </div>
    </Link>
  );
}
