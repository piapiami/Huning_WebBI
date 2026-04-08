"""Production API router"""

from datetime import datetime, date
from typing import Optional
from fastapi import APIRouter, Query, HTTPException, Depends
from pydantic import BaseModel, Field
from loguru import logger

from app.database import Database, get_database
from app.services.production_service import ProductionService


router = APIRouter(prefix="/api/production", tags=["production"])


def get_service(db: Database = Depends(get_database)) -> ProductionService:
    return ProductionService(db)


class UpsertProductionRequest(BaseModel):
    IslandID: int = Field(alias="islandID")
    Number: float = Field(alias="number")
    Time: date = Field(alias="time")
    Operator: Optional[str] = Field(default="", alias="operator")

    class Config:
        populate_by_name = True  # Accept both "IslandID" and "islandID"


class BulkProductionItem(BaseModel):
    IslandID: int = Field(alias="islandID")
    Number: float = Field(alias="number")
    Time: date = Field(alias="time")
    Operator: Optional[str] = Field(default="", alias="operator")

    class Config:
        populate_by_name = True


class BulkUpsertProductionRequest(BaseModel):
    Items: list[BulkProductionItem] = Field(alias="items")
    Operator: Optional[str] = Field(default=None, alias="operator")

    class Config:
        populate_by_name = True


@router.get("")
async def get_by_date(
    service: ProductionService = Depends(get_service),
    production_date: Optional[date] = Query(None, alias="date")
):
    """Get production plans by date (default: today)"""
    try:
        the_date = production_date or date.today()
        rows = await service.get_by_date(datetime.combine(the_date, datetime.min.time()))
        return rows
    except Exception as ex:
        logger.error(f"Error getting production by date: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("")
async def upsert(
    request: UpsertProductionRequest,
    service: ProductionService = Depends(get_service)
):
    """Upsert a production plan (by IslandID + Date)"""
    try:
        dto = await service.upsert({
            "IslandID": request.IslandID,
            "Number": request.Number,
            "Time": request.Time,
            "Operator": request.Operator
        })
        if dto is None:
            logger.error(
                f"Upsert returned null: IslandID={request.IslandID}, Time={request.Time}, Number={request.Number}"
            )
            raise HTTPException(status_code=500, detail="Upsert completed but no data returned")
        return dto
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error upserting production: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/bulk")
async def bulk_upsert(
    request: BulkUpsertProductionRequest,
    service: ProductionService = Depends(get_service)
):
    """Bulk upsert production plans"""
    try:
        items = [
            {
                "IslandID": item.IslandID,
                "Number": item.Number,
                "Time": item.Time,
                "Operator": item.Operator
            }
            for item in request.Items
        ]
        logger.info(f"Bulk upsert: {len(items)} items, Operator={request.Operator}")
        for it in items:
            logger.debug(f"  Item: IslandID={it['IslandID']}, Number={it['Number']}, Time={it['Time']}")
        rows = await service.upsert_bulk({
            "Items": items,
            "Operator": request.Operator
        })
        logger.info(f"Bulk upsert completed: {len(rows)} saved")
        return rows
    except Exception as ex:
        import traceback
        logger.error(f"Error bulk upserting production: {ex}")
        logger.error(f"Traceback: {traceback.format_exc()}")
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(ex)}")


@router.delete("/{production_id}")
async def delete_production(
    production_id: int,
    service: ProductionService = Depends(get_service)
):
    """Delete a production row by id"""
    try:
        success = await service.delete(production_id)
        if not success:
            raise HTTPException(status_code=404, detail="Production not found")
        return {"deleted": 1}
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error deleting production {production_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")
