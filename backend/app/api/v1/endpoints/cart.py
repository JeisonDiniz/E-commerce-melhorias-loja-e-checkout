import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user
from app.core.database import get_db
from app.core.storage import storage
from app.models.catalog import Product, ProductImage, ProductVariant
from app.models.commerce import Cart, CartItem
from app.models.inventory import Inventory
from app.models.user import User
from app.schemas.commerce import CartItemRead, CartItemCreate, CartItemUpdate, CartRead

router = APIRouter(prefix="/cart", tags=["Carrinho"])

# Os itens são sempre lidos com SELECT explícito (nunca via `cart.items`):
# no SQLAlchemy async, acessar uma coleção não carregada dispara um lazy-load
# síncrono proibido ("MissingGreenlet"), o que derrubava com 500 o primeiro
# item adicionado por toda conta nova.


async def _get_or_create_cart(db: AsyncSession, user_id: uuid.UUID) -> Cart:
    cart = (await db.execute(select(Cart).where(Cart.user_id == user_id))).scalar_one_or_none()
    if cart is None:
        cart = Cart(user_id=user_id)
        db.add(cart)
        await db.flush()
        await db.refresh(cart, attribute_names=["items"])
    return cart


async def _cart_items(db: AsyncSession, cart_id: uuid.UUID) -> list[CartItem]:
    result = await db.execute(select(CartItem).where(CartItem.cart_id == cart_id))
    return list(result.scalars().all())


async def _own_item(db: AsyncSession, cart_id: uuid.UUID, item_id: uuid.UUID) -> CartItem:
    """Busca o item garantindo que ele pertence ao carrinho do usuário logado."""
    item = (
        await db.execute(select(CartItem).where(CartItem.id == item_id, CartItem.cart_id == cart_id))
    ).scalar_one_or_none()
    if item is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Item não encontrado no carrinho")
    return item


async def _check_available(db: AsyncSession, variant_id: uuid.UUID, quantity: int) -> None:
    """Recusa variante inexistente/inativa e quantidade acima do estoque, com
    mensagem clara, em vez de deixar o erro aparecer só no checkout."""
    row = (
        await db.execute(
            select(ProductVariant.active, Product.active, Inventory.quantity)
            .join(Product, Product.id == ProductVariant.product_id)
            .outerjoin(Inventory, Inventory.variant_id == ProductVariant.id)
            .where(ProductVariant.id == variant_id)
        )
    ).first()
    if row is None or not row[0] or not row[1]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Produto indisponível")
    available = row[2] or 0
    if quantity > available:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"Só temos {available} unidade(s) desse item em estoque" if available else "Item esgotado",
        )


async def _to_cart_read(db: AsyncSession, cart: Cart) -> CartRead:
    """Enriquece cada item do carrinho com SKU/nome/preço da variante para exibição."""
    items: list[CartItemRead] = []
    for item in await _cart_items(db, cart.id):
        stmt = (
            select(ProductVariant, Product.name)
            .join(Product, Product.id == ProductVariant.product_id)
            .where(ProductVariant.id == item.variant_id)
        )
        row = (await db.execute(stmt)).first()
        variant, product_name = row if row else (None, None)

        image_url = None
        if variant is not None:
            # Prioriza uma foto da MESMA cor da variante no carrinho; sem
            # nenhuma daquela cor, cai pra foto "geral" (color IS NULL) e só
            # por último qualquer foto de outra cor — mesma lógica de
            # fallback da galeria em ProductDetailPage, resolvida aqui no
            # back-end (o carrinho não carrega o produto inteiro).
            #
            # Precisa ser um CASE explícito, não `(color == variant.color)`
            # direto: em SQL, comparar uma coluna NULL com qualquer valor dá
            # NULL (não FALSE), e o Postgres ordena NULL antes de qualquer
            # valor em ORDER BY ... DESC por padrão — na prática, a foto
            # "geral" (color NULL) sempre vencia a foto da cor certa, o
            # oposto da prioridade pretendida. Testado e confirmado via API
            # antes dessa correção.
            color_rank = case(
                (ProductImage.color == variant.color, 2),
                (ProductImage.color.is_(None), 1),
                else_=0,
            )
            image_stmt = (
                select(ProductImage)
                .where(ProductImage.product_id == variant.product_id)
                .order_by(color_rank.desc(), ProductImage.is_primary.desc(), ProductImage.sort_order.asc())
                .limit(1)
            )
            image_result = await db.execute(image_stmt)
            image = image_result.scalars().first()
            if image is not None:
                image_url = storage.url_for(image.storage_key)

        items.append(
            CartItemRead(
                id=item.id,
                variant_id=item.variant_id,
                quantity=item.quantity,
                sku=variant.sku if variant else None,
                product_name=product_name,
                unit_price=variant.price if variant else None,
                image_url=image_url,
            )
        )
    return CartRead(id=cart.id, user_id=cart.user_id, items=items)


@router.get("", response_model=CartRead)
async def get_cart(current_user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> CartRead:
    cart = await _get_or_create_cart(db, current_user.id)
    await db.commit()
    return await _to_cart_read(db, cart)


@router.post("/items", response_model=CartRead, status_code=status.HTTP_201_CREATED)
async def add_item(
    payload: CartItemCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartRead:
    cart = await _get_or_create_cart(db, current_user.id)

    existing_item = (
        await db.execute(select(CartItem).where(CartItem.cart_id == cart.id, CartItem.variant_id == payload.variant_id))
    ).scalar_one_or_none()
    new_quantity = payload.quantity + (existing_item.quantity if existing_item else 0)
    await _check_available(db, payload.variant_id, new_quantity)

    if existing_item is not None:
        existing_item.quantity = new_quantity
    else:
        db.add(CartItem(cart_id=cart.id, variant_id=payload.variant_id, quantity=payload.quantity))

    await db.commit()
    return await _to_cart_read(db, cart)


@router.patch("/items/{item_id}", response_model=CartRead)
async def update_item(
    item_id: uuid.UUID,
    payload: CartItemUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> CartRead:
    cart = await _get_or_create_cart(db, current_user.id)
    item = await _own_item(db, cart.id, item_id)
    await _check_available(db, item.variant_id, payload.quantity)

    item.quantity = payload.quantity
    await db.commit()
    return await _to_cart_read(db, cart)


@router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_item(
    item_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    cart = await _get_or_create_cart(db, current_user.id)
    item = await _own_item(db, cart.id, item_id)
    await db.delete(item)
    await db.commit()
