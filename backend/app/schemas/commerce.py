import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import OrderStatus, PaymentMethod, PaymentStatus


class CartItemCreate(BaseModel):
    variant_id: uuid.UUID
    quantity: int = Field(gt=0)


class CartItemUpdate(BaseModel):
    quantity: int = Field(gt=0)


class CartItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    variant_id: uuid.UUID
    quantity: int
    # Dados de exibição (produto/preço/foto), enriquecidos pelo endpoint a
    # partir da variante — evita o front-end ter que buscar cada produto
    # separadamente.
    sku: str | None = None
    product_name: str | None = None
    unit_price: float | None = None
    image_url: str | None = None


class CartRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    items: list[CartItemRead] = []


class OrderCreate(BaseModel):
    """Cria um pedido a partir do carrinho atual do usuário autenticado.

    O cliente informa só QUAL serviço de frete escolheu (ex. "Econômico"),
    vindo de uma cotação prévia em `POST /shipping/quote`. Preço e prazo são
    recalculados no servidor a partir do CEP do endereço e dos itens do
    carrinho: aceitar o valor enviado pelo navegador permitiria fechar um
    pedido com frete R$ 0 editando a requisição.
    """

    shipping_address_id: uuid.UUID
    payment_method: PaymentMethod
    shipping_service: str = Field(min_length=1, max_length=100)


class OrderItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    variant_id: uuid.UUID
    quantity: int
    unit_price: float


class OrderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    shipping_address_id: uuid.UUID
    status: OrderStatus
    total_amount: float
    shipping_service: str | None = None
    shipping_cost: float = 0
    shipping_deadline_days: int | None = None
    created_at: datetime
    items: list[OrderItemRead] = []


class PaymentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_id: uuid.UUID
    method: PaymentMethod
    status: PaymentStatus
    amount: float
    paid_at: datetime | None
    installments: int | None = None
    card_brand: str | None = None
    card_last4: str | None = None
    # Só preenchidos enquanto o Pix está pendente — o front usa isso pra
    # mostrar o QR code; nunca contém dado de cartão.
    pix_qr_code: str | None = None
    pix_qr_code_base64: str | None = None


class PixPaymentCreate(BaseModel):
    order_id: uuid.UUID


class CardPaymentCreate(BaseModel):
    order_id: uuid.UUID
    # Token de uso único gerado pelo SDK do gateway NO NAVEGADOR do cliente
    # (Mercado Pago Payment Brick) — o número do cartão/CVV nunca passa por
    # aqui nem por nenhum outro campo desta API.
    token: str
    installments: int = Field(default=1, ge=1, le=12)


class PaymentStatusRead(BaseModel):
    """Resposta enxuta para o front fazer polling do status do pagamento
    enquanto aguarda a confirmação assíncrona via webhook."""

    order_status: OrderStatus
    payment_status: PaymentStatus
