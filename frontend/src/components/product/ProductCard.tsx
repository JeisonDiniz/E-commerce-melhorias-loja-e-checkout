import { Link } from "react-router-dom";
import type { Product } from "../../types";
import { colorToHex } from "../../utils/colors";
import { formatCurrency } from "../../utils/currency";
import { IconArrowRight } from "../ui/icons";
import { ProductPlaceholder } from "./ProductPlaceholder";

const LOW_STOCK = 10;

export function ProductCard({ product }: { product: Product }) {
  const totalStock = product.variants.reduce((sum, v) => sum + (v.stock_quantity ?? 0), 0);
  const colors = [...new Set(product.variants.map((v) => v.color))];
  const sorted = [...product.images].sort((a, b) => Number(b.is_primary) - Number(a.is_primary));
  const coverImage = sorted[0];
  const hoverImage = sorted[1];
  const soldOut = totalStock === 0;

  return (
    <Link to={`/produtos/${product.id}`} className="group block">
      <div className="relative aspect-[4/5] overflow-hidden rounded-3xl bg-[var(--surface-muted)]">
        {hoverImage && (
          <img
            src={hoverImage.url}
            alt=""
            loading="lazy"
            className="absolute inset-0 z-[1] h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100"
          />
        )}
        {coverImage ? (
          <img
            src={coverImage.url}
            alt={coverImage.alt_text ?? product.name}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.05]"
          />
        ) : (
          <div className="h-full w-full transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.05]">
            <ProductPlaceholder name={product.name} color={colors[0] ? colorToHex(colors[0]) : undefined} />
          </div>
        )}

        {(soldOut || totalStock <= LOW_STOCK) && (
          <span
            className={`absolute left-3 top-3 z-[2] rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              soldOut ? "bg-[var(--ink)] text-[var(--on-ink)]" : "bg-[var(--brand)] text-[var(--on-brand)]"
            }`}
          >
            {soldOut ? "Esgotado" : "Últimas unidades"}
          </span>
        )}

        {/* Ação que sobe ao passar o mouse (no toque, o card inteiro já é o link) */}
        <span className="absolute inset-x-3 bottom-3 z-[2] flex translate-y-3 items-center justify-between rounded-full bg-[color-mix(in_srgb,var(--surface-card)_85%,transparent)] px-4 py-2.5 text-sm font-medium opacity-0 backdrop-blur-md transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
          Ver produto
          <IconArrowRight width={15} height={15} />
        </span>
      </div>

      <div className="mt-3 flex items-start justify-between gap-3 px-1">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium text-[var(--text-primary)]">{product.name}</h3>
          <div className="mt-1.5 flex items-center gap-1">
            {colors.slice(0, 5).map((c) => (
              <span
                key={c}
                title={c}
                className="h-3 w-3 rounded-full ring-1 ring-[var(--border-strong)]"
                style={{ backgroundColor: colorToHex(c) }}
              />
            ))}
            {colors.length > 5 && <span className="ml-0.5 text-[11px] text-[var(--text-muted)]">+{colors.length - 5}</span>}
          </div>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(product.base_price)}</p>
      </div>
    </Link>
  );
}
