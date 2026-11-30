import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { COLLECTIONS, coverOf, findCollection } from "../../data/collections";
import { useCatalog } from "../../hooks/useCatalog";
import { ProductCard } from "../../components/product/ProductCard";
import { CollectionCard } from "../../components/collection/CollectionCard";
import { BlurText } from "../../components/magic/BlurText";
import { Reveal } from "../../components/magic/Reveal";
import { EmptyState } from "../../components/ui/EmptyState";
import { formatCurrency } from "../../utils/currency";

const EASE = [0.16, 1, 0.3, 1] as const;

export function CollectionPage() {
  const { slug = "" } = useParams();
  const collection = findCollection(slug);
  const { products, loading } = useCatalog();
  const reduce = useReducedMotion();

  const items = useMemo(() => (collection ? products.filter(collection.match) : []), [collection, products]);
  const others = useMemo(
    () =>
      COLLECTIONS.filter((c) => c.slug !== slug)
        .map((c) => ({ collection: c, items: products.filter(c.match) }))
        .filter((c) => c.items.length > 0)
        .slice(0, 3),
    [slug, products],
  );

  if (!collection) {
    return (
      <div className="mx-auto max-w-xl py-20 text-center">
        <EmptyState title="Coleção não encontrada" description="Ela pode ter mudado de nome." />
        <Link to="/colecoes" className="mt-6 inline-block text-sm underline underline-offset-4">
          Ver todas as coleções
        </Link>
      </div>
    );
  }

  const covers = items.map(coverOf).filter(Boolean).slice(0, 3) as string[];
  const prices = items.map((p) => p.base_price);

  return (
    <div className="mx-auto max-w-[1400px]">
      {/* Cabeçalho: texto + leque de fotos dos produtos da coleção */}
      <section className="grid items-center gap-12 pb-16 pt-4 lg:grid-cols-[1fr_1fr] lg:pb-24">
        <div>
          <nav aria-label="Trilha" className="text-sm text-[var(--text-muted)]">
            <Link to="/colecoes" className="hover:text-[var(--ink)]">
              Coleções
            </Link>
            <span className="mx-2">/</span>
            <span className="text-[var(--text-secondary)]">{collection.name}</span>
          </nav>
          <h1 className="mt-5 font-display text-[clamp(2.75rem,7vw,5.5rem)]">
            <BlurText key={slug} lines={[collection.name]} />
          </h1>
          <p className="mt-5 max-w-[46ch] text-lg leading-relaxed text-[var(--text-secondary)]">
            {collection.description}
          </p>
          {!loading && items.length > 0 && (
            <dl className="mt-8 flex gap-10">
              <div>
                <dt className="text-sm text-[var(--text-muted)]">Produtos</dt>
                <dd className="mt-1 font-display text-3xl">{items.length}</dd>
              </div>
              <div>
                <dt className="text-sm text-[var(--text-muted)]">A partir de</dt>
                <dd className="mt-1 font-display text-3xl">{formatCurrency(Math.min(...prices))}</dd>
              </div>
            </dl>
          )}
        </div>

        <div className="relative mx-auto flex h-[340px] w-full max-w-[520px] items-center justify-center sm:h-[440px]">
          {loading ? (
            <div className="skeleton h-full w-2/3 rounded-[2rem]" />
          ) : (
            covers.map((src, i) => {
              const rot = [-9, 0, 9][i] ?? 0;
              const x = ["-38%", "0%", "38%"][i] ?? "0%";
              return (
                <motion.img
                  key={`${slug}-${src}`}
                  src={src}
                  alt=""
                  initial={reduce ? false : { opacity: 0, y: 60, rotate: 0, x: "0%" }}
                  animate={{ opacity: 1, y: i === 1 ? -16 : 12, rotate: rot, x }}
                  transition={{ duration: 0.9, delay: 0.15 + i * 0.1, ease: EASE }}
                  whileHover={reduce ? undefined : { y: i === 1 ? -30 : -4, rotate: rot * 0.4, zIndex: 5 }}
                  className={`absolute aspect-[4/5] w-[46%] rounded-[1.75rem] border-4 border-[var(--surface-page)] object-cover shadow-2xl ${
                    i === 1 ? "z-[2]" : "z-[1]"
                  }`}
                />
              );
            })
          )}
        </div>
      </section>

      {/* Produtos */}
      <section aria-label={`Produtos da coleção ${collection.name}`}>
        {loading ? (
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="skeleton aspect-[4/5] rounded-3xl" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState title="Nenhum produto nesta coleção ainda" />
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 xl:grid-cols-4">
            {items.map((p, i) => (
              <Reveal key={p.id} i={i % 8}>
                <ProductCard product={p} />
              </Reveal>
            ))}
          </div>
        )}
      </section>

      {/* Outras coleções */}
      {others.length > 0 && (
        <section className="mt-24 border-t border-[var(--border-hairline)] pt-14" aria-labelledby="outras-t">
          <div className="flex items-end justify-between gap-4">
            <h2 id="outras-t" className="font-display text-3xl md:text-4xl">
              Outras coleções
            </h2>
            <Link
              to="/colecoes"
              className="text-sm text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--ink)] hover:underline"
            >
              Ver todas
            </Link>
          </div>
          <div className="-mx-4 mt-8 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:px-0">
            {others.map(({ collection: c, items: its }) => (
              <div key={c.slug} className="w-[82%] shrink-0 snap-start md:w-auto">
                <CollectionCard collection={c} products={its} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
