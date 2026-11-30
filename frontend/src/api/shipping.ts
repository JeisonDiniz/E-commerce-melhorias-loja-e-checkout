import { api } from "./client";

export interface ShippingOption {
  service: string;
  price: number;
  deadline_days: number;
}

export async function quoteShipping(cep: string, items: { variant_id: string; quantity: number }[]): Promise<ShippingOption[]> {
  const { data } = await api.post<{ options: ShippingOption[] }>("/shipping/quote", { cep_destino: cep, items });
  return data.options;
}
