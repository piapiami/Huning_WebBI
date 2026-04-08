"""Production-related Pydantic models"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class ProductionPlan(BaseModel):
    """Production plan model"""
    id: int = Field(alias="Id")
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    order_number: str = Field(default="", alias="OrderNumber")
    product_name: str = Field(default="", alias="ProductName")
    planned_quantity: int = Field(default=0, alias="PlannedQuantity")
    completed_quantity: int = Field(default=0, alias="CompletedQuantity")
    start_time: Optional[datetime] = Field(default=None, alias="StartTime")
    end_time: Optional[datetime] = Field(default=None, alias="EndTime")
    status: str = Field(default="pending", alias="Status")
    created_at: datetime = Field(default_factory=datetime.utcnow, alias="CreatedAt")
    updated_at: datetime = Field(default_factory=datetime.utcnow, alias="UpdatedAt")

    class Config:
        populate_by_name = True


class CreateProductionPlanRequest(BaseModel):
    """Create production plan request model"""
    device_id: int = Field(alias="DeviceId")
    order_number: str = Field(alias="OrderNumber")
    product_name: str = Field(default="", alias="ProductName")
    planned_quantity: int = Field(alias="PlannedQuantity")
    start_time: Optional[datetime] = Field(default=None, alias="StartTime")
    end_time: Optional[datetime] = Field(default=None, alias="EndTime")

    class Config:
        populate_by_name = True


class UpdateProductionPlanRequest(BaseModel):
    """Update production plan request model"""
    order_number: Optional[str] = Field(default=None, alias="OrderNumber")
    product_name: Optional[str] = Field(default=None, alias="ProductName")
    planned_quantity: Optional[int] = Field(default=None, alias="PlannedQuantity")
    completed_quantity: Optional[int] = Field(default=None, alias="CompletedQuantity")
    start_time: Optional[datetime] = Field(default=None, alias="StartTime")
    end_time: Optional[datetime] = Field(default=None, alias="EndTime")
    status: Optional[str] = Field(default=None, alias="Status")

    class Config:
        populate_by_name = True

