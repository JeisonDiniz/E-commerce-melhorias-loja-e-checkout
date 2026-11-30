import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion, useReducedMotion } from "motion/react";
import { fetchProducts } from "../../api/catalog";
import type { Product } from "../../types";
import { useCatalog } from "../../hooks/useCatalog";
import { COLLECTIONS as SHOP_COLLECTIONS } from "../../data/collections";
import { CollectionCard } from "../../components/collection/CollectionCard";
import { ProductCard } from "../../components/product/ProductCard";
import { EmptyState } from "../../components/ui/EmptyState";
import { Button } from "../../components/ui/Button";
import { IconArrowRight, IconBag, IconSearch } from "../../components/ui/icons";
import { BlurText } from "../../components/magic/BlurText";
import { Marquee } from "../../components/magic/Marquee";
import { Reveal } from "../../components/magic/Reveal";
import { SpotlightCard } from "../../components/magic/SpotlightCard";
import { formatCurrency } from "../../utils/currency";

const SIZES = ["PP", "P", "M", "G", "GG", "XG"];

// Fotos das coleções (Unsplash, ver public/img/CREDITOS.md), pelo nome da categoria.
const COLLECTIONS: { name: string; img: string }[] = [
  { name: "Moletons", img: "/img/cat-moletons.webp" },
  { name: "Calças", img: "/img/cat-calcas.webp" },
  { name: "Camisetas", img: "/img/cat-camisetas.webp" },
  { name: "Jaquetas e Casacos", img: "/img/cat-jaquetas.webp" },
  { name: "Acessórios", img: "/img/cat-acessorios.webp" },
];

const EASE = [0.16, 1, 0.3, 1] as const;

const totalStock = (p: Product) => p.variants.reduce((sum, v) => sum + (v.stock_quantity ?? 0), 0);

const chipClass = (active: boolean) =>
  `shrink-0 rounded-full border px-4 py-2 text-sm transition-colors ${
    active
      ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--on-ink)]"
      : "border-[var(--border-strong)] text-[var(--text-secondary)] hover:border-[var(--ink)] hover:text-[var(--ink)]"
  }`;

