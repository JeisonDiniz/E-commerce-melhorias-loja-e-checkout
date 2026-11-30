import type { Product } from "../types";

// Coleções da vitrine. Não existem no banco: são recortes do catálogo por
// marca ou estação (campos que todo produto já tem), definidos aqui.
export interface Collection {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  match: (p: Product) => boolean;
}

export const COLLECTIONS: Collection[] = [
  {
    slug: "urbana-co",
    name: "Urbana Co.",
    tagline: "Feito pra rua",
    description: "Peças largas, estampas e cargo. O streetwear da casa, pra usar do rolê ao trabalho.",
    match: (p) => p.brand === "Urbana Co.",
  },
  {
    slug: "inverno",
    name: "Inverno",
    tagline: "Camadas pro frio",
    description: "Puffer, moletom, flanela e tricot. Tudo o que esquenta sem perder o estilo.",
    match: (p) => p.season === "inverno",
  },
  {
    slug: "bela-moda",
    name: "Bela Moda",
    tagline: "Leve e feminina",
    description: "Vestidos, cropped e jeans de cintura alta com caimento pensado pro dia a dia.",
    match: (p) => p.brand === "Bela Moda",
  },
  {
    slug: "verao",
    name: "Verão",
    tagline: "Pouco pano, muito sol",
    description: "Bermudas, camisetas e vestidos frescos pra quando o calor aperta.",
    match: (p) => p.season === "verao",
  },
  {
    slug: "classica-wear",
    name: "Clássica Wear",
    tagline: "Alfaiataria sem drama",
    description: "Camisa social, jeans reto e cinto de couro. O básico bem feito que combina com tudo.",
    match: (p) => p.brand === "Classica Wear",
  },
  {
    slug: "conforto-basics",
    name: "Conforto Basics",
    tagline: "Feito pra ficar em casa",
    description: "Moletons e bermudas macias pra quem não abre mão do conforto.",
    match: (p) => p.brand === "Conforto Basics",
  },
];

export const findCollection = (slug: string) => COLLECTIONS.find((c) => c.slug === slug);

export const coverOf = (p: Product) => (p.images.find((i) => i.is_primary) ?? p.images[0])?.url;
