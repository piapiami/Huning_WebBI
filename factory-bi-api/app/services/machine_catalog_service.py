"""Machine Catalog service for managing device catalog"""

from typing import Optional
from loguru import logger

from app.database import Database


class MachineCatalogService:
    """Service for machine catalog operations"""

    def __init__(self, db: Database):
        self.db = db

    async def get_all(self) -> list[dict]:
        """Get all machine catalog items"""
        sql = "SELECT Id, Name, GroupID as GroupId, UpdateTime FROM aq.MachineCatalog ORDER BY Id"
        return await self.db.fetch_all(sql)

    async def get(self, id: int) -> Optional[dict]:
        """Get a single machine catalog item by ID"""
        sql = "SELECT Id, Name, GroupID as GroupId, UpdateTime FROM aq.MachineCatalog WHERE Id=?"
        return await self.db.fetch_one(sql, (id,))

    async def create(self, request: dict) -> Optional[dict]:
        """Create a new machine catalog item"""
        id = request.get("Id")
        name = request.get("Name")
        group_id = request.get("GroupId")

        if not id or id <= 0:
            raise ValueError("Id must be positive and match DeviceStatus.ID if applicable")
        if not name:
            raise ValueError("Name is required")

        insert_sql = """
            INSERT INTO aq.MachineCatalog (Id, DeviceID, Name, GroupID, UpdateTime)
            VALUES (?, ?, ?, ?, SYSUTCDATETIME())
        """
        await self.db.execute(insert_sql, (id, id, name, group_id))

        select_sql = "SELECT Id, Name, GroupID as GroupId, UpdateTime FROM aq.MachineCatalog WHERE Id=?"
        return await self.db.fetch_one(select_sql, (id,))

    async def update(self, id: int, request: dict) -> Optional[dict]:
        """Update an existing machine catalog item"""
        name = request.get("Name")
        group_id = request.get("GroupId")

        update_sql = """
            UPDATE aq.MachineCatalog
            SET Name = ?, GroupID = ?, UpdateTime = SYSUTCDATETIME()
            WHERE Id = ?
        """
        rows = await self.db.execute(update_sql, (name, group_id, id))
        if rows == 0:
            return None

        select_sql = "SELECT Id, Name, GroupID as GroupId, UpdateTime FROM aq.MachineCatalog WHERE Id=?"
        return await self.db.fetch_one(select_sql, (id,))

    async def delete(self, id: int) -> bool:
        """Delete a machine catalog item"""
        sql = "DELETE FROM aq.MachineCatalog WHERE Id=?"
        rows = await self.db.execute(sql, (id,))
        return rows > 0

