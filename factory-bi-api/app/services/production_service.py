"""Production service for managing production data"""

from datetime import datetime
from typing import Optional
from loguru import logger

from app.database import Database


class ProductionService:
    """Service for production operations"""

    def __init__(self, db: Database):
        self.db = db

    async def get_by_date(self, date: datetime) -> list[dict]:
        """Get production data for a specific date"""
        the_date = date.date() if hasattr(date, 'date') else date
        
        sql = """
            SELECT p.Id, p.IslandID, p.Number, p.[Time], ic.Name AS IslandName
            FROM aq.Production p
            LEFT JOIN aq.IslandConfiguration ic ON ic.Id = p.IslandID
            WHERE p.[Time] = ?
            ORDER BY ic.SortOrder, ic.Name
        """
        
        return await self.db.fetch_all(sql, (the_date,))

    async def upsert(self, request: dict) -> Optional[dict]:
        """Create or update a production record

        Uses UPDATE + INSERT pattern instead of MERGE for better aioodbc compatibility.
        """
        island_id = request.get("IslandID")
        number = request.get("Number")
        time = request.get("Time")
        operator = request.get("Operator", "")

        if hasattr(time, 'date'):
            time = time.date()

        try:
            # Step 1: Try UPDATE first
            update_sql = """
                UPDATE aq.Production
                SET Number = ?, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = ?
                WHERE IslandID = ? AND [Time] = ?
            """
            await self.db.execute(update_sql, (
                number, operator or '', island_id, time
            ))

            # Step 2: Check whether row exists after UPDATE.
            # Some SQL Server + ODBC combinations may return unreliable rowcount.
            select_sql = """
                SELECT p.Id, p.IslandID, p.Number, p.[Time], ic.Name AS IslandName
                FROM aq.Production p
                LEFT JOIN aq.IslandConfiguration ic ON ic.Id = p.IslandID
                WHERE p.IslandID = ? AND p.[Time] = ?
            """
            saved = await self.db.fetch_one(select_sql, (island_id, time))

            if saved is None:
                # Step 3: INSERT if row still not found
                insert_sql = """
                    INSERT INTO aq.Production (IslandID, Number, [Time], CreatedAt, UpdatedAt, UpdatedBy)
                    VALUES (?, ?, ?, SYSUTCDATETIME(), SYSUTCDATETIME(), ?)
                """
                await self.db.execute(insert_sql, (
                    island_id, number, time, operator or ''
                ))
                saved = await self.db.fetch_one(select_sql, (island_id, time))

            if saved is None:
                raise RuntimeError(
                    f"Upsert production finished but no row found: IslandID={island_id}, Time={time}"
                )

            return saved
        except Exception as e:
            logger.error(f"Upsert production failed: IslandID={island_id}, Time={time}, Number={number}, Error={e}")
            raise

    async def upsert_bulk(self, request: dict) -> list[dict]:
        """Bulk create or update production records

        Uses UPDATE + INSERT pattern instead of MERGE for better aioodbc compatibility.
        Each island is processed independently; partial success is allowed.
        """
        items = request.get("Items", [])
        global_operator = request.get("Operator")
        results = []

        for item in items:
            operator = global_operator or item.get("Operator", "")
            island_id = item.get("IslandID")
            number = item.get("Number")
            time = item.get("Time")

            if hasattr(time, 'date'):
                time = time.date()

            if island_id is None:
                logger.warning(f"Skipping item with null IslandID: {item}")
                continue

            try:
                # Step 1: Try UPDATE first
                update_sql = """
                    UPDATE aq.Production
                    SET Number = ?, UpdatedAt = SYSUTCDATETIME(), UpdatedBy = ?
                    WHERE IslandID = ? AND [Time] = ?
                """
                await self.db.execute(update_sql, (
                    number, operator or '', island_id, time
                ))

                # Step 2: Check whether row exists after UPDATE
                select_sql = """
                    SELECT p.Id, p.IslandID, p.Number, p.[Time], ic.Name AS IslandName
                    FROM aq.Production p
                    LEFT JOIN aq.IslandConfiguration ic ON ic.Id = p.IslandID
                    WHERE p.IslandID = ? AND p.[Time] = ?
                """
                result = await self.db.fetch_one(select_sql, (island_id, time))

                if result is None:
                    # Step 3: INSERT if row still not found
                    insert_sql = """
                        INSERT INTO aq.Production (IslandID, Number, [Time], CreatedAt, UpdatedAt, UpdatedBy)
                        VALUES (?, ?, ?, SYSUTCDATETIME(), SYSUTCDATETIME(), ?)
                    """
                    await self.db.execute(insert_sql, (
                        island_id, number, time, operator or ''
                    ))
                    result = await self.db.fetch_one(select_sql, (island_id, time))

                if result:
                    results.append(result)
                    logger.debug(f"Bulk upsert OK: IslandID={island_id}, Number={number}")
                else:
                    logger.warning(
                        f"Bulk upsert item completed but no row found: IslandID={island_id}, Time={time}"
                    )
            except Exception as e:
                logger.error(f"Bulk upsert item failed: IslandID={island_id}, Time={time}, Number={number}, Error={e}")
                # Continue processing remaining items instead of aborting entire batch
                continue

        return results

    async def delete(self, id: int) -> bool:
        """Delete a production record"""
        sql = "DELETE FROM aq.Production WHERE Id=?"
        rows = await self.db.execute(sql, (id,))
        return rows > 0
