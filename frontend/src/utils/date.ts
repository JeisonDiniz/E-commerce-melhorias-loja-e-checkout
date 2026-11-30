// Datas "AAAA-MM-DD" vindas da API são dias do calendário, não instantes.
// `new Date("2025-04-11")` interpreta como meia-noite UTC, e no Brasil (UTC-3)
// isso vira 10/04 às 21h. Montando a data em horário local o dia fica certo.
export function parseDay(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(y, m - 1, d);
}

// 11/04/2025
export function formatDay(iso: string): string {
  return parseDay(iso).toLocaleDateString("pt-BR");
}

// 11/04
export function formatDayMonth(iso: string): string {
  return parseDay(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

// abr/25 (eixo de séries que atravessam mais de um ano)
export function formatMonthYear(iso: string): string {
  const d = parseDay(iso);
  const month = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
  return `${month}/${String(d.getFullYear()).slice(2)}`;
}
