"""Machine Catalog API router"""

from typing import Optional
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from loguru import logger

from app.database import Database, get_database
from app.services.machine_catalog_service import MachineCatalogService


router = APIRouter(prefix="/api/machine-catalog", tags=["machine-catalog"])


def get_service(db: Database = Depends(get_database)) -> MachineCatalogService:
    return MachineCatalogService(db)


class CreateMachineCatalogRequest(BaseModel):
    Id: int = Field(alias="id")
    Name: str = Field(alias="name")
    GroupId: Optional[int] = Field(default=None, alias="groupId")

    class Config:
        populate_by_name = True  # Accept both "Id" and "id"


class UpdateMachineCatalogRequest(BaseModel):
    Name: str = Field(alias="name")
    GroupId: Optional[int] = Field(default=None, alias="groupId")

    class Config:
        populate_by_name = True


@router.get("")
async def get_all(service: MachineCatalogService = Depends(get_service)):
    """Get all machine catalog items"""
    try:
        items = await service.get_all()
        return items
    except Exception as ex:
        logger.error(f"Error getting machine catalog: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/{item_id}")
async def get_item(item_id: int, service: MachineCatalogService = Depends(get_service)):
    """Get machine catalog item by ID"""
    try:
        item = await service.get(item_id)
        if item is None:
            raise HTTPException(status_code=404, detail="Machine not found")
        return item
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error getting machine {item_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("")
async def create_item(
    request: CreateMachineCatalogRequest,
    service: MachineCatalogService = Depends(get_service)
):
    """Create a new machine catalog item"""
    try:
        created = await service.create(request.model_dump())
        return created
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as ex:
        logger.error(f"Error creating machine: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/{item_id}")
async def update_item(
    item_id: int,
    request: UpdateMachineCatalogRequest,
    service: MachineCatalogService = Depends(get_service)
):
    """Update an existing machine catalog item"""
    try:
        updated = await service.update(item_id, request.model_dump())
        if updated is None:
            raise HTTPException(status_code=404, detail="Machine not found")
        return updated
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error updating machine {item_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/{item_id}")
async def delete_item(item_id: int, service: MachineCatalogService = Depends(get_service)):
    """Delete a machine catalog item"""
    try:
        success = await service.delete(item_id)
        if not success:
            raise HTTPException(status_code=404, detail="Machine not found")
        return {"message": "deleted"}
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error deleting machine {item_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")

