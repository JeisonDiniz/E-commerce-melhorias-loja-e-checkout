"""
Fluxo de checkout: carrinho -> pedido -> baixa de estoque -> pagamento.

Mantido em um único service (em vez de espalhar pelo router) porque é uma
transação com múltiplos efeitos colaterais que precisam ser atômicos:
se qualquer passo falhar (ex: item sem estoque), nada deve ser persistido.
"""
import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.email import send_order_confirmation_email
from app.models.commerce import Cart, Order, OrderItem, Payment
from app.models.enums import MovementType, PaymentMethod, PaymentStatus
from app.models.catalog import ProductVariant
from app.models.user import Address, User
from app.schemas.shipping import ShippingItemInput
from app.services.shipping_service import quote_shipping
from app.services.inventory_service import apply_movement


async def checkout(
    db: AsyncSession,
    user_id: uuid.UUID,
    shipping_address_id: uuid.UUID,
    payment_method: PaymentMethod,
    shipping_service: str,
) -> Order:
    result = await db.execute(
        select(Cart).where(Cart.user_id == user_id).options(selectinload(Cart.items))
    )
    cart = result.scalar_one_or_none()
    if cart is None or not cart.items:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Carrinho vazio")

    # O endereço precisa ser do próprio cliente: sem isso, qualquer UUID de
    # endereço de outra pessoa poderia ser usado (e exposto) no pedido.
    address = await db.get(Address, shipping_address_id)
    if address is None or address.user_id != user_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Endereço não encontrado")

    # Frete recalculado aqui, nunca aceito do navegador (ver schemas.OrderCreate).
    options = await quote_shipping(
        db,
        address.zip_code,
        [ShippingItemInput(variant_id=i.variant_id, quantity=i.quantity) for i in cart.items],
    )
    chosen = next((o for o in options if o.service == shipping_service), None)
    if chosen is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Opção de frete indisponível para este endereço")
    shipping_cost = chosen.price
    shipping_deadline_days = chosen.deadline_days

    order = Order(
        user_id=user_id,
        shipping_address_id=shipping_address_id,
        total_amount=0,
        shipping_service=shipping_service,
        shipping_cost=shipping_cost,
        shipping_deadline_days=shipping_deadline_days,
    )
    db.add(order)
    await db.flush()  # garante order.id antes de criar os itens

    total = 0
    for cart_item in cart.items:
        variant = await db.get(ProductVariant, cart_item.variant_id)
        if variant is None or not variant.active:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Produto indisponível no carrinho")

        unit_price = variant.price
        order_item = OrderItem(
            order_id=order.id,
            variant_id=variant.id,
            quantity=cart_item.quantity,
            unit_price=unit_price,
        )
        db.add(order_item)
        total += float(unit_price) * cart_item.quantity

        # Baixa de estoque associada a esta venda (auditável via reference_order_id).
        await apply_movement(
            db,
            variant_id=variant.id,
            movement_type=MovementType.saida,
            quantity=cart_item.quantity,
            reason="venda",
            reference_order_id=order.id,
            created_by=user_id,
        )

    order.total_amount = total + shipping_cost

    payment = Payment(
        order_id=order.id,
        method=payment_method,
        status=PaymentStatus.pendente,
        amount=order.total_amount,
    )
    db.add(payment)

    # Carrinho é esvaziado após a conversão em pedido.
    for cart_item in list(cart.items):
        await db.delete(cart_item)

    await db.commit()
    # Recarrega com os itens: a resposta (OrderRead) lê `order.items`, e no
    # SQLAlchemy async uma coleção não carregada quebra com MissingGreenlet
    # (o pedido era gravado, mas o cliente recebia erro 500).
    order = (
        await db.execute(
            select(Order)
            .where(Order.id == order.id)
            .options(selectinload(Order.items))
            .execution_options(populate_existing=True)
        )
    ).scalar_one()

    # E-mail é "best effort" (ver app/core/email.py): nunca deve impedir o
    # checkout de concluir, mesmo se o envio falhar.
    user = await db.get(User, user_id)
    if user is not None:
        await send_order_confirmation_email(user.email, order.id, float(order.total_amount))

    return order