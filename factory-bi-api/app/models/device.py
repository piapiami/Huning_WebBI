"""Device-related Pydantic models"""

from datetime import datetime
from decimal import Decimal
from enum import IntEnum
from typing import Optional
from pydantic import BaseModel, Field, computed_field


class DeviceStatus(IntEnum):
    """Device status enumeration"""
    RUNNING = 0   # 运行生产
    WAITING = 1   # 待机
    ALARM = 2     # 警告
    # OFFLINE = 3 不再前端展示，但保留数据隔离，统计中完全排除


def status_to_text(status: int) -> str:
    """Convert status code to text.

    Status=3 (offline) is fully isolated from frontend display and is normalized to no_data.
    """
    mapping = {
        0: "running",
        1: "waiting",
        2: "alarm",
        3: "no_data",
    }
    return mapping.get(status, "no_data")


class Parameter(BaseModel):
    """Device parameter model"""
    name: str = Field(default="", alias="Name")
    pass_rate: Decimal = Field(default=Decimal("0"), alias="PassRate")
    unit: str = Field(default="", alias="Unit")
    nominal_value: Optional[Decimal] = Field(default=None, alias="NominalValue")
    lower_limit: Optional[Decimal] = Field(default=None, alias="LowerLimit")
    upper_limit: Optional[Decimal] = Field(default=None, alias="UpperLimit")

    class Config:
        populate_by_name = True


class Device(BaseModel):
    """Device model"""
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    island_name: Optional[str] = Field(default=None, alias="IslandName")
    status: str = Field(default="no_data", alias="Status")  # Changed to string for frontend compatibility
    status_since: datetime = Field(alias="StatusSince")
    status_duration_minutes: int = Field(default=0, alias="StatusDurationMinutes")
    status_text: str = Field(default="no_data", alias="StatusText")
    is_active: bool = Field(default=True, alias="IsActive")
    oee: Decimal = Field(default=Decimal("0"), alias="OEE")
    work_order_count: int = Field(default=0, alias="WorkOrderCount")
    parameters: list[Parameter] = Field(default_factory=list, alias="Parameters")

    class Config:
        populate_by_name = True


class DeviceStatistics(BaseModel):
    """Device statistics model"""
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    current_status: int = Field(alias="CurrentStatus")
    running_minutes: int = Field(default=0, alias="RunningMinutes")
    waiting_minutes: int = Field(default=0, alias="WaitingMinutes")
    alarm_minutes: int = Field(default=0, alias="AlarmMinutes")
    # offline_minutes 已移除，离线时长不参与统计
    oee: Decimal = Field(default=Decimal("0"), alias="OEE")

    class Config:
        populate_by_name = True


class TimelineSegment(BaseModel):
    """Timeline segment model"""
    status: str = Field(default="unknown")
    start_time: datetime = Field(alias="StartTime")
    end_time: Optional[datetime] = Field(default=None, alias="EndTime")
    duration_minutes: int = Field(default=0, alias="DurationMinutes")

    class Config:
        populate_by_name = True


class DeviceTimeline(BaseModel):
    """Device timeline model"""
    device_id: int = Field(alias="DeviceId")
    timeline: list[TimelineSegment] = Field(default_factory=list, alias="Timeline")
    summary: dict[str, int] = Field(default_factory=dict, alias="Summary")

    class Config:
        populate_by_name = True


class ParameterDataPoint(BaseModel):
    """Parameter data point model"""
    timestamp: datetime = Field(alias="Timestamp")
    value: Decimal = Field(alias="Value")
    is_pass: bool = Field(default=True, alias="IsPass")
    order_number: str = Field(default="", alias="OrderNumber")
    operator: Optional[str] = Field(default=None, alias="Operator")
    upper_limit: Optional[Decimal] = Field(default=None, alias="UpperLimit")
    lower_limit: Optional[Decimal] = Field(default=None, alias="LowerLimit")
    nominal: Optional[Decimal] = Field(default=None, alias="Nominal")

    class Config:
        populate_by_name = True


