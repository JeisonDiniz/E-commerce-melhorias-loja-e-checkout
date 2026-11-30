import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models.enums import UserRole


class UserCreate(BaseModel):
    """Payload do cadastro público (POST /auth/register).

    Propositalmente SEM campo `role`: quem se cadastra pela API é sempre
    `customer` (ver app/api/v1/endpoints/auth.py::register). Contas
    staff/manager/admin só são criadas via backend/scripts/seed_database.py
    ou diretamente no banco — nunca por um endpoint público, para que
    ninguém consiga se auto-promover a administrador.
    """

    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    # bcrypt só considera os primeiros 72 bytes; limitar evita a falsa
    # impressão de que uma senha maior é "mais forte".
    password: str = Field(min_length=8, max_length=72)

    @field_validator("email")
    @classmethod
    def _lowercase_email(cls, v: str) -> str:
        # E-mail guardado sempre em minúsculas: "Ana@x.com" e "ana@x.com" são a mesma conta.
        return v.strip().lower()


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: EmailStr
    role: UserRole
    is_active: bool
    created_at: datetime


class AddressCreate(BaseModel):
    street: str
    number: str
    complement: str | None = None
    neighborhood: str
    city: str
    state: str
    zip_code: str
    is_default: bool = False


class AddressRead(AddressCreate):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
