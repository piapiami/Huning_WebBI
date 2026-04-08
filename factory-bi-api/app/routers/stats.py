"""Stats API router"""

from datetime import datetime, timezone, timedelta
from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Depends
from loguru import logger

from app.database import Database, get_database
from app.services.device_service import DeviceService


router = APIRouter(prefix="/api/stats", tags=["stats"])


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


@router.get("/overview")
async def get_overview(
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to"),
    island_name: Optional[str] = Query(None, alias="islandName"),
    status: Optional[int] = Query(None),
    q: Optional[str] = Query(None),
    device_ids: Optional[str] = Query(None, alias="deviceIds")
):
    """Get overview statistics"""
    try:
        logger.info(f"Overview request - from_time: {from_time}, to_time: {to_time}")
        from_date, to_date = normalize_time_range(from_time, to_time, 24)
        logger.info(f"Normalized time range - from_date: {from_date}, to_date: {to_date}")
        
        # Parse device IDs if provided
        device_id_list = None
        if device_ids:
            device_id_list = [int(id.strip()) for id in device_ids.split(",") if id.strip().isdigit()]
            device_id_list = [id for id in device_id_list if id > 0] or None
        
        stats = await service.get_overview_stats(from_date, to_date, island_name, status, q, device_id_list)
        return stats
    except Exception as ex:
        import traceback
        error_detail = traceback.format_exc()
        logger.error(f"Error getting overview stats: {ex}")
        logger.error(f"Traceback: {error_detail}")
        # Graceful fallback to avoid前端卡住/展示旧数据
        return {
            "Kpi": {
                "Total": 0,
                "Running": 0,
                "Waiting": 0,
                "Alarm": 0,
                "OeeAvg": 0,
                "WorkOrderTotal": 0,
            },
            "Islands": [],
            "Top": [],
        }


@router.get("/island/{island_name}")
async def get_island_summary(
    island_name: str,
    service: DeviceService = Depends(get_device_service),
    from_time: Optional[datetime] = Query(None, alias="from"),
    to_time: Optional[datetime] = Query(None, alias="to")
):
    """Get island summary by name"""
    try:
        from_date, to_date = normalize_time_range(from_time, to_time, 24)

        # For now, use get_overview_stats and filter by island
        stats = await service.get_overview_stats(from_date, to_date, island_name, None, None, None)

        islands = stats.get("Islands", [])
        for island in islands:
            if island.get("IslandName") == island_name:
                return island

        raise HTTPException(status_code=404, detail="Island not found")
    except HTTPException:
        raise
    except Exception as ex:
        import traceback
        error_detail = traceback.format_exc()
        logger.error(f"Error getting island summary for {island_name}: {ex}")
        logger.error(f"Traceback: {error_detail}")
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(ex)}")
