"""
Cotação de frete via Melhor Envio, com tabela interna de reserva.

Sem MELHOR_ENVIO_TOKEN (ambiente de desenvolvimento/demonstração), a cotação
usa `_local_table`: uma tabela simples por região do CEP e peso. Assim o
checkout funciona de ponta a ponta sem conta no Melhor Envio.

Isolado em service (em vez de ficar direto no endpoint) porque a mesma
lógica de "somar peso/dimensões das variantes do carrinho" será reutilizada
quando o checkout precisar reconferir o frete antes de criar o pedido.
"""
import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.catalog import ProductVariant
from app.schemas.shipping import ShippingItemInput, ShippingOption


async def quote_shipping(
    db: AsyncSession, cep_destino: str, items: list[ShippingItemInput]
) -> list[ShippingOption]:
    variant_ids = [item.variant_id for item in items]
    quantity_by_id = {item.variant_id: item.quantity for item in items}
    result = await db.execute(select(ProductVariant).where(ProductVariant.id.in_(variant_ids)))
    variants = {v.id: v for v in result.scalars().all()}

    total_weight_grams = 0
    max_height_cm = 0.0
    max_width_cm = 0.0
    total_length_cm = 0.0
    for variant_id, quantity in quantity_by_id.items():
        variant = variants.get(variant_id)
        if variant is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"Variante {variant_id} não encontrada")
        total_weight_grams += variant.weight_grams * quantity
        max_height_cm = max(max_height_cm, float(variant.height_cm))
        max_width_cm = max(max_width_cm, float(variant.width_cm))
        # Simplificação: empilha o comprimento por unidade. Empacotamento
        # ótimo (bin packing) fica fora do escopo do TCC.
        total_length_cm += float(variant.length_cm) * quantity

    if not settings.MELHOR_ENVIO_TOKEN:
        return _local_table(cep_destino, total_weight_grams)

    async with httpx.AsyncClient(base_url=settings.MELHOR_ENVIO_BASE_URL, timeout=10) as client:
        response = await client.post(
            "/api/v2/me/shipment/calculate",
            headers={
                "Authorization": f"Bearer {settings.MELHOR_ENVIO_TOKEN}",
                "User-Agent": "Loja Virtual TCC (contato@loja.com)",
            },
            json={
                "from": {"postal_code": settings.MELHOR_ENVIO_CEP_ORIGEM},
                "to": {"postal_code": cep_destino},
                "package": {
                    "weight": round(total_weight_grams / 1000, 3),  # kg
                    "height": max_height_cm,
                    "width": max_width_cm,
                    "length": total_length_cm,
                },
            },
        )

    if response.status_code >= 400:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, f"Melhor Envio recusou a cotação: {response.text[:300]}"
        )

    data = response.json()
    return [
        ShippingOption(service=item["name"], price=float(item["price"]), deadline_days=item["delivery_time"])
        for item in data
        if "error" not in item
    ]


# Faixas do primeiro dígito do CEP -> (multiplicador de preço, prazo em dias).
# Origem da loja em SP (CEP 0xxxx): quanto mais longe, mais caro e demorado.
_REGIONS = {
    "0": (1.0, 3), "1": (1.0, 4),            # SP
    "2": (1.2, 5), "3": (1.2, 5),            # RJ, ES, MG
    "8": (1.3, 6), "9": (1.3, 6),            # PR, SC, RS
    "7": (1.45, 7),                          # DF, GO, TO, MT, MS, RO, AC
    "4": (1.7, 9), "5": (1.7, 9), "6": (1.7, 10),  # Nordeste e Norte
}


def _local_table(cep_destino: str, total_weight_grams: int) -> list[ShippingOption]:
    digits = "".join(ch for ch in cep_destino if ch.isdigit())
    if len(digits) != 8:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "CEP inválido")
    multiplier, deadline = _REGIONS.get(digits[0], (1.5, 8))
    extra_kg = max(0.0, total_weight_grams / 1000 - 1)
    economico = round((18.90 + 4.50 * extra_kg) * multiplier, 2)
    return [
        ShippingOption(service="Econômico", price=economico, deadline_days=deadline),
        ShippingOption(service="Expresso", price=round(economico * 1.8, 2), deadline_days=max(1, deadline // 2)),
    ]
