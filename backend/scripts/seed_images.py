"""Carrega as fotos de demonstração dos produtos (backend/seed_media/products).

Uso (na pasta backend, com o venv ativo, depois do seed_database):

    python -m scripts.seed_images

Cada produto do catálogo de demonstração recebe 1 ou 2 fotos: a primeira é a
capa (is_primary) e a segunda aparece ao passar o mouse no card da loja.
As fotos são gravadas pelo mesmo StorageBackend do upload do painel admin, então
funcionam igual a uma foto enviada pela interface.

É idempotente: produtos que já têm alguma foto (inclusive enviada pelo admin)
são pulados. Para recarregar, apague as fotos pelo painel e rode de novo.
Créditos das fotos em seed_media/CREDITOS.md.
"""

import asyncio
import sys
import uuid
from pathlib import Path

from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.core.database import AsyncSessionLocal, engine  # noqa: E402
from app.core.storage import storage  # noqa: E402
from app.models.catalog import Product, ProductImage  # noqa: E402

MEDIA_DIR = Path(__file__).resolve().parents[1] / "seed_media" / "products"

# Nome do produto (como está em database/seed/catalog.py) -> prefixo dos arquivos.
PHOTOS = {
    "Boné Aba Reta": "bone",
    "Calça Cargo": "cargo",
    "Calça Jeans Reta": "jeans-reta",
    "Calça Jeans Skinny": "skinny",
    "Calça Moletom": "calca-moletom",
    "Camisa Feminina Cropped": "cropped",
    "Camisa Social Slim": "social",
    "Camisa Xadrez Flanela": "xadrez",
    "Camiseta Básica Algodão": "basica",
    "Camiseta Estampada Streetwear": "estampada",
    "Camiseta Gola V Feminina": "gola-v",
    "Camiseta Longline": "longline",
    "Cinto de Couro": "cinto",
    "Casaco de Frio Puffer": "puffer",
    "Corta-Vento": "corta-vento",
    "Jaqueta Jeans": "jaqueta-jeans",
    "Moletom Canguru": "canguru",
    "Moletom Careca Oversized": "careca",
    "Bermuda Moletom": "bermuda-moletom",
    "Bermuda Sarja": "sarja",
    "Short Jeans Feminino": "short-jeans",
    "Vestido Curto Verão": "vestido-curto",
    "Vestido Midi Floral": "midi",
    "Vestido Tricot": "tricot",
}


async def main() -> None:
    added = skipped = 0
    async with AsyncSessionLocal() as session:
        products = (await session.execute(select(Product))).scalars().all()
        with_images = set((await session.execute(select(ProductImage.product_id).distinct())).scalars().all())

        for product in products:
            prefix = PHOTOS.get(product.name)
            if not prefix or product.id in with_images:
                skipped += 1
                continue
            files = sorted(MEDIA_DIR.glob(f"{prefix}-*.webp"))
            for order, file in enumerate(files):
                key = f"products/{product.id}/{uuid.uuid4()}.webp"
                storage.save(file.read_bytes(), key)
                session.add(
                    ProductImage(
                        product_id=product.id,
                        storage_key=key,
                        alt_text=product.name,
                        sort_order=order,
                        is_primary=order == 0,
                    )
                )
                added += 1
        await session.commit()
    await engine.dispose()
    print(f"{added} fotos adicionadas; {skipped} produtos pulados (já tinham foto ou não são do catálogo de demonstração).")


if __name__ == "__main__":
    asyncio.run(main())
