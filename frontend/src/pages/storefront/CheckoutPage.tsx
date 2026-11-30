import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion } from "motion/react";
import { isAxiosError } from "axios";
import { fetchAddresses, addAddress } from "../../api/users";
import { checkout } from "../../api/orders";
import { quoteShipping, type ShippingOption } from "../../api/shipping";
import { payWithPix, type PixPayment } from "../../api/payments";
import type { Address, Order, PaymentMethod } from "../../types";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { useCartStore } from "../../store/cartStore";
import { useCatalog } from "../../hooks/useCatalog";
import { coverOf } from "../../data/collections";
import { IconArrowRight } from "../../components/ui/icons";
import { formatCurrency } from "../../utils/currency";
import { ProductPlaceholder } from "../../components/product/ProductPlaceholder";

const PAYMENT_OPTIONS: { value: PaymentMethod; label: string; hint: string }[] = [
  { value: "pix", label: "Pix", hint: "QR code na próxima tela" },
  { value: "cartao_credito", label: "Cartão de crédito", hint: "Processado pelo Mercado Pago" },
  { value: "cartao_debito", label: "Cartão de débito", hint: "Processado pelo Mercado Pago" },
  { value: "boleto", label: "Boleto", hint: "Processado pelo Mercado Pago" },
];

const EMPTY_FORM = { street: "", number: "", complement: "", neighborhood: "", city: "", state: "", zip_code: "" };

const inputClass =
  "h-11 w-full rounded-xl border border-[var(--border-strong)] bg-transparent px-3 text-sm placeholder:text-[var(--text-muted)]";

function apiMessage(err: unknown, fallback: string): string {
  if (isAxiosError(err)) {
    const detail = err.response?.data?.detail;
    if (typeof detail === "string") return detail;
  }
  return fallback;
}

function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1.5 text-sm ${className}`}>
      <span className="font-medium text-[var(--text-secondary)]">{label}</span>
      {children}
    </label>
  );
}

function StepBadge({ n, active, done }: { n: number; active: boolean; done: boolean }) {
  return (
    <span
      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
        active ? "bg-[var(--brand)] text-[var(--on-brand)]" : done ? "bg-[var(--ink)] text-[var(--on-ink)]" : "bg-[var(--accent-soft)] text-[var(--text-muted)]"
      }`}
    >
      {n}
    </span>
  );
}

