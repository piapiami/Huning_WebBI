"""Settings service for handling system settings and island configurations"""

from datetime import datetime
from typing import Optional
import json
from loguru import logger

from app.database import Database


class SettingsService:
    """Service for settings operations"""

    def __init__(self, db: Database):
        self.db = db

    async def get_system_settings(self) -> dict:
        """Get all system settings

        Returns camelCase keys to match frontend expectations.
        """
        work_time = await self.get_work_time_settings()
        islands = await self.get_island_configurations()

        return {
            "workTime": work_time,
            "islands": islands
        }

    async def get_work_time_settings(self) -> dict:
        """Get work time settings from database

        Returns camelCase keys to match frontend expectations.
        Database stores PascalCase keys for compatibility with .NET backend.
        """
        def _normalize_days(value, default: int = 30) -> int:
            try:
                parsed = int(value)
                return max(1, min(365, parsed))
            except (TypeError, ValueError):
                return default

        sql = "SELECT ConfigValue FROM aq.SystemConfig WHERE ConfigKey = 'WorkTimeSettings'"
        result = await self.db.fetch_one(sql)

        if result and result.get("ConfigValue"):
            try:
                config = json.loads(result["ConfigValue"])
                # Return camelCase keys for frontend compatibility
                return {
                    "startTime": config.get("StartTime", config.get("startTime", "08:30")),
                    "endTime": config.get("EndTime", config.get("endTime", "18:00")),
                    "refreshIntervalSeconds": config.get("RefreshIntervalSeconds", config.get("refreshIntervalSeconds", 20)),
                    "enabled": config.get("Enabled", config.get("enabled", True)),
                    "carouselIntervalSeconds": config.get("CarouselIntervalSeconds", config.get("carouselIntervalSeconds", 30)),
                    "statusDistributionDefaultDays": _normalize_days(
                        config.get("StatusDistributionDefaultDays", config.get("statusDistributionDefaultDays", 30)),
                    ),
                }
            except json.JSONDecodeError:
                pass

        # Return default settings with camelCase keys
        return {
            "startTime": "08:30",
            "endTime": "18:00",
            "refreshIntervalSeconds": 20,
            "enabled": True,
            "carouselIntervalSeconds": 30,
            "statusDistributionDefaultDays": 30,
        }

    async def get_island_configurations(self) -> list[dict]:
        """Get all active island configurations"""
        # Check if ShowWorkOrderCount column exists
        check_sql = "SELECT CASE WHEN COL_LENGTH('aq.IslandConfiguration','ShowWorkOrderCount') IS NOT NULL THEN 1 ELSE 0 END as HasColumn"
        check_result = await self.db.fetch_one(check_sql)
        has_show_wo = check_result.get("HasColumn", 0) == 1 if check_result else False

        # Get islands
        if has_show_wo:
            islands_sql = """
                SELECT ic.Id, ic.Name, ic.Description, ic.SortOrder, ic.IsActive,
                       ISNULL(ic.ShowWorkOrderCount, 1) AS ShowWorkOrderCount,
                       ic.CreatedAt, ic.UpdatedAt
                FROM aq.IslandConfiguration ic
                WHERE ic.IsActive = 1
                ORDER BY ic.SortOrder, ic.Name
            """
        else:
            islands_sql = """
                SELECT ic.Id, ic.Name, ic.Description, ic.SortOrder, ic.IsActive,
                       CAST(1 AS bit) AS ShowWorkOrderCount,
                       ic.CreatedAt, ic.UpdatedAt
                FROM aq.IslandConfiguration ic
                WHERE ic.IsActive = 1
                ORDER BY ic.SortOrder, ic.Name
            """

        islands = await self.db.fetch_all(islands_sql)

        # Get devices for each island
        devices_sql = """
            SELECT
                id.IslandId,
                id.DeviceId,
                COALESCE(mc.Name, ds.Name) as DeviceName,
                id.SortOrder,
                id.IsActive
            FROM aq.IslandDevice id
            LEFT JOIN aq.MachineCatalog mc ON mc.DeviceID = id.DeviceId
            OUTER APPLY (
                SELECT TOP 1 s.Name
                FROM aq.DeviceStatus s
                WHERE s.DeviceID = id.DeviceId
                ORDER BY s.UploadTime DESC
            ) ds
            WHERE id.IsActive = 1
            ORDER BY id.IslandId, id.SortOrder
        """

        devices = await self.db.fetch_all(devices_sql)

        # Group devices by island
        device_groups = {}
        for d in devices:
            island_id = d.get("IslandId")
            if island_id not in device_groups:
                device_groups[island_id] = []
            device_groups[island_id].append({
                "DeviceId": d.get("DeviceId"),
                "DeviceName": d.get("DeviceName", ""),
                "SortOrder": d.get("SortOrder", 0),
                "IsActive": d.get("IsActive", True),
            })

        # Attach devices to islands
        for island in islands:
            island_id = island.get("Id")
            island["Devices"] = device_groups.get(island_id, [])

        # Handle backward compatibility for ShowWorkOrderCount
        if not has_show_wo:
            map_result = await self.db.fetch_one(
                "SELECT ConfigValue FROM aq.SystemConfig WHERE ConfigKey = 'IslandShowWorkOrders'"
            )
            show_map = {}
            if map_result and map_result.get("ConfigValue"):
                try:
                    show_map = json.loads(map_result["ConfigValue"])
                except json.JSONDecodeError:
                    pass

            for island in islands:
                island_id = island.get("Id")
                island["ShowWorkOrderCount"] = show_map.get(str(island_id), True)

        return islands

    async def get_available_devices(self) -> list[dict]:
        """Get all available devices for island assignment"""
        sql = """
            SELECT
                ISNULL(NULLIF(mc.DeviceID, 0), mc.Id) as DeviceId,
                mc.Name as DeviceName,
                CASE ds.Status
                    WHEN 0 THEN 'running'
                    WHEN 1 THEN 'waiting'
                    WHEN 2 THEN 'alarm'
                    WHEN 3 THEN 'waiting'
                    ELSE 'waiting'
                END as Status,
                CASE WHEN id.DeviceId IS NOT NULL THEN 1 ELSE 0 END as IsAssigned,
                ic.Name as AssignedIsland
            FROM aq.MachineCatalog mc
            OUTER APPLY (
                SELECT TOP 1 s.Status
                FROM aq.DeviceStatus s
                WHERE s.Name = mc.Name
                ORDER BY s.UploadTime DESC
            ) ds
            LEFT JOIN aq.IslandDevice id ON id.DeviceId = ISNULL(NULLIF(mc.DeviceID, 0), mc.Id) AND id.IsActive = 1
            LEFT JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
            ORDER BY mc.Name
        """
        return await self.db.fetch_all(sql)

    async def update_work_time_settings(self, settings: dict) -> bool:
        """Update work time settings

        Uses UPDATE/INSERT to save the WorkTimeSettings configuration.
        Compatible with different table schemas (CreatedAt/UpdatedAt or CreatedDate/ModifiedDate).
        Returns True if the operation was successful.
        """
        from loguru import logger

        config_value = json.dumps(settings)
        logger.info(f"Saving work time settings: {config_value}")

        try:
            # First, check which column names exist in the table
            check_sql = """
                SELECT
                    CASE WHEN COL_LENGTH('aq.SystemConfig', 'UpdatedAt') IS NOT NULL THEN 1 ELSE 0 END as HasUpdatedAt,
                    CASE WHEN COL_LENGTH('aq.SystemConfig', 'ModifiedDate') IS NOT NULL THEN 1 ELSE 0 END as HasModifiedDate
            """
            schema_result = await self.db.fetch_one(check_sql)
            has_updated_at = schema_result.get("HasUpdatedAt", 0) == 1 if schema_result else False
            has_modified_date = schema_result.get("HasModifiedDate", 0) == 1 if schema_result else False

            logger.info(f"Table schema: HasUpdatedAt={has_updated_at}, HasModifiedDate={has_modified_date}")

            # Build UPDATE SQL based on table schema
            if has_updated_at:
                update_sql = """
                    UPDATE aq.SystemConfig
                    SET ConfigValue = ?, UpdatedAt = SYSDATETIME()
                    WHERE ConfigKey = 'WorkTimeSettings'
                """
            elif has_modified_date:
                update_sql = """
                    UPDATE aq.SystemConfig
                    SET ConfigValue = ?, ModifiedDate = GETDATE()
                    WHERE ConfigKey = 'WorkTimeSettings'
                """
            else:
                update_sql = """
                    UPDATE aq.SystemConfig
                    SET ConfigValue = ?
                    WHERE ConfigKey = 'WorkTimeSettings'
                """

            rows_affected = await self.db.execute(update_sql, (config_value,))
            logger.info(f"Update rows affected: {rows_affected}")

            if rows_affected == 0:
                # No existing record, insert new one
                if has_updated_at:
                    insert_sql = """
                        INSERT INTO aq.SystemConfig (ConfigKey, ConfigValue, CreatedAt, UpdatedAt)
                        VALUES ('WorkTimeSettings', ?, SYSDATETIME(), SYSDATETIME())
                    """
                elif has_modified_date:
                    insert_sql = """
                        INSERT INTO aq.SystemConfig (ConfigKey, ConfigValue, CreatedDate, ModifiedDate)
                        VALUES ('WorkTimeSettings', ?, GETDATE(), GETDATE())
                    """
                else:
                    insert_sql = """
                        INSERT INTO aq.SystemConfig (ConfigKey, ConfigValue)
                        VALUES ('WorkTimeSettings', ?)
                    """
                rows_affected = await self.db.execute(insert_sql, (config_value,))
                logger.info(f"Insert rows affected: {rows_affected}")

            return True  # If no exception, consider it successful
        except Exception as ex:
            logger.error(f"Failed to save work time settings: {ex}")
            raise

    async def create_island(self, request: dict) -> Optional[dict]:
        """Create a new island configuration"""
        try:
            # Get max sort order
            max_sort_sql = "SELECT ISNULL(MAX(SortOrder), 0) as MaxSort FROM aq.IslandConfiguration"
            max_result = await self.db.fetch_one(max_sort_sql)
            max_sort = max_result.get("MaxSort", 0) if max_result else 0

            # Insert island
            insert_sql = """
                INSERT INTO aq.IslandConfiguration (Name, Description, SortOrder, IsActive, CreatedAt, UpdatedAt)
                OUTPUT INSERTED.Id
                VALUES (?, ?, ?, 1, SYSUTCDATETIME(), SYSUTCDATETIME())
            """

            island_id = await self.db.fetch_one(insert_sql, (
                request.get("Name", ""),
                request.get("Description", ""),
                max_sort + 1
            ))

            if not island_id:
                return None

            island_id = island_id.get("Id")

            # Add devices
            devices = request.get("Devices", [])
            await self._update_island_devices(island_id, devices)

            return {
                "Id": island_id,
                "Name": request.get("Name", ""),
                "Description": request.get("Description", ""),
                "SortOrder": max_sort + 1,
                "IsActive": True,
                "Devices": devices,
                "CreatedAt": datetime.utcnow().isoformat(),
                "UpdatedAt": datetime.utcnow().isoformat(),
            }
        except Exception as e:
            logger.error(f"Failed to create island: {e}")
            return None

    async def update_island(self, island_id: int, request: dict) -> Optional[dict]:
        """Update an existing island configuration"""
        try:
            update_sql = """
                UPDATE aq.IslandConfiguration
                SET Name = ?, Description = ?, UpdatedAt = SYSUTCDATETIME()
                WHERE Id = ?
            """

            rows_affected = await self.db.execute(update_sql, (
                request.get("Name", ""),
                request.get("Description", ""),
                island_id
            ))

            if rows_affected == 0:
                return None

            # Update devices
            devices = request.get("Devices", [])
            await self._update_island_devices(island_id, devices)

            # Return updated island
            islands = await self.get_island_configurations()
            for island in islands:
                if island.get("Id") == island_id:
                    return island
            return None
        except Exception as e:
            logger.error(f"Failed to update island: {e}")
            return None

    async def update_island_configurations(self, islands: list[dict]) -> list[dict]:
        """Bulk update island configurations

        Accepts both camelCase (from frontend) and PascalCase keys.
        For each island:
        - If id > 0: update existing island
        - If id == 0 or no id: create new island
        Updates SortOrder based on array position.
        """
        try:
            for idx, island in enumerate(islands):
                island_id = island.get("Id", island.get("id", 0))
                name = island.get("Name", island.get("name", ""))
                description = island.get("Description", island.get("description", ""))
                devices = island.get("Devices", island.get("devices", []))
                sort_order = idx + 1

                # Normalize device dicts to PascalCase for _update_island_devices
                normalized_devices = []
                for d in devices:
                    normalized_devices.append({
                        "DeviceId": d.get("DeviceId", d.get("deviceId")),
                        "DeviceName": d.get("DeviceName", d.get("deviceName", "")),
                        "SortOrder": d.get("SortOrder", d.get("sortOrder", 0)),
                        "IsActive": d.get("IsActive", d.get("isActive", True)),
                    })

                if island_id and island_id > 0:
                    # Update existing island
                    update_sql = """
                        UPDATE aq.IslandConfiguration
                        SET Name = ?, Description = ?, SortOrder = ?, UpdatedAt = SYSUTCDATETIME()
                        WHERE Id = ?
                    """
                    await self.db.execute(update_sql, (name, description, sort_order, island_id))
                    await self._update_island_devices(island_id, normalized_devices)
                else:
                    # Create new island
                    insert_sql = """
                        INSERT INTO aq.IslandConfiguration (Name, Description, SortOrder, IsActive, CreatedAt, UpdatedAt)
                        OUTPUT INSERTED.Id
                        VALUES (?, ?, ?, 1, SYSUTCDATETIME(), SYSUTCDATETIME())
                    """
                    result = await self.db.fetch_one(insert_sql, (name, description, sort_order))
                    if result:
                        new_id = result.get("Id")
                        await self._update_island_devices(new_id, normalized_devices)

            # Return fresh island data from database
            return await self.get_island_configurations()
        except Exception as e:
            logger.error(f"Failed to bulk update island configurations: {e}")
            raise

    async def delete_island(self, island_id: int) -> bool:
        """Delete an island configuration"""
        try:
            # Delete island devices first
            await self.db.execute(
                "DELETE FROM aq.IslandDevice WHERE IslandId = ?",
                (island_id,)
            )

            # Delete island
            rows_affected = await self.db.execute(
                "DELETE FROM aq.IslandConfiguration WHERE Id = ?",
                (island_id,)
            )

            return rows_affected > 0
        except Exception as e:
            logger.error(f"Failed to delete island: {e}")
            return False

    async def bulk_delete_island_devices(self, island_id: int, device_ids: list[int] = None, hard_delete: bool = True) -> int:
        """Bulk delete devices from an island

        Args:
            island_id: Island ID
            device_ids: Optional list of device IDs to delete. If None, delete all devices.
            hard_delete: If True, DELETE from table. If False, set IsActive=0.

        Returns:
            Number of rows affected
        """
        try:
            if hard_delete:
                if device_ids:
                    placeholders = ','.join('?' * len(device_ids))
                    sql = f"DELETE FROM aq.IslandDevice WHERE IslandId = ? AND DeviceId IN ({placeholders})"
                    params = (island_id, *device_ids)
                else:
                    sql = "DELETE FROM aq.IslandDevice WHERE IslandId = ?"
                    params = (island_id,)
            else:
                if device_ids:
                    placeholders = ','.join('?' * len(device_ids))
                    sql = f"UPDATE aq.IslandDevice SET IsActive = 0, UpdatedAt = SYSUTCDATETIME() WHERE IslandId = ? AND DeviceId IN ({placeholders})"
                    params = (island_id, *device_ids)
                else:
                    sql = "UPDATE aq.IslandDevice SET IsActive = 0, UpdatedAt = SYSUTCDATETIME() WHERE IslandId = ?"
                    params = (island_id,)

            rows_affected = await self.db.execute(sql, params)
            return rows_affected
        except Exception as e:
            logger.error(f"Failed to bulk delete island devices: {e}")
            return 0

    async def _update_island_devices(self, island_id: int, devices: list[dict]) -> None:
        """Update devices for an island"""
        # Deactivate existing devices
        await self.db.execute(
            "UPDATE aq.IslandDevice SET IsActive = 0 WHERE IslandId = ?",
            (island_id,)
        )

        # Add/update devices
        for device in devices:
            if not device.get("IsActive", True):
                continue

            sql = """
                MERGE aq.IslandDevice AS target
                USING (SELECT ? as IslandId, ? as DeviceId) AS source
                ON target.IslandId = source.IslandId AND target.DeviceId = source.DeviceId
                WHEN MATCHED THEN
                    UPDATE SET SortOrder = ?, IsActive = 1, UpdatedAt = SYSUTCDATETIME()
                WHEN NOT MATCHED THEN
                    INSERT (IslandId, DeviceId, SortOrder, IsActive, CreatedAt, UpdatedAt)
                    VALUES (?, ?, ?, 1, SYSUTCDATETIME(), SYSUTCDATETIME());
            """

            await self.db.execute(sql, (
                island_id, device.get("DeviceId"),
                device.get("SortOrder", 0),
                island_id, device.get("DeviceId"), device.get("SortOrder", 0)
            ))
