import { api } from "./client";
import type { Order, OrderStatus, PaymentMethod } from "../types";

// Preço e prazo do frete são recalculados no servidor; aqui vai só o serviço escolhido.
export async function checkout(shippingAddressId: string, paymentMethod: PaymentMethod, shippingService: string): Promise<Order> {
  const { data } = await api.post<Order>("/orders", {
    shipping_address_id: shippingAddressId,
    payment_method: paymentMethod,
    shipping_service: shippingService,
  });
  return data;
}

export async function fetchMyOrders(): Promise<Order[]> {
  const { data } = await api.get<Order[]>("/orders/me");
  return data;
}

export async function fetchAllOrders(params: { status?: OrderStatus; skip?: number; limit?: number } = {}): Promise<Order[]> {
  const { data } = await api.get<Order[]>("/orders", { params });
  return data;
}

export async function updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
  const { data } = await api.patch<Order>(`/orders/${orderId}/status`, null, { params: { new_status: status } });
  return data;
}