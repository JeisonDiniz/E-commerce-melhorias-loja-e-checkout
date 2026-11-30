import { Link } from "react-router-dom";
import { useCatalog } from "../../hooks/useCatalog";
import { BlurText } from "../../components/magic/BlurText";
import { NumberTicker } from "../../components/magic/NumberTicker";
import { Reveal } from "../../components/magic/Reveal";
import { SpotlightCard } from "../../components/magic/SpotlightCard";
import { IconArrowRight } from "../../components/ui/icons";

// Como o sistema funciona, na ordem em que os dados andam.
const FLOW = [
  {
    title: "Cada venda mexe no estoque",
    body: "O checkout baixa a quantidade da variante (tamanho e cor) na hora, e todo movimento fica registrado.",
  },
  {
    title: "O modelo prevê a demanda",
    body: "O Prophet projeta as vendas de cada categoria para os próximos 30 dias; o Random Forest estima a demanda de cada item.",
  },
  {
    title: "O painel sugere a reposição",
    body: "Itens que vão faltar viram sugestões de compra. Quem aprova é sempre uma pessoa, nunca o algoritmo.",
  },
];

// Métricas de docs/ml-results.md (holdout temporal sobre 2 anos de vendas simuladas).
const MODELS = [
  { name: "Prophet", scope: "por categoria, 90 dias de teste", mae: "3,07", goal: "meta: abaixo de 5" },
  { name: "Random Forest", scope: "por variante, 4 meses de teste", mae: "2,47", goal: "meta: abaixo de 3" },
];

const STACK = [
  { slug: "react", name: "React" },
  { slug: "typescript", name: "TypeScript" },
  { slug: "tailwindcss", name: "Tailwind CSS" },
  { slug: "fastapi", name: "FastAPI" },
  { slug: "postgresql", name: "PostgreSQL" },
  { slug: "redis", name: "Redis" },
  { slug: "scikitlearn", name: "scikit-learn" },
  { slug: "pandas", name: "pandas" },
];

export function AboutPage() {
  const { products } = useCatalog();
  const variants = products.reduce((n, p) => n + p.variants.length, 0);
  const units = products.reduce((n, p) => n + p.variants.reduce((m, v) => m + (v.stock_quantity ?? 0), 0), 0);

  const stats = [
    { label: "produtos no catálogo", value: products.length },
    { label: "variantes de tamanho e cor", value: variants },
    { label: "peças em estoque agora", value: units },
    { label: "vendas simuladas no treino", value: 55178 },
  ];

  return (
    <div className="mx-auto max-w-[1400px]">
      <header className="pb-16 pt-6 md:pb-24">
        <h1 className="max-w-5xl font-display text-[clamp(2.5rem,6.5vw,5.25rem)]">
          <BlurText lines={["A loja que prevê", "o próprio estoque"]} />
        </h1>
        <p className="mt-6 max-w-[52ch] text-lg leading-relaxed text-[var(--text-secondary)]">
          Um e-commerce de roupas com controle de estoque e previsão de demanda por machine learning, feito como
          trabalho de conclusão de curso.
        </p>
      </header>

      {/* Números vivos do catálogo */}
      <section
        aria-label="Números"
        className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-[var(--border-hairline)] bg-[var(--border-hairline)] md:grid-cols-4"
      >
        {stats.map((s) => (
          <div key={s.label} className="bg-[var(--surface-page)] px-5 py-8 md:px-7">
            <NumberTicker value={s.value} className="font-display text-4xl md:text-5xl" />
            <p className="mt-2 text-sm text-[var(--text-muted)]">{s.label}</p>
          </div>
        ))}
      </section>

      {/* Como funciona */}
      <section className="grid gap-12 py-24 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20" aria-labelledby="como-t">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <h2 id="como-t" className="font-display text-4xl md:text-5xl">
            Como funciona
          </h2>
          <p className="mt-5 max-w-[40ch] text-[var(--text-secondary)]">
            A loja, o estoque e os modelos usam o mesmo banco de dados, então a previsão sempre enxerga as vendas reais.
          </p>
        </div>
        <ol className="relative grid gap-4">
          {FLOW.map((f, i) => (
            <Reveal key={f.title} i={i}>
              <li className="flex gap-5 rounded-3xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-6 md:p-8">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] font-display text-[var(--on-brand)]">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-xl font-semibold tracking-tight">{f.title}</h3>
                  <p className="mt-2 leading-relaxed text-[var(--text-secondary)]">{f.body}</p>
                </div>
              </li>
            </Reveal>
          ))}
        </ol>
      </section>

      {/* Resultado dos modelos */}
      <section
        className="rounded-[2.5rem] bg-[#0c0c0e] px-6 py-14 text-[#f4f4f5] md:px-14 md:py-20"
        aria-labelledby="ml-t"
      >
        <h2 id="ml-t" className="max-w-2xl font-display text-4xl md:text-5xl">
          Erro médio de 2 a 3 peças
        </h2>
        <p className="mt-5 max-w-[56ch] text-[#a8a8b0]">
          Os dois modelos foram avaliados em períodos que nunca viram no treino. O erro absoluto médio (MAE) ficou
          dentro da meta do projeto.
        </p>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          {MODELS.map((m) => (
            <SpotlightCard key={m.name} className="rounded-3xl border border-white/10 bg-white/[0.03]">
              <div className="relative z-20 p-7">
                <p className="text-sm text-[#a8a8b0]">{m.name}</p>
                <p className="mt-3 font-display text-6xl">{m.mae}</p>
                <p className="mt-3 text-sm text-[#a8a8b0]">
                  MAE {m.scope}. <span className="text-[var(--brand)]">{m.goal}</span>
                </p>
              </div>
            </SpotlightCard>
          ))}
        </div>
      </section>

      {/* Tecnologias */}
      <section className="py-24" aria-labelledby="stack-t">
        <h2 id="stack-t" className="font-display text-3xl md:text-4xl">
          Feito com
        </h2>
        <ul className="mt-10 grid grid-cols-4 gap-x-6 gap-y-10 sm:grid-cols-8">
          {STACK.map((t) => (
            <li key={t.slug} title={t.name} className="flex justify-center">
              <span
                role="img"
                aria-label={t.name}
                className="block h-9 w-9 bg-[var(--text-muted)] transition-colors hover:bg-[var(--ink)]"
                style={{
                  mask: `url(https://cdn.simpleicons.org/${t.slug}) center / contain no-repeat`,
                  WebkitMask: `url(https://cdn.simpleicons.org/${t.slug}) center / contain no-repeat`,
                }}
              />
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col items-start justify-between gap-6 rounded-[2.5rem] bg-[var(--brand)] p-8 text-[var(--on-brand)] md:flex-row md:items-center md:p-12">
        <h2 className="max-w-xl font-display text-3xl md:text-4xl">Bora ver a loja?</h2>
        <Link
          to="/colecoes"
          className="inline-flex h-12 shrink-0 items-center gap-2 rounded-full bg-[#0c0c0e] px-7 text-sm font-semibold text-white transition-transform hover:-translate-y-0.5"
        >
          Explorar coleções
          <IconArrowRight width={16} height={16} />
        </Link>
      </section>
    </div>
  );
}
