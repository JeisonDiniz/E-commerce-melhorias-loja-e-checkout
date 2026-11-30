import { useMemo } from "react";
import { COLLECTIONS } from "../../data/collections";
import { useCatalog } from "../../hooks/useCatalog";
import { CollectionCard } from "../../components/collection/CollectionCard";
import { BlurText } from "../../components/magic/BlurText";
import { Reveal } from "../../components/magic/Reveal";
import { EmptyState } from "../../components/ui/EmptyState";

export function CollectionsPage() {
  const { products, loading, error } = useCatalog();

  const collections = useMemo(
    () =>
      COLLECTIONS.map((c) => ({ collection: c, items: products.filter(c.match) })).filter((c) => c.items.length > 0),
    [products],
  );

  return (
    <div className="mx-auto max-w-[1400px]">
      <header className="max-w-3xl pb-12 pt-6 md:pb-16">
        <h1 className="font-display text-[clamp(2.75rem,7vw,5.5rem)]">
          <BlurText lines={["Coleções"]} />
        </h1>
        <p className="mt-5 max-w-[48ch] text-lg leading-relaxed text-[var(--text-secondary)]">
          O catálogo separado por marca e por estação. Escolha um clima e veja só o que combina com ele.
        </p>
      </header>

      {error ? (
        <EmptyState
          title="Não foi possível carregar as coleções"
          description="Verifique se o back-end está rodando e recarregue a página."
        />
      ) : loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="skeleton aspect-[21/9] rounded-[2rem] md:col-span-2" />
          <div className="skeleton aspect-[4/3] rounded-[2rem]" />
          <div className="skeleton aspect-[4/3] rounded-[2rem]" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 md:gap-5">
          {collections.map(({ collection, items }, i) => (
            <Reveal key={collection.slug} i={i} className={i === 0 ? "md:col-span-2" : ""}>
              <CollectionCard collection={collection} products={items} featured={i === 0} />
            </Reveal>
          ))}
        </div>
      )}
    </div>
  );
}