function CatalogSkeleton() {
  return (
    <div
      className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 xl:grid-cols-4"
      aria-busy="true"
      aria-label="Carregando produtos"
    >
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i}>
          <div className="skeleton aspect-[4/5] rounded-3xl" />
          <div className="skeleton mt-3 h-4 w-3/4 rounded-full" />
          <div className="skeleton mt-2 h-3 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function HomePage() {
  const reduce = useReducedMotion();
  const { products: allProducts, categories } = useCatalog();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);

  const [categoryId, setCategoryId] = useState("");
  const [search, setSearch] = useState("");
  const [size, setSize] = useState("");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [maxPrice, setMaxPrice] = useState("");

  useEffect(() => {
    setLoading(true);
    fetchProducts({ category_id: categoryId || undefined, limit: 100 })
      .then(setProducts)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [categoryId]);

  const topCategories = categories.filter((c) => !c.parent_id);

  // Quantos produtos cada categoria-mãe tem (somando as subcategorias).
  const countByTop = useMemo(() => {
    const parentOf = new Map(categories.map((c) => [c.id, c.parent_id ?? c.id]));
    const counts = new Map<string, number>();
    for (const p of allProducts) {
      const top = parentOf.get(p.category_id) ?? p.category_id;
      counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    return counts;
  }, [categories, allProducts]);

  const spotlight = useMemo(() => [...allProducts].sort((a, b) => totalStock(b) - totalStock(a))[0], [allProducts]);

  const seasonCollections = useMemo(
    () =>
      SHOP_COLLECTIONS.map((c) => ({ collection: c, items: allProducts.filter(c.match) }))
        .filter((c) => c.items.length > 0)
        .slice(0, 3),
    [allProducts],
  );

  const collections = COLLECTIONS.map((col) => ({
    ...col,
    category: topCategories.find((c) => c.name === col.name),
  })).filter((col) => col.category);

  const openCategory = (id: string) => {
    setCategoryId(id);
    document.getElementById("catalogo")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  };

  const hasFilters = Boolean(search || size || maxPrice || onlyInStock || categoryId);
  const clearFilters = () => {
    setSearch("");
    setSize("");
    setMaxPrice("");
    setOnlyInStock(false);
    setCategoryId("");
  };

  const filtered = useMemo(() => {
    return products.filter((p) => {
      if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
      if (size && !p.variants.some((v) => v.size === size)) return false;
      if (maxPrice && p.base_price > Number(maxPrice)) return false;
      if (onlyInStock && totalStock(p) <= 0) return false;
      return true;
    });
  }, [products, search, size, maxPrice, onlyInStock]);

  return (
    <div className="mx-auto max-w-[1400px]">
      {/* ================= HERO ================= */}
      <section className="relative grid items-center gap-12 pb-16 pt-4 lg:min-h-[calc(100dvh-7rem)] lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pb-20">
        <div
          aria-hidden="true"
          className="bg-grid pointer-events-none absolute inset-x-[-2rem] -top-24 bottom-0 -z-10"
        />

        <div>
          <h1 className="font-display text-[clamp(2.6rem,5vw,4.9rem)]">
            <BlurText lines={["Streetwear", "pro dia a dia"]} />
          </h1>
          <motion.p
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.45, ease: EASE }}
            className="mt-6 max-w-[40ch] text-lg leading-relaxed text-[var(--text-secondary)]"
          >
            Camisetas, calças, moletons e acessórios. Escolha tamanho e cor e receba em casa.
          </motion.p>
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.6, ease: EASE }}
            className="mt-9 flex flex-wrap items-center gap-3"
          >
            <a
              href="#catalogo"
              className="shine relative inline-flex h-12 items-center gap-2 overflow-hidden rounded-full bg-[var(--brand)] px-7 text-sm font-semibold text-[var(--on-brand)] shadow-[0_10px_30px_-10px_var(--brand)] transition-transform hover:-translate-y-0.5 active:scale-[0.98]"
            >
              Ver catálogo
              <IconArrowRight width={16} height={16} />
            </a>
            <Link
              to="/cadastro"
              className="inline-flex h-12 items-center rounded-full border border-[var(--border-strong)] px-6 text-sm font-medium transition-colors hover:border-[var(--ink)]"
            >
              Criar conta
            </Link>
          </motion.div>
        </div>

        {/* Composição de fotos + cartão de um produto real do catálogo */}
        <div className="relative mx-auto w-full max-w-[600px] pb-10">
          <motion.img
            src="/img/hero-capuz.webp"
            alt="Pessoa de moletom com capuz verde-oliva diante de uma parede listrada"
            width={1100}
            height={1375}
            fetchPriority="high"
            initial={reduce ? false : { opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 1.1, ease: EASE }}
            className="aspect-[4/5] h-auto w-[78%] rounded-[2rem] object-cover"
          />
          <motion.img
            src="/img/hero-escada.webp"
            alt="Pessoa de moletom marrom em uma escada escura"
            width={700}
            height={875}
            initial={reduce ? false : { opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 1.1, delay: 0.2, ease: EASE }}
            className="absolute right-0 top-[38%] aspect-[4/5] h-auto w-[42%] rounded-[1.5rem] border-4 border-[var(--surface-page)] object-cover shadow-2xl"
          />
          {spotlight && (
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.5, ease: EASE }}
              className="absolute bottom-0 left-4 w-[min(300px,80%)]"
            >
              <Link
                to={`/produtos/${spotlight.id}`}
                className="flex items-center gap-3 rounded-2xl border border-white/15 bg-[color-mix(in_srgb,var(--surface-card)_72%,transparent)] p-3 pr-4 shadow-xl backdrop-blur-xl transition-transform hover:-translate-y-0.5"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--brand)] text-[var(--on-brand)]">
                  <IconBag width={18} height={18} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{spotlight.name}</span>
                  <span className="block text-xs text-[var(--text-muted)]">
                    {formatCurrency(spotlight.base_price)} · {totalStock(spotlight).toLocaleString("pt-BR")} em estoque
                  </span>
                </span>
              </Link>
            </motion.div>
          )}
        </div>
      </section>

      {/* ================= FAIXA DE CATEGORIAS ================= */}
      {topCategories.length > 0 && (
        <div className="-mx-4 border-y border-[var(--border-hairline)] py-5 md:-mx-10 lg:-mx-16">
          <Marquee duration={45}>
            {topCategories.map((c) => (
              <button
                key={c.id}
                onClick={() => openCategory(c.id)}
                tabIndex={-1}
                className="flex items-center gap-10 font-display text-3xl text-transparent transition-colors [-webkit-text-stroke:1px_var(--text-muted)] hover:text-[var(--ink)] hover:[-webkit-text-stroke:1px_var(--ink)] md:text-4xl"
              >
                {c.name}
                <span aria-hidden="true" className="text-[var(--brand-strong)] [-webkit-text-stroke:0]">
                  /
                </span>
              </button>
            ))}
          </Marquee>
        </div>
      )}

      {/* ================= COLEÇÕES (bento) ================= */}
      {collections.length > 0 && (
        <section className="py-20 lg:py-28" aria-labelledby="colecoes-t">
          <Reveal>
            <h2 id="colecoes-t" className="font-display text-4xl md:text-5xl">
              Compre por categoria
            </h2>
          </Reveal>
          <div className="mt-10 grid auto-rows-[220px] grid-cols-2 gap-3 md:auto-rows-[260px] md:grid-cols-4 md:gap-4">
            {collections.map((col, i) => {
              // 5 blocos num grid 4x2: o primeiro ocupa 2x2 e os outros 4 fecham o retângulo.
              const big = i === 0;
              return (
                <Reveal key={col.name} i={i} className={big ? "col-span-2 row-span-2" : ""}>
                  <SpotlightCard className="h-full rounded-3xl">
                    <button
                      onClick={() => openCategory(col.category!.id)}
                      className="group/tile relative block h-full w-full overflow-hidden rounded-3xl text-left"
                    >
                      <img
                        src={col.img}
                        alt=""
                        loading="lazy"
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover/tile:scale-[1.06]"
                      />
                      <span className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                      <span className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-3 text-white">
                        <span>
                          <span className={`block font-display ${big ? "text-4xl md:text-5xl" : "text-2xl"}`}>
                            {col.name}
                          </span>
                          <span className="mt-1 block text-sm text-white/75">
                            {countByTop.get(col.category!.id) ?? 0} produtos
                          </span>
                        </span>
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-black transition-transform duration-300 group-hover/tile:-rotate-45">
                          <IconArrowRight width={16} height={16} />
                        </span>
                      </span>
                    </button>
                  </SpotlightCard>
                </Reveal>
              );
            })}
          </div>
        </section>
      )}

      {/* ================= COLEÇÕES DA LOJA ================= */}
      {seasonCollections.length > 0 && (
        <section className="pb-24" aria-labelledby="temporada-t">
          <div className="flex items-end justify-between gap-4">
            <Reveal>
              <h2 id="temporada-t" className="font-display text-4xl md:text-5xl">
                Coleções
              </h2>
            </Reveal>
            <Link
              to="/colecoes"
              className="text-sm text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--ink)] hover:underline"
            >
              Ver todas
            </Link>
          </div>
          <div className="-mx-4 mt-10 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:px-0">
            {seasonCollections.map(({ collection, items }, i) => (
              <Reveal key={collection.slug} i={i} className="w-[82%] shrink-0 snap-start md:w-auto">
                <CollectionCard collection={collection} products={items} />
              </Reveal>
            ))}
          </div>
        </section>
      )}

      {/* ================= CATÁLOGO ================= */}
      <section id="catalogo" className="scroll-mt-24 pt-4" aria-labelledby="catalogo-t">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 id="catalogo-t" className="font-display text-4xl md:text-5xl">
            Catálogo
          </h2>
          {!loading && (
            <p className="text-sm tabular-nums text-[var(--text-muted)]">
              {filtered.length} {filtered.length === 1 ? "produto" : "produtos"}
            </p>
          )}
        </div>

        <div className="sticky top-[4.5rem] z-20 -mx-4 mt-6 bg-[color-mix(in_srgb,var(--surface-page)_85%,transparent)] px-4 py-3 backdrop-blur-xl md:mx-0 md:rounded-full md:border md:border-[var(--border-hairline)] md:p-2">
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <label className="flex h-10 items-center gap-2 rounded-full bg-[var(--surface-muted)] px-4 text-sm text-[var(--text-muted)] md:w-72">
              <IconSearch width={16} height={16} />
              <span className="sr-only">Buscar produtos</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar produtos"
                className="bare w-full bg-transparent text-[var(--text-primary)] outline-none placeholder:text-[var(--text-muted)]"
              />
            </label>
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
              <button onClick={() => setCategoryId("")} className={chipClass(categoryId === "")}>
                Todos
              </button>
              {topCategories.map((c) => (
                <button key={c.id} onClick={() => setCategoryId(c.id)} className={chipClass(categoryId === c.id)}>
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[210px_1fr] lg:gap-10">
          <aside className="grid gap-6 sm:grid-cols-3 lg:block lg:space-y-7">
            <div>
              <p className="text-sm font-semibold">Tamanho</p>
              <div className="mt-3 grid grid-cols-6 gap-1.5 lg:grid-cols-3">
                {SIZES.map((s) => (
                  <button
                    key={s}
                    onClick={() => setSize(size === s ? "" : s)}
                    aria-pressed={size === s}
                    className={`h-9 rounded-xl border text-xs font-medium transition-colors ${
                      size === s
                        ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--on-ink)]"
                        : "border-[var(--border-strong)] hover:border-[var(--ink)]"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-sm font-semibold">Disponibilidade</p>
              <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 text-sm text-[var(--text-secondary)]">
                Somente em estoque
                <input
                  type="checkbox"
                  role="switch"
                  checked={onlyInStock}
                  onChange={(e) => setOnlyInStock(e.target.checked)}
                  className="peer sr-only"
                />
                <span className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--border-strong)] transition-colors after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:bg-[var(--brand-strong)] peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--brand-strong)]" />
              </label>
            </div>

            <div>
              <label htmlFor="max-price" className="text-sm font-semibold">
                Preço máximo
              </label>
              <div className="mt-3 flex h-10 items-center rounded-xl border border-[var(--border-strong)] px-3 text-sm focus-within:border-[var(--ink)]">
                <span className="text-[var(--text-muted)]">R$</span>
                <input
                  id="max-price"
                  type="number"
                  min={0}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Sem limite"
                  className="bare ml-2 w-full bg-transparent outline-none placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>

            {hasFilters && (
              <button
                onClick={clearFilters}
                className="text-sm text-[var(--text-secondary)] underline underline-offset-4 hover:text-[var(--ink)]"
              >
                Limpar filtros
              </button>
            )}
          </aside>

          <div>
            {loading ? (
              <CatalogSkeleton />
            ) : filtered.length === 0 ? (
              <div>
                <EmptyState
                  title="Nenhum produto encontrado"
                  description="Tente outro tamanho, categoria ou faixa de preço."
                />
                {hasFilters && (
                  <Button variant="secondary" className="mt-4" onClick={clearFilters}>
                    Limpar filtros
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 xl:grid-cols-4">
                {filtered.map((p, i) => (
                  <Reveal key={p.id} i={i % 8}>
                    <ProductCard product={p} />
                  </Reveal>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
