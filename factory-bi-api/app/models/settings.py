"""Settings-related Pydantic models"""

from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


class WorkTimeSettings(BaseModel):
    """Work time settings model"""
    start_time: str = Field(default="08:30", alias="StartTime")
    end_time: str = Field(default="18:00", alias="EndTime")
    refresh_interval_seconds: int = Field(default=20, alias="RefreshIntervalSeconds")
    enabled: bool = Field(default=True, alias="Enabled")

    class Config:
        populate_by_name = True


class IslandDevice(BaseModel):
    """Island device model"""
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    sort_order: int = Field(default=0, alias="SortOrder")
    is_active: bool = Field(default=True, alias="IsActive")

    class Config:
        populate_by_name = True


class IslandConfiguration(BaseModel):
    """Island configuration model"""
    id: int = Field(alias="Id")
    name: str = Field(default="", alias="Name")
    description: str = Field(default="", alias="Description")
    sort_order: int = Field(default=0, alias="SortOrder")
    is_active: bool = Field(default=True, alias="IsActive")
    show_work_order_count: bool = Field(default=True, alias="ShowWorkOrderCount")
    devices: list[IslandDevice] = Field(default_factory=list, alias="Devices")
    created_at: datetime = Field(default_factory=datetime.utcnow, alias="CreatedAt")
    updated_at: datetime = Field(default_factory=datetime.utcnow, alias="UpdatedAt")

    class Config:
        populate_by_name = True


class SystemSettings(BaseModel):
    """System settings model"""
    work_time: WorkTimeSettings = Field(default_factory=WorkTimeSettings, alias="WorkTime")
    islands: list[IslandConfiguration] = Field(default_factory=list, alias="Islands")

    class Config:
        populate_by_name = True


class UpdateSettingsRequest(BaseModel):
    """Update settings request model"""
    work_time: Optional[WorkTimeSettings] = Field(default=None, alias="WorkTime")
    islands: Optional[list[IslandConfiguration]] = Field(default=None, alias="Islands")

    class Config:
        populate_by_name = True


class IslandDeviceRequest(BaseModel):
    """Island device request model"""
    device_id: int = Field(alias="DeviceId")
    sort_order: int = Field(default=0, alias="SortOrder")
    is_active: bool = Field(default=True, alias="IsActive")

    class Config:
        populate_by_name = True


class UpdateIslandRequest(BaseModel):
    """Update island request model"""
    name: str = Field(alias="Name")
    description: str = Field(default="", alias="Description")
    devices: list[IslandDeviceRequest] = Field(default_factory=list, alias="Devices")

    class Config:
        populate_by_name = True


class AvailableDevice(BaseModel):
    """Available device model"""
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    status: str = Field(default="", alias="Status")
    is_assigned: bool = Field(default=False, alias="IsAssigned")
    assigned_island: Optional[str] = Field(default=None, alias="AssignedIsland")

    class Config:
        populate_by_name = True

