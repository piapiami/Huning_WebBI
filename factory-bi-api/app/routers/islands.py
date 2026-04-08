"""Islands API router"""

from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Depends
from loguru import logger

from app.database import Database, get_database
from app.services.device_service import DeviceService


router = APIRouter(prefix="/api/islands", tags=["islands"])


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


@router.get("")
async def get_islands(
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to")
):
    """Get all islands summary"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        islands = await service.get_island_summaries(from_date, to_date)
        return islands
    except Exception as ex:
        logger.error(f"Error getting islands: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{island_name}")
async def get_island(
    island_name: str,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to")
):
    """Get island by name"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        island = await service.get_island_summary(island_name, from_date, to_date)
        if island is None:
            raise HTTPException(status_code=404, detail="Island not found")
        return island
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error getting island {island_name}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{island_name}/devices")
async def get_island_devices(
    island_name: str,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to"),
    status: Optional[int] = Query(None),
    q: Optional[str] = Query(None)
):
    """Get devices in an island"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        devices = await service.get_devices(from_date, to_date, island_name, status, q)
        return devices
    except Exception as ex:
        logger.error(f"Error getting devices for island {island_name}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")

