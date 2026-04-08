"""Devices API router"""

from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Depends
from loguru import logger

from app.database import Database, get_database
from app.services.device_service import DeviceService


router = APIRouter(prefix="/api/devices", tags=["devices"])


def get_device_service(db: Database = Depends(get_database)) -> DeviceService:
    return DeviceService(db)


def normalize_time_range(
    from_time: Optional[datetime] = None,
    to_time: Optional[datetime] = None,
    default_hours: int = 24
) -> tuple[datetime, datetime]:
    """Normalize time range - convert to naive datetime (remove timezone info)

    Uses local time for comparison since device status timestamps are in local time.
    """
    from datetime import timedelta

    # Get current time as naive local datetime (not UTC)
    now_naive = datetime.now()

    # Helper to convert to naive datetime (convert UTC to local, then strip timezone info)
    def to_naive(dt: Optional[datetime]) -> Optional[datetime]:
        if dt is None:
            return None
        if dt.tzinfo is not None:
            # Convert UTC to local time first, then remove timezone info
            # astimezone() without args converts to system local timezone
            local_dt = dt.astimezone()
            return local_dt.replace(tzinfo=None)
        return dt

    # Convert input times to naive
    from_date = to_naive(from_time) or (now_naive - timedelta(hours=default_hours))
    to_date = to_naive(to_time) or now_naive

    # Ensure time range doesn't exceed current time
    if to_date > now_naive:
        to_date = now_naive
    if from_date > now_naive:
        from_date = now_naive - timedelta(hours=default_hours)

    return from_date, to_date


@router.get("/all")
async def get_all_devices(service: DeviceService = Depends(get_device_service)):
    """Get all devices (for device filter dropdown)"""
    try:
        devices = await service.get_all_devices()
        return devices
    except Exception as ex:
        logger.warning(f"Error getting all devices (database may not be configured): {ex}")
        # Return empty list when database is not available
        return []


@router.get("/status-calendar")
async def get_status_calendar(
    service: DeviceService = Depends(get_device_service),
    from_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    to_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    days: int = Query(7, ge=1, le=30, description="Number of days if from_date/to_date not specified")
):
    """Get status calendar data for all devices over a date range

    Returns a matrix of devices x dates with status distribution for each cell
    """
    try:
        calendar = await service.get_status_calendar(from_date, to_date, days)
        return calendar
    except Exception as ex:
        logger.warning(f"Error getting status calendar (database may not be configured): {ex}")
        # Return empty calendar when database is not available
        return {"devices": [], "dates": [], "data": []}


@router.get("")
async def get_devices(
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to"),
    island_name: Optional[str] = Query(None, alias="islandName"),
    status: Optional[int] = Query(None),
    q: Optional[str] = Query(None),
    device_ids: Optional[str] = Query(None, alias="deviceIds"),
    include_parameters: Optional[bool] = Query(True, alias="includeParameters"),
):
    """Get devices with filtering"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        
        # Parse device IDs if provided
        device_id_list = None
        if device_ids:
            device_id_list = [int(id.strip()) for id in device_ids.split(",") if id.strip().isdigit()]
            device_id_list = [id for id in device_id_list if id > 0] or None
        
        devices = await service.get_devices(
            from_date,
            to_date,
            island_name,
            status,
            q,
            device_id_list,
            include_parameters=include_parameters if include_parameters is not None else True,
        )
        return devices
    except Exception as ex:
        logger.warning(f"Error getting devices (database may not be configured): {ex}")
        # Return empty list when database is not available
        return []


@router.get("/{device_id}")
async def get_device(
    device_id: int,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to")
):
    """Get device by ID"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        
        device = await service.get_device(device_id, from_date, to_date)
        if device is None:
            raise HTTPException(status_code=404, detail="Device not found")
        
        return device
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error getting device {device_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{device_id}/timeline")
async def get_device_timeline(
    device_id: int,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to"),
    granularity: str = Query("hour")
):
    """Get device timeline"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        
        timeline = await service.get_device_timeline(device_id, from_date, to_date, granularity)
        return timeline
    except Exception as ex:
        logger.error(f"Error getting device timeline for {device_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{device_id}/params/{param_name}/trend")
async def get_parameter_trend(
    device_id: int,
    param_name: str,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to"),
    interval: str = Query("30min")
):
    """Get parameter trend data"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        
        trend_data = await service.get_parameter_trend(device_id, param_name, from_date, to_date, interval)
        return trend_data
    except Exception as ex:
        logger.error(f"Error getting parameter trend for device {device_id}, param {param_name}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{device_id}/workorders")
async def get_device_work_orders(
    device_id: int,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to")
):
    """Get device work order summary"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)

        summary = await service.get_device_work_order_summary(device_id, from_date, to_date)
        return summary
    except Exception as ex:
        logger.error(f"Error getting work orders for device {device_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{device_id}/oee-trend")
async def get_device_oee_trend(
    device_id: int,
    service: DeviceService = Depends(get_device_service),
    days: int = Query(7, ge=1, le=30, description="Number of days to retrieve OEE trend")
):
    """Get daily OEE trend for a device over the last N days"""
    try:
        trend = await service.get_device_oee_trend(device_id, days)
        return trend
    except Exception as ex:
        logger.error(f"Error getting OEE trend for device {device_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")
