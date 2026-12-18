from decimal import Decimal
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from .safe_url import UnsafeUrl, check_url_syntax


class MissionType(str, Enum):
    BUSINESS_STARTER = "business_starter"
    SMART_PURCHASE = "smart_purchase"


class ManualListing(BaseModel):
    product: Optional[str] = Field(None, max_length=200)
    price: Optional[Decimal] = Field(None, ge=0)

    @field_validator("price", mode="before")
    @classmethod
    def _rupiah(cls, v):
        # people type prices the Indonesian way ('11.400.000', 'Rp 45.000'): read them as rupiah, not as a decimal number
        if isinstance(v, str):
            from .pipeline_core import parse_money
            p = parse_money(v)
            if p is None and v.strip():
                raise ValueError("harga tidak dikenali; tulis angka saja, mis. 45000")
            return p
        return v
    seller: Optional[str] = Field(None, max_length=200)
    # optional store data typed by the user (treated as unverified: it can only add caution, never reassurance)
    store_rating: Optional[str] = Field(None, max_length=20)
    review_count: Optional[str] = Field(None, max_length=40)
    sold: Optional[str] = Field(None, max_length=40)
    store_label: Optional[str] = Field(None, max_length=80)


class SmartPurchaseInput(BaseModel):
    upload_ids: list[str] = Field(default_factory=list, max_length=5)
    url: Optional[str] = Field(None, max_length=2000)
    manual: Optional[ManualListing] = None
    allow_equivalent: bool = False
    budget_max: Optional[Decimal] = Field(None, ge=0)

    @field_validator("url")
    @classmethod
    def _url(cls, v):
        if v is None:
            return v
        try:
            return check_url_syntax(v)
        except UnsafeUrl as e:
            raise ValueError(str(e))

    @model_validator(mode="after")
    def _need_one_source(self):
        m = self.manual
        has_manual = bool(m and (m.product or m.price is not None or m.seller))
        if not (self.upload_ids or self.url or has_manual):
            raise ValueError("provide a screenshot, a link, or manual product details")
        return self


class BusinessStarterInput(BaseModel):
    description: str = Field(min_length=10, max_length=2000)
    capital: Optional[Decimal] = Field(None, ge=0)
    location: Optional[str] = Field(None, max_length=200)
    preferences: Optional[str] = Field(None, max_length=1000)
    assumptions: Optional[dict] = None


class MissionCreate(BaseModel):
    type: MissionType
    input: dict
