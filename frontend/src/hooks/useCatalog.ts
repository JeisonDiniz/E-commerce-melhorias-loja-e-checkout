import { useEffect, useState } from "react";
import { fetchCategories, fetchProducts } from "../api/catalog";
import type { Category, Product } from "../types";

// Catálogo completo (são poucas dezenas de produtos), buscado uma vez e
// compartilhado entre Início, Coleções e Produto para a navegação ficar instantânea.
let cache: Promise<{ products: Product[]; categories: Category[] }> | null = null;

function load() {
  if (!cache) {
    cache = Promise.all([fetchProducts({ limit: 100 }), fetchCategories()])
      .then(([products, categories]) => ({ products, categories }))
      .catch((err) => {
        cache = null; // permite tentar de novo na próxima montagem
        throw err;
      });
  }
  return cache;
}

export function useCatalog() {
  const [state, setState] = useState<{ products: Product[]; categories: Category[]; loading: boolean; error: boolean }>({
    products: [],
    categories: [],
    loading: true,
    error: false,
  });

  useEffect(() => {
    let alive = true;
    load()
      .then((data) => alive && setState({ ...data, loading: false, error: false }))
      .catch(() => alive && setState((s) => ({ ...s, loading: false, error: true })));
    return () => {
      alive = false;
    };
  }, []);

  return state;
}
