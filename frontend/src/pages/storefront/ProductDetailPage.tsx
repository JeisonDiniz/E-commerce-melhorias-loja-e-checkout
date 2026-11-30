import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { fetchProduct } from "../../api/catalog";
import type { Product } from "../../types";
import { Spinner } from "../../components/ui/Spinner";
import { Button } from "../../components/ui/Button";
import { useAuthStore } from "../../store/authStore";
import { useCartStore } from "../../store/cartStore";
import { colorToHex } from "../../utils/colors";
import { formatCurrency } from "../../utils/currency";
import { ProductPlaceholder } from "../../components/product/ProductPlaceholder";
import { ProductCard } from "../../components/product/ProductCard";
import { Reveal } from "../../components/magic/Reveal";
import { useCatalog } from "../../hooks/useCatalog";

// "Você também pode gostar": mesma marca ou mesma categoria, sem repetir o produto atual.
function RelatedProducts({ product }: { product: Product }) {
  const { products } = useCatalog();
  const related = products
    .filter((p) => p.id !== product.id && (p.brand === product.brand || p.category_id === product.category_id))
    .sort((a, b) => Number(b.category_id === product.category_id) - Number(a.category_id === product.category_id))
    .slice(0, 4);
  if (related.length === 0) return null;
  return (
    <section className="mx-auto mt-24 max-w-6xl border-t border-[var(--border-hairline)] pt-14" aria-labelledby="rel-t">
      <h2 id="rel-t" className="font-display text-3xl md:text-4xl">
        Você também pode gostar
      </h2>
      <div className="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4">
        {related.map((p, i) => (
          <Reveal key={p.id} i={i}>
            <ProductCard product={p} />
          </Reveal>
        ))}
      </div>
    </section>
  );
}

export function ProductDetailPage() {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const { addItem } = useCartStore();

  const [product, setProduct] = useState<Product | null>(null);
  const [selectedSize, setSelectedSize] = useState<string>("");
  const [selectedColor, setSelectedColor] = useState<string>("");
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (productId) fetchProduct(productId).then(setProduct).catch(console.error);
  }, [productId]);

  const sizes = useMemo(() => [...new Set(product?.variants.map((v) => v.size) ?? [])], [product]);
  const colors = useMemo(() => [...new Set(product?.variants.map((v) => v.color) ?? [])], [product]);

  // Galeria da cor selecionada: fotos da própria cor > fotos "gerais"
  // (color=null) > qualquer foto do produto > nenhuma (mostra placeholder).
  // Trocar a cor sempre volta pra primeira foto da nova galeria.
  const gallery = useMemo(() => {
    if (!product) return [];
    const byColor = product.images.filter((img) => img.color === selectedColor);
    if (byColor.length > 0) return byColor;
    const general = product.images.filter((img) => img.color === null);
    if (general.length > 0) return general;
    return product.images;
  }, [product, selectedColor]);

  useEffect(() => {
    setActiveImageIndex(0);
  }, [selectedColor]);

  const selectedVariant = useMemo(
    () => product?.variants.find((v) => v.size === selectedSize && v.color === selectedColor),
    [product, selectedSize, selectedColor],
  );

  if (!product) return <Spinner />;

  const activeImage = gallery[activeImageIndex] ?? gallery[0];

  async function handleAddToCart() {
    if (!user) {
      navigate("/login");
      return;
    }
    if (!selectedVariant) {
      setFeedback("Selecione tamanho e cor.");
      return;
    }
    await addItem(selectedVariant.id, 1);
    setFeedback("Adicionado à sacola!");
  }

  return (
    <>
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[80px_1fr_380px]">
        {/* Miniaturas */}
        <div className="order-2 flex gap-3 overflow-x-auto md:order-1 md:flex-col md:overflow-visible">
          {gallery.length > 0 ? (
            gallery.map((img, i) => (
              <button
                key={img.id}
                onClick={() => setActiveImageIndex(i)}
                className={`flex aspect-square w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[var(--surface-muted)] md:w-full ${
                  i === activeImageIndex ? "ring-2 ring-[var(--ink)]" : "ring-1 ring-[var(--border-strong)]"
                }`}
              >
                <img src={img.url} alt={img.alt_text ?? product.name} loading="lazy" className="h-full w-full object-cover" />
              </button>
            ))
          ) : (
            <div className="aspect-square w-16 shrink-0 overflow-hidden rounded-lg md:w-full">
              <ProductPlaceholder name={product.name} size="sm" />
            </div>
          )}
        </div>

        {/* Imagem principal */}
        <div className="order-1 flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-[var(--surface-muted)] md:order-2">
          {activeImage ? (
            <img
              key={activeImage.id}
              src={activeImage.url}
              alt={activeImage.alt_text ?? product.name}
              className="h-full w-full animate-[fadein_0.2s_ease-in-out] object-cover"
            />
          ) : (
            <ProductPlaceholder name={product.name} size="xl" />
          )}
        </div>

        {/* Info */}
        <div className="order-3 rounded-2xl border border-[var(--border-hairline)] p-6">
          <p className="text-xs tracked uppercase text-[var(--text-muted)]">{product.brand}</p>
          <h1 className="mt-1 font-display text-2xl">{product.name}</h1>
          <p className="mt-2 text-xl font-semibold">{formatCurrency(product.base_price)}</p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">Preço à vista, sem parcelamento adicional</p>

          <p className="mt-4 text-sm text-[var(--text-secondary)]">{product.description}</p>

          <div className="mt-6">
            <p className="mb-2 text-sm font-medium">Cor</p>
            <div className="flex flex-wrap gap-2">
              {colors.map((color) => (
                <button
                  key={color}
                  onClick={() => setSelectedColor(color)}
                  title={color}
                  className={`h-8 w-8 rounded-full ring-1 ring-[var(--border-strong)] ${
                    selectedColor === color ? "outline outline-2 outline-offset-2 outline-[var(--ink)]" : ""
                  }`}
                  style={{ backgroundColor: colorToHex(color) }}
                />
              ))}
            </div>
          </div>

          <div className="mt-5">
            <p className="mb-2 text-sm font-medium">Tamanho</p>
            <div className="flex flex-wrap gap-2">
              {sizes.map((size) => (
                <button
                  key={size}
                  onClick={() => setSelectedSize(size)}
                  className={`h-9 min-w-9 rounded-lg border px-2 text-sm ${
                    selectedSize === size
                      ? "border-[var(--ink)] bg-[var(--ink)] text-[var(--on-ink)]"
                      : "border-[var(--border-strong)]"
                  }`}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>

          {selectedVariant && (
            <p className="mt-4 text-xs text-[var(--text-muted)]">
              SKU {selectedVariant.sku} · {selectedVariant.stock_quantity ?? 0} em estoque
            </p>
          )}

          <Button className="mt-6 w-full" onClick={handleAddToCart} disabled={selectedVariant?.stock_quantity === 0}>
            Adicionar à sacola
          </Button>

          {feedback && <p className="mt-2 text-sm text-[var(--text-secondary)]">{feedback}</p>}
        </div>
      </div>
      <RelatedProducts product={product} />
    </>
  );
}