class ParameterLimits(BaseModel):
    """Parameter limits model"""
    upper_limit: Optional[Decimal] = Field(default=None, alias="UpperLimit")
    lower_limit: Optional[Decimal] = Field(default=None, alias="LowerLimit")
    nominal: Optional[Decimal] = Field(default=None, alias="Nominal")

    class Config:
        populate_by_name = True


class ParameterStatistics(BaseModel):
    """Parameter statistics model"""
    total_points: int = Field(default=0, alias="TotalPoints")
    pass_points: int = Field(default=0, alias="PassPoints")
    fail_points: int = Field(default=0, alias="FailPoints")
    pass_rate: Decimal = Field(default=Decimal("0"), alias="PassRate")
    average: Decimal = Field(default=Decimal("0"), alias="Average")
    maximum: Decimal = Field(default=Decimal("0"), alias="Maximum")
    minimum: Decimal = Field(default=Decimal("0"), alias="Minimum")

    class Config:
        populate_by_name = True


class ParameterTrendData(BaseModel):
    """Parameter trend data model"""
    device_id: int = Field(alias="DeviceId")
    param_name: str = Field(default="", alias="ParamName")
    unit: str = Field(default="", alias="Unit")
    limits: ParameterLimits = Field(default_factory=ParameterLimits, alias="Limits")
    data_points: list[ParameterDataPoint] = Field(default_factory=list, alias="DataPoints")
    statistics: ParameterStatistics = Field(default_factory=ParameterStatistics, alias="Statistics")

    class Config:
        populate_by_name = True


class DateTimeRange(BaseModel):
    """Date time range model"""
    from_time: datetime = Field(alias="From")
    to_time: datetime = Field(alias="To")

    class Config:
        populate_by_name = True


class CompletedOrder(BaseModel):
    """Completed order model"""
    order_number: str = Field(default="", alias="OrderNumber")
    completed_at: datetime = Field(alias="CompletedAt")
    part_count: int = Field(default=0, alias="PartCount")

    class Config:
        populate_by_name = True


class WorkOrderSummary(BaseModel):
    """Work order summary model"""
    device_id: int = Field(alias="DeviceId")
    period: DateTimeRange = Field(alias="Period")
    work_order_count: int = Field(default=0, alias="WorkOrderCount")
    completed_orders: list[CompletedOrder] = Field(default_factory=list, alias="CompletedOrders")

    class Config:
        populate_by_name = True


class KpiData(BaseModel):
    """KPI data model"""
    total: int = Field(default=0, alias="Total")
    running: int = Field(default=0, alias="Running")
    waiting: int = Field(default=0, alias="Waiting")
    alarm: int = Field(default=0, alias="Alarm")
    oee_avg: Decimal = Field(default=Decimal("0"), alias="OeeAvg")
    work_order_total: int = Field(default=0, alias="WorkOrderTotal")

    class Config:
        populate_by_name = True


class IslandSummary(BaseModel):
    """Island summary model"""
    island_name: str = Field(default="", alias="IslandName")
    devices: int = Field(default=0, alias="Devices")
    running: int = Field(default=0, alias="Running")
    waiting: int = Field(default=0, alias="Waiting")
    alarm: int = Field(default=0, alias="Alarm")
    avg_oee: Decimal = Field(default=Decimal("0"), alias="AvgOEE")

    class Config:
        populate_by_name = True


class TopDevice(BaseModel):
    """Top device model (for alarm ranking)"""
    device_id: int = Field(alias="DeviceId")
    device_name: str = Field(default="", alias="DeviceName")
    island_name: str = Field(default="", alias="IslandName")
    status: str = Field(default="unknown")
    duration_minutes: int = Field(default=0, alias="DurationMinutes")

    class Config:
        populate_by_name = True


class OverviewStats(BaseModel):
    """Overview statistics model"""
    kpi: KpiData = Field(default_factory=KpiData, alias="Kpi")
    islands: list[IslandSummary] = Field(default_factory=list, alias="Islands")
    top: list[TopDevice] = Field(default_factory=list, alias="Top")

    class Config:
        populate_by_name = True
