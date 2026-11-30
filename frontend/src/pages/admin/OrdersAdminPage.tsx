import { useEffect, useState } from "react";
import { fetchAllOrders, updateOrderStatus } from "../../api/orders";
import type { Order, OrderStatus } from "../../types";
import { Card } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Spinner } from "../../components/ui/Spinner";
import { formatCurrency } from "../../utils/currency";

const STATUS_OPTIONS: OrderStatus[] = ["pendente", "pago", "processando", "enviado", "entregue", "cancelado"];

const STATUS_BADGE: Record<OrderStatus, { status: "good" | "warning" | "critical" | "neutral"; label: string }> = {
  pendente: { status: "neutral", label: "Pendente" },
  pago: { status: "good", label: "Pago" },
  processando: { status: "warning", label: "Processando" },
  enviado: { status: "warning", label: "Enviado" },
  entregue: { status: "good", label: "Entregue" },
  cancelado: { status: "critical", label: "Cancelado" },
};

const PAGE_SIZE = 50;

export function OrdersAdminPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState<OrderStatus | "">("");
  const [error, setError] = useState<string | null>(null);

  // Primeira página ao abrir e sempre que o filtro muda (a API é paginada).
  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchAllOrders({ status: filter || undefined, limit: PAGE_SIZE })
      .then((page) => {
        setOrders(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch(() => setError("Não foi possível carregar os pedidos."))
      .finally(() => setLoading(false));
  }, [filter]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await fetchAllOrders({ status: filter || undefined, skip: orders.length, limit: PAGE_SIZE });
      setOrders((prev) => [...prev, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleStatusChange(orderId: string, status: OrderStatus) {
    try {
      const updated = await updateOrderStatus(orderId, status);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? updated : o)));
    } catch {
      setError("Não foi possível alterar o status desse pedido.");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-2xl font-semibold">Pedidos</h1>
        <label className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          Status
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as OrderStatus | "")}
            className="rounded-md border border-[var(--border-strong)] bg-transparent px-2 py-1 text-sm"
          >
            <option value="">Todos</option>
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {STATUS_BADGE[s].label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="mt-3 text-sm text-[var(--status-critical)]">{error}</p>}
      {loading ? (
        <Spinner />
      ) : (
        <Card className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <th className="pb-2">Pedido</th>
                <th className="pb-2">Data</th>
                <th className="pb-2">Total</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Alterar</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} className="border-b border-[var(--border-hairline)] last:border-0">
                  <td className="py-2 text-xs text-[var(--text-muted)]">#{order.id.slice(0, 8)}</td>
                  <td className="py-2">{new Date(order.created_at).toLocaleDateString("pt-BR")}</td>
                  <td className="py-2 font-medium">{formatCurrency(order.total_amount)}</td>
                  <td className="py-2">
                    <Badge status={STATUS_BADGE[order.status].status} label={STATUS_BADGE[order.status].label} />
                  </td>
                  <td className="py-2">
                    <select
                      value={order.status}
                      onChange={(e) => handleStatusChange(order.id, e.target.value as OrderStatus)}
                      className="rounded-md border border-[var(--border-strong)] px-2 py-1 text-xs"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {orders.length === 0 && (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">Nenhum pedido com esse status.</p>
          )}
          {hasMore && (
            <div className="mt-4 flex justify-center">
              <button
                onClick={loadMore}
                disabled={loadingMore}
                className="rounded-full border border-[var(--border-strong)] px-5 py-2 text-sm hover:border-[var(--ink)] disabled:opacity-60"
              >
                {loadingMore ? "Carregando..." : `Carregar mais ${PAGE_SIZE}`}
              </button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
