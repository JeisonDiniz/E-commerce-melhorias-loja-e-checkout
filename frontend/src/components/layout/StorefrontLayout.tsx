import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from "motion/react";
import { useAuthStore, isStaff } from "../../store/authStore";
import { useCartStore, cartItemCount } from "../../store/cartStore";
import { IconMenu, IconUser, IconBag, IconX } from "../ui/icons";
import { ThemeToggle } from "../ui/ThemeToggle";
import { WhatsAppButton } from "../ui/WhatsAppButton";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `rounded-full px-3.5 py-1.5 text-sm transition-colors ${
    isActive ? "bg-[var(--accent-soft)] font-medium text-[var(--ink)]" : "text-[var(--text-secondary)] hover:text-[var(--ink)]"
  }`;

const menuItemClass = "block rounded-xl px-3 py-2.5 text-sm hover:bg-[var(--accent-soft)]";

export function StorefrontLayout() {
  const { user, logout } = useAuthStore();
  const { cart, refresh } = useCartStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Navbar flutuante (no espírito do "Floating Navbar" da Aceternity):
  // ganha fundo de vidro depois que a página rola um pouco.
  const reduceMotion = useReducedMotion();
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 12));

  useEffect(() => {
    if (user) refresh();
  }, [user, refresh]);

  // Ao trocar de página, volta ao topo (links com #âncora rolam até a seção).
  useEffect(() => {
    if (!window.location.hash) window.scrollTo({ top: 0, behavior: "auto" });
    setMenuOpen(false);
  }, [pathname]);

  const closeMenu = () => setMenuOpen(false);
  const closeProfile = () => setProfileOpen(false);
  const count = cartItemCount(cart);

  const handleLogout = () => {
    closeProfile();
    logout();
    navigate("/login");
  };

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <header className="sticky top-0 z-40 px-3 pt-3 md:px-6">
        <div
          className={`mx-auto flex h-14 max-w-[1400px] items-center justify-between rounded-full border px-2 pl-4 transition-[background-color,border-color,box-shadow] duration-300 md:pl-5 ${
            scrolled || menuOpen
              ? "border-[var(--border-hairline)] bg-[color-mix(in_srgb,var(--surface-card)_78%,transparent)] shadow-[0_8px_30px_-12px_rgb(0_0_0/0.25)] backdrop-blur-xl"
              : "border-transparent bg-transparent"
          }`}
        >
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              className="-ml-1 flex h-9 w-9 items-center justify-center rounded-full text-[var(--ink)] sm:hidden"
              aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
              aria-expanded={menuOpen}
            >
              {menuOpen ? <IconX /> : <IconMenu />}
            </button>
            <Link to="/" className="flex items-center gap-2 font-display text-lg">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand)] text-[13px] text-[var(--on-brand)]">
                LV
              </span>
              <span className="hidden md:inline">Store</span>
            </Link>
          </div>

          <nav className="hidden items-center gap-1 sm:flex" aria-label="Principal">
            <NavLink to="/" end className={navLinkClass}>
              Início
            </NavLink>
            <NavLink to="/colecoes" className={navLinkClass}>
              Coleções
            </NavLink>
            <a href="/#catalogo" className={navLinkClass({ isActive: false })}>
              Catálogo
            </a>
            <NavLink to="/sobre" className={navLinkClass}>
              Sobre
            </NavLink>
            {user && (
              <NavLink to="/meus-pedidos" className={navLinkClass}>
                Meus pedidos
              </NavLink>
            )}
            {isStaff(user) && (
              <NavLink to="/admin" className={navLinkClass}>
                Painel admin
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-1.5">
            <ThemeToggle className="h-9 w-9 border-transparent" />
            <Link
              to="/carrinho"
              aria-label={`Sacola${count ? `, ${count} ${count === 1 ? "item" : "itens"}` : ""}`}
              className={`relative flex h-9 items-center gap-2 rounded-full pl-3.5 pr-1 text-sm font-medium transition-transform active:scale-[0.97] ${
                pathname === "/carrinho" ? "bg-[var(--brand)] text-[var(--on-brand)]" : "bg-[var(--ink)] text-[var(--on-ink)]"
              }`}
            >
              Sacola
              <span className="flex h-7 min-w-7 items-center justify-center rounded-full bg-[var(--on-ink)] px-1.5 text-xs font-semibold text-[var(--ink)]">
                {count > 0 ? count : <IconBag width={14} height={14} />}
              </span>
            </Link>

            {user ? (
              <div className="relative">
                <button
                  onClick={() => setProfileOpen((v) => !v)}
                  title={user.name}
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-strong)] text-sm font-semibold uppercase"
                >
                  {user.name.charAt(0)}
                </button>

                <AnimatePresence>
                  {profileOpen && (
                    <>
                      <button
                        className="fixed inset-0 z-10 cursor-default bg-transparent"
                        onClick={closeProfile}
                        aria-hidden="true"
                        tabIndex={-1}
                      />
                      <motion.div
                        role="menu"
                        initial={{ opacity: 0, y: -6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -6, scale: 0.97 }}
                        transition={{ duration: 0.18 }}
                        className="absolute right-0 top-12 z-20 w-56 origin-top-right rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-1.5 shadow-xl"
                      >
                        <p className="truncate px-3 py-2 text-xs text-[var(--text-muted)]">{user.name}</p>
                        <NavLink to="/meus-pedidos" onClick={closeProfile} className={menuItemClass}>
                          Meus pedidos
                        </NavLink>
                        {isStaff(user) && (
                          <NavLink to="/admin" onClick={closeProfile} className={menuItemClass}>
                            Painel admin
                          </NavLink>
                        )}
                        <button
                          onClick={handleLogout}
                          className={`${menuItemClass} w-full text-left text-[var(--status-critical)]`}
                        >
                          Sair
                        </button>
                      </motion.div>
                    </>
                  )}
                </AnimatePresence>
              </div>
            ) : (
              <Link
                to="/login"
                aria-label="Entrar"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border-strong)]"
              >
                <IconUser width={16} height={16} />
              </Link>
            )}
          </div>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <>
              <button className="fixed inset-0 -z-10 cursor-default bg-black/30" onClick={closeMenu} aria-hidden="true" tabIndex={-1} />
              <motion.nav
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="mx-auto mt-2 flex max-w-[1400px] flex-col gap-0.5 rounded-3xl border border-[var(--border-hairline)] bg-[var(--surface-card)] p-2 shadow-xl sm:hidden"
              >
                <NavLink to="/" end onClick={closeMenu} className={menuItemClass}>
                  Início
                </NavLink>
                <NavLink to="/colecoes" onClick={closeMenu} className={menuItemClass}>
                  Coleções
                </NavLink>
                <a href="/#catalogo" onClick={closeMenu} className={menuItemClass}>
                  Catálogo
                </a>
                <NavLink to="/sobre" onClick={closeMenu} className={menuItemClass}>
                  Sobre o projeto
                </NavLink>
                <NavLink to="/carrinho" onClick={closeMenu} className={menuItemClass}>
                  Sacola
                </NavLink>
                {user ? (
                  <>
                    <NavLink to="/meus-pedidos" onClick={closeMenu} className={menuItemClass}>
                      Meus pedidos
                    </NavLink>
                    {isStaff(user) && (
                      <NavLink to="/admin" onClick={closeMenu} className={menuItemClass}>
                        Painel admin
                      </NavLink>
                    )}
                    <button
                      onClick={() => {
                        closeMenu();
                        handleLogout();
                      }}
                      className={`${menuItemClass} text-left`}
                    >
                      Sair ({user.name.split(" ")[0]})
                    </button>
                  </>
                ) : (
                  <>
                    <NavLink to="/login" onClick={closeMenu} className={menuItemClass}>
                      Entrar
                    </NavLink>
                    <NavLink to="/cadastro" onClick={closeMenu} className={menuItemClass}>
                      Criar conta
                    </NavLink>
                  </>
                )}
              </motion.nav>
            </>
          )}
        </AnimatePresence>
      </header>

      <main className="w-full flex-1 px-4 py-8 md:px-10 lg:px-16">
        {/* Entrada suave a cada troca de página */}
        <motion.div
          key={pathname}
          initial={reduceMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          <Outlet />
        </motion.div>
      </main>

      <footer className="mt-16 border-t border-[var(--border-hairline)] px-4 md:px-10 lg:px-16">
        <div className="mx-auto grid max-w-[1400px] gap-8 py-12 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <p className="font-display text-4xl leading-none md:text-5xl">LV Store</p>
            <p className="mt-4 max-w-[42ch] text-sm leading-relaxed text-[var(--text-secondary)]">
              Loja virtual com controle de estoque e previsão de demanda por machine learning. Projeto de TCC.
            </p>
          </div>
          <nav className="grid content-start gap-2 text-sm" aria-label="Loja">
            <p className="mb-1 text-xs font-medium uppercase tracked text-[var(--text-muted)]">Loja</p>
            <a href="/#catalogo" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Catálogo
            </a>
            <Link to="/colecoes" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Coleções
            </Link>
            <Link to="/sobre" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Sobre o projeto
            </Link>
            <Link to="/carrinho" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Sacola
            </Link>
            <Link to="/meus-pedidos" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Meus pedidos
            </Link>
          </nav>
          <nav className="grid content-start gap-2 text-sm" aria-label="Conta">
            <p className="mb-1 text-xs font-medium uppercase tracked text-[var(--text-muted)]">Conta</p>
            <Link to="/login" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Entrar
            </Link>
            <Link to="/cadastro" className="text-[var(--text-secondary)] hover:text-[var(--ink)]">
              Criar conta
            </Link>
          </nav>
        </div>
        <p className="mx-auto max-w-[1400px] border-t border-[var(--border-hairline)] py-6 text-xs text-[var(--text-muted)]">
          © {new Date().getFullYear()} LV Store. Fotos de apoio: Unsplash.
        </p>
      </footer>

      <WhatsAppButton />
    </div>
  );
}
