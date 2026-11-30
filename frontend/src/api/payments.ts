import { api } from "./client";

export interface PixPayment {
  id: string;
  status: string;
  pix_qr_code?: string | null;
  pix_qr_code_base64?: string | null;
}

// Gera a cobrança Pix no Mercado Pago. Responde 503 quando o gateway não está
// configurado neste ambiente (MERCADO_PAGO_ACCESS_TOKEN vazio).
export async function payWithPix(orderId: string): Promise<PixPayment> {
  const { data } = await api.post<PixPayment>("/payments/pix", { order_id: orderId });
  return data;
}
