"""Machine catalog Pydantic models"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class MachineCatalogItem(BaseModel):
    """Machine catalog item model"""
    id: int = Field(alias="Id")
    device_id: Optional[int] = Field(default=None, alias="DeviceID")
    name: str = Field(default="", alias="Name")
    group_id: Optional[int] = Field(default=None, alias="GroupID")
    update_time: Optional[datetime] = Field(default=None, alias="UpdateTime")

    class Config:
        populate_by_name = True


class UpdateMachineCatalogRequest(BaseModel):
    """Update machine catalog request model"""
    device_id: Optional[int] = Field(default=None, alias="DeviceID")
    name: Optional[str] = Field(default=None, alias="Name")
    group_id: Optional[int] = Field(default=None, alias="GroupID")

    class Config:
        populate_by_name = True