export function CheckoutPage() {
  const navigate = useNavigate();
  const { cart, clear, refresh } = useCartStore();
  const { products } = useCatalog();

  const [step, setStep] = useState<"entrega" | "pagamento">("entrega");
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressesLoaded, setAddressesLoaded] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [showNewAddress, setShowNewAddress] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [savingAddress, setSavingAddress] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);

  const [shippingOptions, setShippingOptions] = useState<ShippingOption[]>([]);
  const [shippingService, setShippingService] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [shippingError, setShippingError] = useState<string | null>(null);

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("pix");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [placedOrder, setPlacedOrder] = useState<Order | null>(null);
  const [pix, setPix] = useState<PixPayment | null>(null);
  const [gatewayOff, setGatewayOff] = useState(false);

  useEffect(() => {
    refresh();
    fetchAddresses()
      .then((list) => {
        setAddresses(list);
        const preferred = list.find((a) => a.is_default) ?? list[0];
        if (preferred) setSelectedAddressId(preferred.id);
        else setShowNewAddress(true);
      })
      .catch(() => setAddressError("Não foi possível carregar seus endereços."))
      .finally(() => setAddressesLoaded(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const items = useMemo(() => cart?.items ?? [], [cart]);
  const subtotal = items.reduce((sum, item) => sum + (item.unit_price ?? 0) * item.quantity, 0);
  const selectedShipping = shippingOptions.find((o) => o.service === shippingService);
  const total = subtotal + (selectedShipping?.price ?? 0);
  const selectedAddress = addresses.find((a) => a.id === selectedAddressId);

  // Foto de cada item do carrinho, achada pelo variant_id no catálogo.
  const coverByVariant = useMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const p of products) for (const v of p.variants) map.set(v.id, coverOf(p));
    return map;
  }, [products]);

  // Recalcula o frete sempre que muda o endereço ou o conteúdo do carrinho.
  const itemsKey = items.map((i) => `${i.variant_id}:${i.quantity}`).join(",");
  useEffect(() => {
    if (!selectedAddress || items.length === 0) return;
    let alive = true;
    setQuoting(true);
    setShippingError(null);
    quoteShipping(
      selectedAddress.zip_code,
      items.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity })),
    )
      .then((opts) => {
        if (!alive) return;
        setShippingOptions(opts);
        setShippingService((current) => (opts.some((o) => o.service === current) ? current : (opts[0]?.service ?? "")));
      })
      .catch((err) => alive && setShippingError(apiMessage(err, "Não foi possível calcular o frete para este CEP.")))
      .finally(() => alive && setQuoting(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAddress?.zip_code, itemsKey]);

  async function handleSaveAddress(e: FormEvent) {
    e.preventDefault();
    setAddressError(null);
    const zip = form.zip_code.replace(/\D/g, "");
    if (zip.length !== 8) {
      setAddressError("Informe um CEP com 8 dígitos.");
      return;
    }
    setSavingAddress(true);
    try {
      const address = await addAddress({
        ...form,
        zip_code: `${zip.slice(0, 5)}-${zip.slice(5)}`,
        is_default: addresses.length === 0,
      });
      setAddresses((prev) => [...prev, address]);
      setSelectedAddressId(address.id);
      setShowNewAddress(false);
      setForm(EMPTY_FORM);
    } catch (err) {
      setAddressError(apiMessage(err, "Confira os dados do endereço e tente de novo."));
    } finally {
      setSavingAddress(false);
    }
  }

  async function handleConfirm() {
    if (!selectedAddressId || !shippingService) return;
    setSubmitting(true);
    setError(null);
    try {
      const order = await checkout(selectedAddressId, paymentMethod, shippingService);
      clear();
      setPlacedOrder(order);
      if (paymentMethod === "pix") {
        try {
          setPix(await payWithPix(order.id));
        } catch {
          // Normalmente 503 (Mercado Pago não configurado neste ambiente). O pedido
          // já existe e fica com pagamento pendente, então a tela de sucesso segue.
          setGatewayOff(true);
        }
      } else {
        setGatewayOff(true);
      }
    } catch (err) {
      setError(apiMessage(err, "Não foi possível concluir o pedido. Tente novamente."));
    } finally {
      setSubmitting(false);
    }
  }

  // ---------- Pedido concluído ----------
  if (placedOrder) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto max-w-xl rounded-[2rem] border border-[var(--border-hairline)] bg-[var(--surface-card)] p-8 text-center md:p-12"
      >
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--brand)] text-2xl font-bold text-[var(--on-brand)]">
          ✓
        </span>
        <h1 className="mt-6 font-display text-3xl md:text-4xl">Pedido recebido</h1>
        <p className="mt-3 text-[var(--text-secondary)]">
          Pedido <span className="font-mono text-sm">#{placedOrder.id.slice(0, 8)}</span> no valor de{" "}
          <strong>{formatCurrency(placedOrder.total_amount)}</strong>.
        </p>

        {pix?.pix_qr_code_base64 ? (
          <div className="mt-8">
            <p className="text-sm font-medium">Pague com Pix para confirmar</p>
            <img
              src={`data:image/png;base64,${pix.pix_qr_code_base64}`}
              alt="QR code Pix do pedido"
              className="mx-auto mt-4 h-56 w-56 rounded-2xl bg-white p-3"
            />
            {pix.pix_qr_code && (
              <button
                onClick={() => navigator.clipboard?.writeText(pix.pix_qr_code ?? "")}
                className="mt-4 text-sm underline underline-offset-4"
              >
                Copiar código Pix
              </button>
            )}
          </div>
        ) : (
          gatewayOff && (
            <p className="mx-auto mt-6 max-w-[42ch] rounded-2xl bg-[var(--accent-soft)] px-5 py-4 text-sm text-[var(--text-secondary)]">
              O pagamento ficou <strong>pendente</strong>: o Mercado Pago não está configurado neste ambiente de
              demonstração. O pedido já baixou o estoque e aparece em Meus pedidos.
            </p>
          )
        )}

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button onClick={() => navigate(`/meus-pedidos?confirmado=${placedOrder.id}`)}>Ver meus pedidos</Button>
          <Button variant="secondary" onClick={() => navigate("/")}>
            Continuar comprando
          </Button>
        </div>
      </motion.div>
    );
  }

  if (cart && items.length === 0) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <EmptyState title="Sua sacola está vazia" description="Adicione produtos antes de finalizar a compra." />
        <Link to="/colecoes" className="mt-6 inline-block text-sm underline underline-offset-4">
          Explorar coleções
        </Link>
      </div>
    );
  }

  const canGoToPayment = Boolean(selectedAddressId && shippingService && !quoting);

  return (
    <div className="mx-auto max-w-6xl">
      <button
        onClick={() => (step === "pagamento" ? setStep("entrega") : navigate("/carrinho"))}
        className="mb-6 flex items-center gap-2 text-sm text-[var(--text-secondary)] hover:text-[var(--ink)]"
      >
        <IconArrowRight width={14} height={14} className="rotate-180" />
        {step === "pagamento" ? "Voltar para entrega" : "Voltar para a sacola"}
      </button>

      <h1 className="font-display text-4xl md:text-5xl">Finalizar compra</h1>

      <ol className="mt-6 flex items-center gap-3 text-sm" aria-label="Etapas">
        <li className="flex items-center gap-2" aria-current={step === "entrega" ? "step" : undefined}>
          <StepBadge n={1} active={step === "entrega"} done={step === "pagamento"} />
          Entrega
        </li>
        <li aria-hidden="true" className="h-px w-10 bg-[var(--border-strong)]" />
        <li className="flex items-center gap-2" aria-current={step === "pagamento" ? "step" : undefined}>
          <StepBadge n={2} active={step === "pagamento"} done={false} />
          Pagamento
        </li>
      </ol>

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_380px]">
          {step === "entrega" ? (
            <motion.div key="entrega" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}>
              <h2 className="text-lg font-semibold">Endereço de entrega</h2>
              {!addressesLoaded ? (
                <div className="mt-4 grid gap-3">
                  <div className="skeleton h-20 rounded-2xl" />
                </div>
              ) : (
                <div className="mt-4 grid gap-3">
                  {addresses.map((addr) => (
                    <label
                      key={addr.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-sm transition-colors ${
                        selectedAddressId === addr.id ? "border-[var(--ink)] bg-[var(--accent-soft)]" : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <input
                        type="radio"
                        name="endereco"
                        className="mt-1 accent-[var(--brand-strong)]"
                        checked={selectedAddressId === addr.id}
                        onChange={() => setSelectedAddressId(addr.id)}
                      />
                      <span>
                        <span className="block font-medium">
                          {addr.street}, {addr.number}
                          {addr.complement ? ` (${addr.complement})` : ""}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {addr.neighborhood}, {addr.city}/{addr.state}. CEP {addr.zip_code}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {addressesLoaded && !showNewAddress && (
                <button className="mt-4 text-sm font-medium underline underline-offset-4" onClick={() => setShowNewAddress(true)}>
                  Cadastrar outro endereço
                </button>
              )}

              {showNewAddress && (
                <form onSubmit={handleSaveAddress} className="mt-6 grid grid-cols-6 gap-4 rounded-2xl border border-[var(--border-hairline)] p-5">
                  <Field label="CEP" className="col-span-6 sm:col-span-2">
                    <input
                      required
                      inputMode="numeric"
                      autoComplete="postal-code"
                      maxLength={9}
                      placeholder="00000-000"
                      className={inputClass}
                      value={form.zip_code}
                      onChange={(e) => setForm({ ...form, zip_code: e.target.value })}
                    />
                  </Field>
                  <Field label="Rua" className="col-span-6 sm:col-span-4">
                    <input required autoComplete="address-line1" className={inputClass} value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} />
                  </Field>
                  <Field label="Número" className="col-span-2">
                    <input required className={inputClass} value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} />
                  </Field>
                  <Field label="Complemento (opcional)" className="col-span-4">
                    <input autoComplete="address-line2" className={inputClass} value={form.complement} onChange={(e) => setForm({ ...form, complement: e.target.value })} />
                  </Field>
                  <Field label="Bairro" className="col-span-6 sm:col-span-2">
                    <input required className={inputClass} value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} />
                  </Field>
                  <Field label="Cidade" className="col-span-4 sm:col-span-3">
                    <input required autoComplete="address-level2" className={inputClass} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
                  </Field>
                  <Field label="UF" className="col-span-2 sm:col-span-1">
                    <input
                      required
                      maxLength={2}
                      autoComplete="address-level1"
                      className={`${inputClass} uppercase`}
                      value={form.state}
                      onChange={(e) => setForm({ ...form, state: e.target.value.toUpperCase().replace(/[^A-Z]/g, "") })}
                    />
                  </Field>
                  {addressError && <p className="col-span-6 text-sm text-[var(--status-critical)]">{addressError}</p>}
                  <div className="col-span-6 flex gap-3">
                    <Button type="submit" variant="secondary" disabled={savingAddress}>
                      {savingAddress ? "Salvando..." : "Salvar endereço"}
                    </Button>
                    {addresses.length > 0 && (
                      <Button type="button" variant="ghost" onClick={() => setShowNewAddress(false)}>
                        Cancelar
                      </Button>
                    )}
                  </div>
                </form>
              )}

              {selectedAddress && (
                <section className="mt-10" aria-labelledby="frete-t">
                  <h2 id="frete-t" className="text-lg font-semibold">
                    Frete
                  </h2>
                  {quoting ? (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <div className="skeleton h-20 rounded-2xl" />
                      <div className="skeleton h-20 rounded-2xl" />
                    </div>
                  ) : shippingError ? (
                    <p className="mt-3 text-sm text-[var(--status-critical)]">{shippingError}</p>
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      {shippingOptions.map((opt) => (
                        <label
                          key={opt.service}
                          className={`flex cursor-pointer items-center justify-between gap-3 rounded-2xl border p-4 text-sm transition-colors ${
                            shippingService === opt.service ? "border-[var(--ink)] bg-[var(--accent-soft)]" : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <span className="flex items-center gap-3">
                            <input
                              type="radio"
                              name="frete"
                              className="accent-[var(--brand-strong)]"
                              checked={shippingService === opt.service}
                              onChange={() => setShippingService(opt.service)}
                            />
                            <span>
                              <span className="block font-medium">{opt.service}</span>
                              <span className="text-[var(--text-muted)]">
                                até {opt.deadline_days} {opt.deadline_days === 1 ? "dia útil" : "dias úteis"}
                              </span>
                            </span>
                          </span>
                          <span className="font-semibold tabular-nums">{formatCurrency(opt.price)}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </section>
              )}

              <Button className="mt-10" onClick={() => setStep("pagamento")} disabled={!canGoToPayment}>
                Continuar para pagamento
                <IconArrowRight width={16} height={16} />
              </Button>
            </motion.div>
          ) : (
            <motion.div key="pagamento" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }}>
              <h2 className="text-lg font-semibold">Forma de pagamento</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {PAYMENT_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-4 text-sm transition-colors ${
                      paymentMethod === opt.value ? "border-[var(--ink)] bg-[var(--accent-soft)]" : "border-[var(--border-hairline)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <input
                      type="radio"
                      name="pagamento"
                      className="accent-[var(--brand-strong)]"
                      checked={paymentMethod === opt.value}
                      onChange={() => setPaymentMethod(opt.value)}
                    />
                    <span>
                      <span className="block font-medium">{opt.label}</span>
                      <span className="text-[var(--text-muted)]">{opt.hint}</span>
                    </span>
                  </label>
                ))}
              </div>

              {selectedAddress && selectedShipping && (
                <div className="mt-8 rounded-2xl border border-[var(--border-hairline)] p-5 text-sm">
                  <p className="font-medium">Entrega</p>
                  <p className="mt-1 text-[var(--text-secondary)]">
                    {selectedAddress.street}, {selectedAddress.number}, {selectedAddress.city}/{selectedAddress.state}
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {selectedShipping.service}, até {selectedShipping.deadline_days} dias úteis
                  </p>
                </div>
              )}

              {error && (
                <p role="alert" className="mt-4 text-sm text-[var(--status-critical)]">
                  {error}
                </p>
              )}

              <button
                onClick={handleConfirm}
                disabled={submitting}
                className="shine relative mt-8 inline-flex h-12 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-[var(--brand)] px-8 text-sm font-semibold text-[var(--on-brand)] transition-transform active:scale-[0.98] disabled:opacity-60 sm:w-auto"
              >
                {submitting ? "Processando..." : `Confirmar pedido de ${formatCurrency(total)}`}
              </button>
            </motion.div>
          )}

        {/* Resumo */}
        <aside className="h-fit rounded-3xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-6 lg:sticky lg:top-24">
          <h2 className="text-lg font-semibold">Resumo</h2>
          <ul className="mt-5 grid gap-4">
            {items.map((item) => {
              const cover = coverByVariant.get(item.variant_id);
              return (
                <li key={item.id} className="flex items-center gap-3 text-sm">
                  <div className="h-16 w-14 shrink-0 overflow-hidden rounded-xl bg-[var(--surface-muted)]">
                    {cover ? (
                      <img src={cover} alt="" className="h-full w-full object-cover" />
                    ) : (
                      <ProductPlaceholder name={item.product_name ?? item.sku ?? ""} size="sm" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{item.product_name ?? item.sku}</p>
                    <p className="text-xs text-[var(--text-muted)]">Qtd. {item.quantity}</p>
                  </div>
                  <p className="font-semibold tabular-nums">{formatCurrency((item.unit_price ?? 0) * item.quantity)}</p>
                </li>
              );
            })}
          </ul>
          <dl className="mt-6 grid gap-2 border-t border-[var(--border-hairline)] pt-4 text-sm">
            <div className="flex justify-between text-[var(--text-secondary)]">
              <dt>Subtotal</dt>
              <dd className="tabular-nums">{formatCurrency(subtotal)}</dd>
            </div>
            <div className="flex justify-between text-[var(--text-secondary)]">
              <dt>Frete</dt>
              <dd className="tabular-nums">{selectedShipping ? formatCurrency(selectedShipping.price) : "a calcular"}</dd>
            </div>
            <div className="mt-2 flex justify-between border-t border-[var(--border-hairline)] pt-3 text-base font-semibold">
              <dt>Total</dt>
              <dd className="tabular-nums">{formatCurrency(total)}</dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
