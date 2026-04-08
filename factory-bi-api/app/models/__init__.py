"""Pydantic models for FactoryBI API"""

from app.models.device import (
    DeviceStatus,
    Device,
    Parameter,
    DeviceStatistics,
    TimelineSegment,
    DeviceTimeline,
    ParameterDataPoint,
    ParameterTrendData,
    ParameterLimits,
    ParameterStatistics,
    WorkOrderSummary,
    DateTimeRange,
    CompletedOrder,
    OverviewStats,
    KpiData,
    IslandSummary,
    TopDevice,
)

from app.models.settings import (
    SystemSettings,
    WorkTimeSettings,
    IslandConfiguration,
    IslandDevice,
    UpdateSettingsRequest,
    UpdateIslandRequest,
    IslandDeviceRequest,
    AvailableDevice,
)

from app.models.production import (
    ProductionPlan,
    CreateProductionPlanRequest,
    UpdateProductionPlanRequest,
)

from app.models.machine_catalog import (
    MachineCatalogItem,
    UpdateMachineCatalogRequest,
)

__all__ = [
    # Device models
    "DeviceStatus",
    "Device",
    "Parameter",
    "DeviceStatistics",
    "TimelineSegment",
    "DeviceTimeline",
    "ParameterDataPoint",
    "ParameterTrendData",
    "ParameterLimits",
    "ParameterStatistics",
    "WorkOrderSummary",
    "DateTimeRange",
    "CompletedOrder",
    "OverviewStats",
    "KpiData",
    "IslandSummary",
    "TopDevice",
    # Settings models
    "SystemSettings",
    "WorkTimeSettings",
    "IslandConfiguration",
    "IslandDevice",
    "UpdateSettingsRequest",
    "UpdateIslandRequest",
    "IslandDeviceRequest",
    "AvailableDevice",
    # Production models
    "ProductionPlan",
    "CreateProductionPlanRequest",
    "UpdateProductionPlanRequest",
    # Machine catalog models
    "MachineCatalogItem",
    "UpdateMachineCatalogRequest",
]

