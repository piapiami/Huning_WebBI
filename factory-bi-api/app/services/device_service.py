"""Device service for handling device-related business logic"""

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional
import json
from loguru import logger

from app.database import Database
from app.models.device import (
    Device, Parameter, DeviceTimeline, TimelineSegment,
    ParameterTrendData, ParameterDataPoint, ParameterLimits, ParameterStatistics,
    WorkOrderSummary, DateTimeRange, CompletedOrder,
    OverviewStats, KpiData, IslandSummary, TopDevice,
    status_to_text,
)


class DeviceService:
    """Service for device operations"""

    def __init__(self, db: Database):
        self.db = db

    async def _get_work_time_settings(self) -> tuple[str, str]:
        """Get work time settings from database"""
        try:
            result = await self.db.fetch_one(
                "SELECT ConfigValue FROM aq.SystemConfig WHERE ConfigKey = 'WorkTimeSettings'"
            )
            if result and result.get("ConfigValue"):
                config = json.loads(result["ConfigValue"])
                return config.get("StartTime", "08:30"), config.get("EndTime", "18:00")
        except Exception as e:
            logger.warning(f"Failed to load work time settings: {e}")
        return "08:30", "18:00"

    async def get_all_devices(self) -> list[dict]:
        """Get all active devices (for filter dropdown)"""
        sql = """
            SELECT
                ds.ID as DeviceId,
                ds.Name as DeviceName,
                -- Status field returns string value for frontend compatibility
                CASE ds.Status
                    WHEN 0 THEN 'running'
                    WHEN 1 THEN 'waiting'
                    WHEN 2 THEN 'alarm'
                    WHEN 3 THEN 'waiting'
                    ELSE 'waiting'
                END as Status,
                ds.UploadTime as StatusSince,
                DATEDIFF(MINUTE, ds.UploadTime, SYSDATETIME()) as StatusDurationMinutes,
                CASE ds.Status
                    WHEN 0 THEN 'running'
                    WHEN 1 THEN 'waiting'
                    WHEN 2 THEN 'alarm'
                    WHEN 3 THEN 'waiting'
                    ELSE 'waiting'
                END as StatusText,
                ds.IsActive,
                0 as Oee,
                0 as WorkOrderCount
            FROM aq.DeviceStatus ds
            WHERE ds.IsActive = 1
              AND ds.UploadTime <= SYSDATETIME()
              AND ds.Status != 3  -- 完全排除离线状态设备
            ORDER BY ds.Name
        """
        devices = await self.db.fetch_all(sql)
        # Add empty parameters list
        for device in devices:
            device["Parameters"] = []
        return devices

    async def get_devices(
        self,
        from_time: datetime,
        to_time: datetime,
        island_name: Optional[str] = None,
        status: Optional[int] = None,
        query: Optional[str] = None,
        device_ids: Optional[list[int]] = None,
        include_parameters: bool = True,
    ) -> list[dict]:
        """Get devices with filtering"""
        work_start_str, work_end_str = await self._get_work_time_settings()

        # Build device IDs parameter
        device_ids_str = ",".join(str(d) for d in device_ids) if device_ids else None

        # 将字符串时间转换为 time 对象
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        # 计算今天的工作时间范围（只使用今天的数据）
        today = datetime.now().date()
        today_work_start = datetime.combine(today, work_start)
        today_work_end = datetime.combine(today, work_end)
        # 确保不超过当前时间
        current_time = datetime.now()
        if today_work_end > current_time:
            today_work_end = current_time

        # Calculate duration within the specified time range only
        # from_time = work start time, to_time = current time or work end time
        # Duration should be calculated within [from_time, to_time] range only

        sql = """
            WITH island AS (
                SELECT id.DeviceId, ic.Name as IslandName
                FROM aq.IslandDevice id
                INNER JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
                WHERE id.IsActive = 1
            ),
            -- Check which devices have data in the current time range
            -- Note: DeviceStatus.ID is auto-increment, we need to join through MachineCatalog to get logical DeviceID
            DevicesWithDataInRange AS (
                SELECT DISTINCT DeviceID
                FROM aq.DeviceStatusHistory
                WHERE UploadTime BETWEEN ? AND ?  -- from_time, to_time
                  AND Status IN (0, 1, 2)
                UNION
                SELECT DISTINCT mc.DeviceID
                FROM aq.DeviceStatus ds
                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                WHERE ds.UploadTime BETWEEN ? AND ?  -- from_time, to_time
                  AND ds.Status IN (0, 1, 2)
            ),
            -- Get the latest status change within the time range for each device (only for devices with data)
            LatestStatusInRange AS (
                SELECT
                    s.DeviceID,
                    s.Status,
                    s.UploadTime,
                    ROW_NUMBER() OVER (PARTITION BY s.DeviceID ORDER BY s.UploadTime DESC) as rn
                FROM (
                    SELECT h.DeviceID, h.Status, h.UploadTime
                    FROM aq.DeviceStatusHistory h
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = h.DeviceID
                    WHERE h.UploadTime <= ?  -- to_time
                      AND h.Status IN (0, 1, 2)
                    UNION ALL
                    SELECT mc.DeviceID, ds.Status, ds.UploadTime
                    FROM aq.DeviceStatus ds
                    INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = mc.DeviceID
                    WHERE ds.UploadTime <= ?  -- to_time
                      AND ds.Status IN (0, 1, 2)
                ) s
            )
            SELECT
                i.DeviceId as DeviceId,
                COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) as DeviceName,
                i.IslandName as IslandName,
                -- Status field: only use lsr/ds if device has data in range, otherwise no_data
                CASE
                    WHEN dwr.DeviceID IS NULL THEN 'no_data'  -- No valid data in range
                    ELSE CASE COALESCE(lsr.Status, ds.Status, -1)
                        WHEN 0 THEN 'running'
                        WHEN 1 THEN 'waiting'
                        WHEN 2 THEN 'alarm'
                        ELSE 'no_data'
                    END
                END as Status,
                CASE
                    WHEN dwr.DeviceID IS NULL THEN DATEFROMPARTS(1900,1,1)
                    ELSE COALESCE(lsr.UploadTime, ds.UploadTime, DATEFROMPARTS(1900,1,1))
                END as StatusSince,
                -- Duration calculation: only for devices with data in range
                CASE
                    WHEN dwr.DeviceID IS NULL THEN 0  -- No data in range = 0 duration
                    WHEN COALESCE(lsr.UploadTime, ds.UploadTime) IS NULL THEN 0
                    WHEN COALESCE(lsr.UploadTime, ds.UploadTime) > ? THEN 0  -- Status started after to_time
                    ELSE DATEDIFF(MINUTE,
                        -- Start: MAX(status_start, from_time)
                        CASE WHEN COALESCE(lsr.UploadTime, ds.UploadTime) < ? THEN ?
                             ELSE COALESCE(lsr.UploadTime, ds.UploadTime) END,
                        -- End: clamp to today's query upper bound
                        ?
                    )
                END as StatusDurationMinutes,
                CASE
                    WHEN dwr.DeviceID IS NULL THEN 'no_data'
                    ELSE CASE COALESCE(lsr.Status, ds.Status, -1)
                        WHEN 0 THEN 'running'
                        WHEN 1 THEN 'waiting'
                        WHEN 2 THEN 'alarm'
                        ELSE 'no_data'
                    END
                END as StatusText,
                CAST(1 as bit) as IsActive,
                ISNULL(oe.OEE, 0) as Oee,
                ISNULL(wo.WorkOrderCount, 0) as WorkOrderCount
            FROM island i
            LEFT JOIN aq.MachineCatalog mc ON (mc.DeviceID = i.DeviceId OR mc.Id = i.DeviceId)
            LEFT JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = i.DeviceId
            LEFT JOIN LatestStatusInRange lsr ON lsr.DeviceID = i.DeviceId AND lsr.rn = 1
            OUTER APPLY (
                SELECT TOP 1 s.*
                FROM aq.DeviceStatus s
                WHERE s.Name = mc.Name
                  AND s.UploadTime <= ?
                  AND s.Status IN (0, 1, 2)
                ORDER BY s.UploadTime DESC
            ) ds
            LEFT JOIN (
                SELECT DeviceID,
                       CAST(
                         CASE WHEN SUM(OverlapSec) = 0 THEN 0
                              ELSE 1.0 * SUM(CASE WHEN Status = 0 THEN OverlapSec ELSE 0 END) / SUM(OverlapSec)
                         END AS DECIMAL(18,4)
                       ) as OEE
                FROM (
                    SELECT DeviceID, Status,
                           DATEDIFF(SECOND,
                             CASE WHEN StartTime < ? THEN ? ELSE StartTime END,
                             CASE WHEN (EndTime IS NULL OR EndTime > SYSDATETIME()) THEN
                                  CASE WHEN SYSDATETIME() < ? THEN SYSDATETIME() ELSE ? END
                                  ELSE EndTime END
                           ) as OverlapSec
                    FROM (
                        -- Merge DeviceStatusHistory and DeviceStatus tables (排除status=3离线)
                        SELECT DeviceID, Status, UploadTime as StartTime,
                               LEAD(UploadTime) OVER (PARTITION BY DeviceID ORDER BY UploadTime) as EndTime
                        FROM (
                            SELECT DeviceID, Status, UploadTime FROM aq.DeviceStatusHistory WHERE Status IN (0, 1, 2)
                            UNION ALL
                            SELECT mc.DeviceID, ds.Status, ds.UploadTime
                            FROM aq.DeviceStatus ds
                            INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                            WHERE ds.Status IN (0, 1, 2)
                        ) combined
                    ) s
                    WHERE s.StartTime >= ? AND s.StartTime < ?
                ) w
                GROUP BY DeviceID
            ) oe ON oe.DeviceID = i.DeviceId
            LEFT JOIN (
                SELECT DeviceID, COUNT(*) as WorkOrderCount
                FROM (
                    SELECT DISTINCT DeviceID, OrderNumber
                    FROM aq.WorkOrderRecords
                    WHERE OrderTime BETWEEN ? AND ?
                      AND CONVERT(time, OrderTime) BETWEEN ? AND ?
                ) w
                GROUP BY DeviceID
            ) wo ON wo.DeviceID = i.DeviceId
            WHERE (? IS NULL OR i.IslandName = ?)
                AND (? IS NULL OR
                    CASE
                        WHEN dwr.DeviceID IS NULL THEN NULL
                        ELSE COALESCE(lsr.Status, ds.Status, -1)
                    END = ?)
                AND (? IS NULL OR COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) LIKE '%' + ? + '%')
                AND (? IS NULL OR i.DeviceId IN (SELECT value FROM STRING_SPLIT(?, ',')))
            ORDER BY COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50)))
        """

        params = (
            today_work_start, today_work_end,  # DevicesWithDataInRange CTE - DeviceStatusHistory - 只使用今天的数据
            today_work_start, today_work_end,  # DevicesWithDataInRange CTE - DeviceStatus - 只使用今天的数据
            today_work_end, today_work_end,  # LatestStatusInRange CTE - to_time (history + current)
            today_work_end, today_work_start, today_work_start, today_work_end,  # Duration calculation
            today_work_end,  # ds OUTER APPLY upper bound
            today_work_start, today_work_start, today_work_end, today_work_end, today_work_start, today_work_end,  # OEE calculation - 使用今天的工作时间范围
            from_time, to_time, work_start, work_end,  # Work order count - 使用请求时间范围
            island_name, island_name,  # Island filter
            status, status,  # Status filter
            query, query,  # Query filter
            device_ids_str, device_ids_str,  # Device IDs filter
        )

        devices = await self.db.fetch_all(sql, params)

        # Get parameters for each device
        for device in devices:
            if include_parameters:
                device["Parameters"] = await self._get_device_parameters(
                    device["DeviceId"], from_time, to_time
                )
            else:
                device["Parameters"] = []

        return devices

    async def _get_device_parameters(
        self, device_id: int, from_time: datetime, to_time: datetime
    ) -> list[dict]:
        """Get parameters for a device"""
        sql = """
            SELECT
                f.K2002 as Name,
                AVG(CASE WHEN m.Alarm = 0 THEN 100.0 ELSE 0.0 END) as PassRate,
                CASE
                    WHEN f.K2002 LIKE '%功率%' THEN 'W'
                    WHEN f.K2002 LIKE '%效率%' OR f.K2002 LIKE '%质量%' OR f.K2002 LIKE '%合格%' THEN '%'
                    WHEN f.K2002 LIKE '%温度%' THEN '℃'
                    WHEN f.K2002 LIKE '%压力%' THEN 'bar'
                    WHEN f.K2002 LIKE '%直径%' OR f.K2002 LIKE '%宽度%' OR f.K2002 LIKE '%精度%' THEN 'mm'
                    WHEN f.K2002 LIKE '%电流%' THEN 'kA'
                    WHEN f.K2002 LIKE '%时间%' THEN 's'
                    WHEN f.K2002 LIKE '%速度%' THEN 'mm/s'
                    WHEN f.K2002 LIKE '%量%' THEN 'ml'
                    ELSE ''
                END as Unit,
                f.K2101 as NominalValue,
                f.K2112 as LowerLimit,
                f.K2113 as UpperLimit
            FROM aq.Measurements m
            INNER JOIN aq.Features f ON f.FeatureId = m.FeatureId
            WHERE m.K0010 = ?
                AND m.K0004 BETWEEN ? AND ?
            GROUP BY f.K2002, f.K2101, f.K2112, f.K2113
            ORDER BY f.K2002
        """
        return await self.db.fetch_all(sql, (device_id, from_time, to_time))

    async def get_device(
        self, device_id: int, from_time: datetime, to_time: datetime
    ) -> Optional[dict]:
        """Get a single device by ID"""
        work_start_str, work_end_str = await self._get_work_time_settings()

        # 将字符串时间转换为 time 对象
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        # 计算今天的工作时间范围（用于OEE计算）
        today = datetime.now().date()
        today_work_start = datetime.combine(today, work_start)
        today_work_end = datetime.combine(today, work_end)
        current_time = datetime.now()
        if today_work_end > current_time:
            today_work_end = current_time

        sql = """
            SELECT
                ? as DeviceId,
                COALESCE(mc.Name, ds.Name) as DeviceName,
                -- Status field returns string value for frontend compatibility
                CASE
                    WHEN ds.Status = 0 THEN 'running'
                    WHEN ds.Status = 1 THEN 'waiting'
                    WHEN ds.Status = 2 THEN 'alarm'
                    ELSE 'no_data'
                END as Status,
                COALESCE(ds.UploadTime, DATEFROMPARTS(1900,1,1)) as StatusSince,
                CASE
                    WHEN ds.UploadTime IS NULL THEN 0
                    WHEN ds.UploadTime < ? THEN DATEDIFF(MINUTE, ?, ?)
                    ELSE DATEDIFF(MINUTE, ds.UploadTime, ?)
                END as StatusDurationMinutes,
                CASE
                    WHEN ds.Status = 0 THEN 'running'
                    WHEN ds.Status = 1 THEN 'waiting'
                    WHEN ds.Status = 2 THEN 'alarm'
                    ELSE 'no_data'
                END as StatusText,
                CAST(1 as bit) as IsActive,
                ISNULL(oe.OEE, 0) as Oee,
                ISNULL(wo.WorkOrderCount, 0) as WorkOrderCount
            FROM (SELECT ? AS DeviceId) d
            LEFT JOIN aq.MachineCatalog mc ON mc.DeviceID = d.DeviceId
            OUTER APPLY (
                SELECT TOP 1 s.*
                FROM aq.DeviceStatus s
                WHERE s.DeviceID = d.DeviceId
                  AND s.UploadTime BETWEEN ? AND ?
                  AND s.Status IN (0, 1, 2)
                ORDER BY s.UploadTime DESC
            ) ds
            LEFT JOIN (
                SELECT DeviceID,
                       CAST(
                         CASE WHEN SUM(OverlapSec) = 0 THEN 0
                              ELSE 1.0 * SUM(CASE WHEN Status = 0 THEN OverlapSec ELSE 0 END) / SUM(OverlapSec)
                         END AS DECIMAL(18,4)
                       ) as OEE
                FROM (
                    SELECT DeviceID, Status,
                           DATEDIFF(SECOND,
                             CASE WHEN StartTime < ? THEN ? ELSE StartTime END,
                             CASE WHEN (EndTime IS NULL OR EndTime > SYSDATETIME()) THEN
                                  CASE WHEN SYSDATETIME() < ? THEN SYSDATETIME() ELSE ? END
                                  ELSE EndTime END
                           ) as OverlapSec
                    FROM (
                        -- Merge DeviceStatusHistory and DeviceStatus tables (排除status=3)
                        SELECT DeviceID, Status, UploadTime as StartTime,
                               LEAD(UploadTime) OVER (PARTITION BY DeviceID ORDER BY UploadTime) as EndTime
                        FROM (
                            SELECT DeviceID, Status, UploadTime FROM aq.DeviceStatusHistory WHERE Status IN (0, 1, 2)
                            UNION ALL
                            SELECT mc.DeviceID, ds.Status, ds.UploadTime
                            FROM aq.DeviceStatus ds
                            INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                            WHERE ds.Status IN (0, 1, 2)
                        ) combined
                    ) s
                    WHERE s.StartTime >= ? AND s.StartTime < ?
                ) w
                GROUP BY DeviceID
            ) oe ON oe.DeviceID = d.DeviceId
            OUTER APPLY (
                SELECT COUNT(*) as WorkOrderCount
                FROM (
                    SELECT DISTINCT DeviceID, OrderNumber
                    FROM aq.WorkOrderRecords
                    WHERE DeviceID = d.DeviceId
                      AND OrderTime BETWEEN ? AND ?
                      AND CONVERT(time, OrderTime) BETWEEN ? AND ?
                ) w
            ) wo
        """

        params = (
            device_id, today_work_start, today_work_start, today_work_end, today_work_end, device_id,  # DeviceId + duration range
            today_work_start, today_work_end,  # DeviceStatus filter - 使用今天的工作时间范围
            today_work_start, today_work_start, today_work_end, today_work_end, today_work_start, today_work_end,  # OEE - 使用今天的工作时间范围
            from_time, to_time, work_start, work_end,  # Work orders - 使用请求时间范围
        )

        device = await self.db.fetch_one(sql, params)
        if device:
            device["Parameters"] = await self._get_device_parameters(
                device_id, from_time, to_time
            )
        return device


    async def get_device_timeline(
        self, device_id: int, from_time: datetime, to_time: datetime, granularity: str = "hour"
    ) -> dict:
        """Get device timeline with status history

        支持任意时间范围查询，并按每日工作时间窗口裁剪状态段。
        离线状态(Status=3)完全隔离，不参与时间线与汇总统计。
        """
        work_start_str, work_end_str = await self._get_work_time_settings()
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        now_local = datetime.now()
        range_start = from_time or (now_local - timedelta(hours=24))
        range_end = to_time or now_local
        if range_end > now_local:
            range_end = now_local
        if range_end <= range_start:
            return {
                "DeviceId": device_id,
                "Timeline": [],
                "Summary": {},
            }

        # 先检查在查询范围内是否有真实的状态事件
        # 如果没有真实事件（只有seed_event从历史携入），则返回空时间线
        check_sql = """
            SELECT COUNT(*) as cnt FROM (
                SELECT 1 as x FROM aq.DeviceStatusHistory
                WHERE DeviceID = ? AND UploadTime BETWEEN ? AND ? AND Status IN (0, 1, 2)
                UNION ALL
                SELECT 1 FROM aq.DeviceStatus
                WHERE DeviceID = ? AND UploadTime BETWEEN ? AND ? AND Status IN (0, 1, 2)
            ) t
        """
        check_result = await self.db.fetch_one(check_sql, (
            device_id, range_start, range_end,
            device_id, range_start, range_end,
        ))
        has_real_events = (check_result and check_result.get("cnt", 0) > 0)

        if not has_real_events:
            # 范围内无真实事件，返回空时间线（不使用seed_event产生幻影数据）
            return {
                "DeviceId": device_id,
                "Timeline": [],
                "Summary": {},
            }

        # 1) 合并状态事件（历史 + 当前表），只保留非离线状态
        # 2) 去重同时间戳事件
        # 3) 注入区间起点前最后一条事件作为 carry-in，保证历史查询可连续
        # 4) 注入区间终点虚拟标记，生成完整分段
        sql = """
            WITH all_events AS (
                SELECT h.UploadTime, h.Status, 1 AS src
                FROM aq.DeviceStatusHistory h
                WHERE h.DeviceID = ? AND h.UploadTime <= ? AND h.Status IN (0, 1, 2)
                UNION ALL
                SELECT c.UploadTime, c.Status, 2 AS src
                FROM aq.DeviceStatus c
                WHERE c.DeviceID = ? AND c.UploadTime <= ? AND c.Status IN (0, 1, 2)
            ),
            dedup_events AS (
                SELECT UploadTime, Status
                FROM (
                    SELECT UploadTime, Status,
                           ROW_NUMBER() OVER (PARTITION BY UploadTime ORDER BY src) AS rn
                    FROM all_events
                ) x
                WHERE rn = 1
            ),
            seed_event AS (
                SELECT TOP 1 UploadTime, Status
                FROM dedup_events
                WHERE UploadTime < ?
                ORDER BY UploadTime DESC
            ),
            window_events AS (
                SELECT UploadTime, Status
                FROM dedup_events
                WHERE UploadTime BETWEEN ? AND ?
                UNION ALL
                SELECT UploadTime, Status
                FROM seed_event
                UNION ALL
                -- Virtual end marker (Status=-1 as marker, filtered later)
                SELECT ?, -1
            ),
            segments AS (
                SELECT
                    Status,
                    UploadTime AS StartTime,
                    LEAD(UploadTime) OVER (ORDER BY UploadTime) AS EndTime
                FROM window_events
            )
            SELECT Status, StartTime, EndTime
            FROM segments
            WHERE EndTime IS NOT NULL AND Status != -1
            ORDER BY StartTime
        """

        params = (
            device_id, range_end,   # DeviceStatusHistory
            device_id, range_end,   # DeviceStatus
            range_start,            # seed_event
            range_start, range_end, # window_events filter
            range_end,              # Virtual end marker
        )
        status_history = await self.db.fetch_all(sql, params)

        split_segments: list[dict] = []
        for record in status_history:
            seg_start = record["StartTime"]
            seg_end = record["EndTime"] if record["EndTime"] else range_end
            seg_status = record["Status"]

            if seg_end <= range_start or seg_start >= range_end:
                continue

            clipped_start = max(seg_start, range_start)
            clipped_end = min(seg_end, range_end)
            if clipped_end <= clipped_start:
                continue

            day = clipped_start.date()
            last_day = clipped_end.date()
            while day <= last_day:
                day_work_start = datetime.combine(day, work_start)
                day_work_end = datetime.combine(day, work_end)
                part_start = max(clipped_start, day_work_start)
                part_end = min(clipped_end, day_work_end)

                if part_end > part_start:
                    split_segments.append({
                        "status": status_to_text(seg_status),
                        "StartTime": part_start,
                        "EndTime": part_end,
                        "DurationMinutes": int((part_end - part_start).total_seconds() / 60),
                    })
                day += timedelta(days=1)

        # 合并相邻同状态段，避免碎片化
        merged: list[dict] = []
        for seg in split_segments:
            if merged and merged[-1]["status"] == seg["status"] and merged[-1]["EndTime"] == seg["StartTime"]:
                merged[-1]["EndTime"] = seg["EndTime"]
                merged[-1]["DurationMinutes"] += seg["DurationMinutes"]
            else:
                merged.append(seg)

        summary = {}
        for seg in merged:
            summary[seg["status"]] = summary.get(seg["status"], 0) + seg["DurationMinutes"]

        return {
            "DeviceId": device_id,
            "Timeline": merged,
            "Summary": summary
        }

    def _parse_time(self, time_str: str):
        """Parse HH:MM time string to time object"""
        from datetime import time
        parts = time_str.split(":")
        return time(int(parts[0]), int(parts[1]), 0)


    async def get_parameter_trend(
        self, device_id: int, param_name: str, from_time: datetime, to_time: datetime, interval: str = "30min"
    ) -> dict:
        """Get parameter trend data for a device"""
        sql = """
            SELECT
                m.K0004 as Timestamp,
                CAST(ROUND(m.K0001, 3) AS DECIMAL(18,3)) as Value,
                CASE WHEN m.Alarm = 0 THEN 1 ELSE 0 END as IsPass,
                ISNULL(m.K0014, '') as OrderNumber,
                '' as Operator,
                f.K2101 as Nominal,
                f.K2112 as LowerLimit,
                f.K2113 as UpperLimit
            FROM aq.Measurements m
            INNER JOIN aq.Features f ON f.FeatureId = m.FeatureId
            WHERE m.K0010 = ?
                AND f.K2002 = ?
                AND m.K0004 BETWEEN ? AND ?
            ORDER BY m.K0004
        """

        data_points = await self.db.fetch_all(sql, (device_id, param_name, from_time, to_time))

        # Get limits from first data point
        limits = data_points[0] if data_points else None

        # Calculate statistics
        statistics = self._calculate_statistics(data_points)

        return {
            "DeviceId": device_id,
            "ParamName": param_name,
            "Unit": self._get_parameter_unit(param_name),
            "Limits": {
                "UpperLimit": limits.get("UpperLimit") if limits else None,
                "LowerLimit": limits.get("LowerLimit") if limits else None,
                "Nominal": limits.get("Nominal") if limits else None,
            },
            "DataPoints": data_points,
            "Statistics": statistics
        }

    def _calculate_statistics(self, data_points: list[dict]) -> dict:
        """Calculate statistics for parameter data points"""
        if not data_points:
            return {
                "TotalPoints": 0,
                "PassPoints": 0,
                "FailPoints": 0,
                "PassRate": Decimal("0"),
                "Average": Decimal("0"),
                "Maximum": Decimal("0"),
                "Minimum": Decimal("0"),
            }

        values = [Decimal(str(p.get("Value", 0))) for p in data_points]
        pass_points = sum(1 for p in data_points if p.get("IsPass"))
        fail_points = len(data_points) - pass_points

        return {
            "TotalPoints": len(data_points),
            "PassPoints": pass_points,
            "FailPoints": fail_points,
            "PassRate": round(Decimal(pass_points) / Decimal(len(data_points)) * 100, 2) if data_points else Decimal("0"),
            "Average": round(sum(values) / len(values), 2) if values else Decimal("0"),
            "Maximum": max(values) if values else Decimal("0"),
            "Minimum": min(values) if values else Decimal("0"),
        }

    def _get_parameter_unit(self, param_name: str) -> str:
        """Get unit for a parameter based on its name"""
        if "功率" in param_name:
            return "W"
        if "效率" in param_name or "质量" in param_name or "合格" in param_name:
            return "%"
        if "温度" in param_name:
            return "℃"
        if "压力" in param_name:
            return "bar"
        if "直径" in param_name or "宽度" in param_name or "精度" in param_name:
            return "mm"
        if "电流" in param_name:
            return "kA"
        if "时间" in param_name:
            return "s"
        if "速度" in param_name:
            return "mm/s"
        if "量" in param_name:
            return "ml"
        return ""

    async def get_device_work_order_summary(
        self, device_id: int, from_time: datetime, to_time: datetime
    ) -> dict:
        """Get work order summary for a device"""
        work_start_str, work_end_str = await self._get_work_time_settings()

        # 将字符串时间转换为 time 对象
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        # Count distinct work orders
        count_sql = """
            SELECT COUNT(DISTINCT OrderNumber) as WorkOrderCount
            FROM aq.WorkOrderRecords
            WHERE DeviceID = ?
              AND OrderTime BETWEEN ? AND ?
              AND CONVERT(time, OrderTime) BETWEEN ? AND ?
        """
        count_result = await self.db.fetch_one(count_sql, (device_id, from_time, to_time, work_start, work_end))
        work_order_count = count_result.get("WorkOrderCount", 0) if count_result else 0

        # Get completed orders
        orders_sql = """
            SELECT OrderNumber, MAX(OrderTime) as CompletedAt, 0 as PartCount
            FROM aq.WorkOrderRecords
            WHERE DeviceID = ?
              AND OrderTime BETWEEN ? AND ?
              AND CONVERT(time, OrderTime) BETWEEN ? AND ?
            GROUP BY OrderNumber
            ORDER BY MAX(OrderTime) DESC
        """
        orders = await self.db.fetch_all(orders_sql, (device_id, from_time, to_time, work_start, work_end))

        return {
            "DeviceId": device_id,
            "Period": {
                "From": from_time,
                "To": to_time
            },
            "WorkOrderCount": work_order_count,
            "CompletedOrders": orders
        }

    async def get_overview_stats(
        self,
        from_time: datetime,
        to_time: datetime,
        island_name: Optional[str] = None,
        status: Optional[int] = None,
        query: Optional[str] = None,
        device_ids: Optional[list[int]] = None,
    ) -> dict:
        """Get overview statistics including KPI, islands, and top devices"""
        work_start_str, work_end_str = await self._get_work_time_settings()
        device_ids_str = ",".join(str(d) for d in device_ids) if device_ids else None

        # 将字符串时间转换为 time 对象
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        # 计算今天的工作时间范围（除OEE趋势外，所有查询都只使用今天的数据）
        today = datetime.now().date()
        today_work_start = datetime.combine(today, work_start)
        today_work_end = datetime.combine(today, work_end)
        # 确保不超过当前时间
        current_time = datetime.now()
        if today_work_end > current_time:
            today_work_end = current_time

        # Query 1: KPI Stats
        # NOTE: 只获取今天工作时间范围内的设备状态
        # 如果今天工作时间内没有数据，设备标记为 -1 (无数据)，不计入运行/待机/报警统计
        kpi_sql = """
            WITH IslandMapping AS (
                SELECT id.DeviceId, ic.Name as IslandName
                FROM aq.IslandDevice id
                INNER JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
                WHERE id.IsActive = 1
            ),
            DevicesWithDataInRange AS (
                SELECT DISTINCT DeviceID
                FROM aq.DeviceStatusHistory
                WHERE UploadTime BETWEEN ? AND ?
                  AND Status IN (0, 1, 2)
                UNION
                SELECT DISTINCT mc.DeviceID
                FROM aq.DeviceStatus ds
                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                WHERE ds.UploadTime BETWEEN ? AND ?
                  AND ds.Status IN (0, 1, 2)
            ),
            LatestStatusInRange AS (
                SELECT
                    s.DeviceID,
                    s.Status,
                    s.UploadTime,
                    ROW_NUMBER() OVER (PARTITION BY s.DeviceID ORDER BY s.UploadTime DESC) as rn
                FROM (
                    SELECT h.DeviceID, h.Status, h.UploadTime
                    FROM aq.DeviceStatusHistory h
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = h.DeviceID
                    WHERE h.UploadTime <= ?
                      AND h.Status IN (0, 1, 2)
                    UNION ALL
                    SELECT mc.DeviceID, ds.Status, ds.UploadTime
                    FROM aq.DeviceStatus ds
                    INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = mc.DeviceID
                    WHERE ds.UploadTime <= ?
                      AND ds.Status IN (0, 1, 2)
                ) s
            ),
            DeviceStats AS (
                SELECT
                    i.DeviceId as DeviceId,
                    COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) as DeviceName,
                    CASE
                        WHEN dwr.DeviceID IS NULL THEN -1  -- 无数据，不计入任何状态
                        ELSE COALESCE(lsr.Status, ds.Status, -1)
                    END as CurrentStatus,
                    COALESCE(lsr.UploadTime, ds.UploadTime) as UploadTime,
                    i.IslandName,
                    oe.OEE,
                    ISNULL(wo.WorkOrderCount, 0) as WorkOrderCount
                FROM IslandMapping i
                LEFT JOIN aq.MachineCatalog mc ON (mc.DeviceID = i.DeviceId OR mc.Id = i.DeviceId)
                LEFT JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = i.DeviceId
                LEFT JOIN LatestStatusInRange lsr ON lsr.DeviceID = i.DeviceId AND lsr.rn = 1
                OUTER APPLY (
                    SELECT TOP 1 s.*
                    FROM aq.DeviceStatus s
                    WHERE s.Name = mc.Name
                      AND s.UploadTime BETWEEN ? AND ?
                      AND s.Status IN (0, 1, 2)
                    ORDER BY s.UploadTime DESC
                ) ds
                LEFT JOIN (
                    SELECT DeviceID,
                           CAST(
                             CASE WHEN SUM(OverlapSec) = 0 THEN 0
                                  ELSE 1.0 * SUM(CASE WHEN Status = 0 THEN OverlapSec ELSE 0 END) / SUM(OverlapSec)
                             END AS DECIMAL(18,4)
                           ) as OEE
                    FROM (
                        SELECT DeviceID, Status,
                               DATEDIFF(SECOND,
                                 CASE WHEN StartTime < ? THEN ? ELSE StartTime END,
                                 CASE WHEN (EndTime IS NULL OR EndTime > SYSDATETIME()) THEN
                                      CASE WHEN SYSDATETIME() < ? THEN SYSDATETIME() ELSE ? END
                                      ELSE EndTime END
                               ) as OverlapSec
                        FROM (
                            -- Merge DeviceStatusHistory and DeviceStatus tables (排除status=3)
                            SELECT DeviceID, Status, UploadTime as StartTime,
                                   LEAD(UploadTime) OVER (PARTITION BY DeviceID ORDER BY UploadTime) as EndTime
                            FROM (
                                SELECT DeviceID, Status, UploadTime FROM aq.DeviceStatusHistory WHERE Status IN (0, 1, 2)
                                UNION ALL
                                SELECT mc.DeviceID, ds.Status, ds.UploadTime
                                FROM aq.DeviceStatus ds
                                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                                WHERE ds.Status IN (0, 1, 2)
                            ) combined
                        ) s
                        WHERE s.StartTime >= ? AND s.StartTime < ?
                    ) w
                    GROUP BY DeviceID
                ) oe ON oe.DeviceID = i.DeviceId
                LEFT JOIN (
                    SELECT DeviceID, COUNT(*) as WorkOrderCount
                    FROM (
                        SELECT DISTINCT DeviceID, OrderNumber
                        FROM aq.WorkOrderRecords
                        WHERE OrderTime BETWEEN ? AND ?
                          AND CONVERT(time, OrderTime) BETWEEN ? AND ?
                    ) w
                    GROUP BY DeviceID
                ) wo ON wo.DeviceID = i.DeviceId
                WHERE (? IS NULL OR i.IslandName = ?)
                    AND (? IS NULL OR
                        CASE
                            WHEN dwr.DeviceID IS NULL THEN -1
                            ELSE COALESCE(lsr.Status, ds.Status, -1)
                        END = ?)
                    AND (? IS NULL OR COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) LIKE '%' + ? + '%')
                    AND (? IS NULL OR i.DeviceId IN (SELECT value FROM STRING_SPLIT(?, ',')))
                    AND CASE
                        WHEN dwr.DeviceID IS NULL THEN -1
                        ELSE COALESCE(lsr.Status, ds.Status, -1)
                    END != 3  -- 完全排除离线状态设备
            )
            SELECT
                COUNT(*) as Total,
                SUM(CASE WHEN CurrentStatus = 0 THEN 1 ELSE 0 END) as Running,
                SUM(CASE WHEN CurrentStatus = 1 THEN 1 ELSE 0 END) as Waiting,
                SUM(CASE WHEN CurrentStatus = 2 THEN 1 ELSE 0 END) as Alarm,
                AVG(ISNULL(OEE, 0)) as OeeAvg,
                SUM(WorkOrderCount) as WorkOrderTotal
            FROM DeviceStats
        """

        kpi_params = (
            today_work_start, today_work_end,  # DevicesWithDataInRange - DeviceStatusHistory
            today_work_start, today_work_end,  # DevicesWithDataInRange - DeviceStatus
            today_work_end, today_work_end,  # LatestStatusInRange - to_time (history + current)
            today_work_start, today_work_end,  # OUTER APPLY DeviceStatus time range filter
            today_work_start, today_work_start, today_work_end, today_work_end, today_work_start, today_work_end,  # OEE - 使用当天工作时间范围
            from_time, to_time, work_start, work_end,  # Work orders - 使用请求时间范围
            island_name, island_name, status, status, query, query, device_ids_str, device_ids_str
        )

        kpi_result = await self.db.fetch_one(kpi_sql, kpi_params)

        kpi = {
            "Total": int(kpi_result.get("Total") or 0) if kpi_result else 0,
            "Running": int(kpi_result.get("Running") or 0) if kpi_result else 0,
            "Waiting": int(kpi_result.get("Waiting") or 0) if kpi_result else 0,
            "Alarm": int(kpi_result.get("Alarm") or 0) if kpi_result else 0,
            "OeeAvg": float(kpi_result.get("OeeAvg") or 0) if kpi_result else 0,
            "WorkOrderTotal": int(kpi_result.get("WorkOrderTotal") or 0) if kpi_result else 0,
        }

        # Query 2: Island Summaries
        # NOTE: 添加时间范围过滤，确保只获取指定时间范围内的设备状态
        island_sql = """
            WITH IslandMapping AS (
                SELECT id.DeviceId, ic.Name as IslandName, ic.SortOrder as SortOrder
                FROM aq.IslandDevice id
                INNER JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
                WHERE id.IsActive = 1
            ),
            DevicesWithDataInRange AS (
                SELECT DISTINCT DeviceID
                FROM aq.DeviceStatusHistory
                WHERE UploadTime BETWEEN ? AND ?
                  AND Status IN (0, 1, 2)
                UNION
                SELECT DISTINCT mc.DeviceID
                FROM aq.DeviceStatus ds
                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                WHERE ds.UploadTime BETWEEN ? AND ?
                  AND ds.Status IN (0, 1, 2)
            ),
            LatestStatusInRange AS (
                SELECT
                    s.DeviceID,
                    s.Status,
                    s.UploadTime,
                    ROW_NUMBER() OVER (PARTITION BY s.DeviceID ORDER BY s.UploadTime DESC) as rn
                FROM (
                    SELECT h.DeviceID, h.Status, h.UploadTime
                    FROM aq.DeviceStatusHistory h
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = h.DeviceID
                    WHERE h.UploadTime <= ?
                      AND h.Status IN (0, 1, 2)
                    UNION ALL
                    SELECT mc.DeviceID, ds.Status, ds.UploadTime
                    FROM aq.DeviceStatus ds
                    INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                    INNER JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = mc.DeviceID
                    WHERE ds.UploadTime <= ?
                      AND ds.Status IN (0, 1, 2)
                ) s
            ),
            DeviceStats AS (
                SELECT
                    i.DeviceId as DeviceId,
                    COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) as DeviceName,
                    CASE
                        WHEN dwr.DeviceID IS NULL THEN -1  -- 无数据，不计入运行/待机/报警
                        ELSE COALESCE(lsr.Status, ds.Status, -1)
                    END as CurrentStatus,
                    i.IslandName,
                    i.SortOrder as SortOrder,
                    oe.OEE
                FROM IslandMapping i
                LEFT JOIN aq.MachineCatalog mc ON (mc.DeviceID = i.DeviceId OR mc.Id = i.DeviceId)
                LEFT JOIN DevicesWithDataInRange dwr ON dwr.DeviceID = i.DeviceId
                LEFT JOIN LatestStatusInRange lsr ON lsr.DeviceID = i.DeviceId AND lsr.rn = 1
                OUTER APPLY (
                    SELECT TOP 1 s.*
                    FROM aq.DeviceStatus s
                    WHERE s.Name = mc.Name
                      AND s.UploadTime BETWEEN ? AND ?
                      AND s.Status IN (0, 1, 2)
                    ORDER BY s.UploadTime DESC
                ) ds
                LEFT JOIN (
                    SELECT DeviceID,
                           CAST(
                             CASE WHEN SUM(OverlapSec) = 0 THEN 0
                                  ELSE 1.0 * SUM(CASE WHEN Status = 0 THEN OverlapSec ELSE 0 END) / SUM(OverlapSec)
                             END AS DECIMAL(18,4)
                           ) as OEE
                    FROM (
                        SELECT DeviceID, Status,
                               DATEDIFF(SECOND,
                                 CASE WHEN StartTime < ? THEN ? ELSE StartTime END,
                                 CASE WHEN (EndTime IS NULL OR EndTime > SYSDATETIME()) THEN
                                      CASE WHEN SYSDATETIME() < ? THEN SYSDATETIME() ELSE ? END
                                      ELSE EndTime END
                               ) as OverlapSec
                        FROM (
                            -- Merge DeviceStatusHistory and DeviceStatus tables (排除status=3)
                            SELECT DeviceID, Status, UploadTime as StartTime,
                                   LEAD(UploadTime) OVER (PARTITION BY DeviceID ORDER BY UploadTime) as EndTime
                            FROM (
                                SELECT DeviceID, Status, UploadTime FROM aq.DeviceStatusHistory WHERE Status IN (0, 1, 2)
                                UNION ALL
                                SELECT mc.DeviceID, ds.Status, ds.UploadTime
                                FROM aq.DeviceStatus ds
                                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                                WHERE ds.Status IN (0, 1, 2)
                            ) combined
                        ) s
                        WHERE s.StartTime >= ? AND s.StartTime < ?
                    ) w
                    GROUP BY DeviceID
                ) oe ON oe.DeviceID = i.DeviceId
                WHERE (? IS NULL OR i.IslandName = ?)
                    AND (? IS NULL OR
                        CASE
                            WHEN dwr.DeviceID IS NULL THEN -1
                            ELSE COALESCE(lsr.Status, ds.Status, -1)
                        END = ?)
                    AND (? IS NULL OR COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) LIKE '%' + ? + '%')
                    AND (? IS NULL OR i.DeviceId IN (SELECT value FROM STRING_SPLIT(?, ',')))
                    AND CASE
                        WHEN dwr.DeviceID IS NULL THEN -1
                        ELSE COALESCE(lsr.Status, ds.Status, -1)
                    END != 3  -- 完全排除离线状态设备
            )
            SELECT
                IslandName,
                SortOrder,
                COUNT(*) as Devices,
                SUM(CASE WHEN CurrentStatus = 0 THEN 1 ELSE 0 END) as Running,
                SUM(CASE WHEN CurrentStatus = 1 THEN 1 ELSE 0 END) as Waiting,
                SUM(CASE WHEN CurrentStatus = 2 THEN 1 ELSE 0 END) as Alarm,
                AVG(ISNULL(OEE, 0)) as AvgOEE
            FROM DeviceStats
            GROUP BY IslandName, SortOrder
            ORDER BY SortOrder, IslandName
        """

        island_params = (
            today_work_start, today_work_end,  # DevicesWithDataInRange - DeviceStatusHistory
            today_work_start, today_work_end,  # DevicesWithDataInRange - DeviceStatus
            today_work_end, today_work_end,  # LatestStatusInRange - to_time (history + current)
            today_work_start, today_work_end,  # OUTER APPLY DeviceStatus time range filter
            today_work_start, today_work_start, today_work_end, today_work_end, today_work_start, today_work_end,  # OEE - 使用当天工作时间范围
            island_name, island_name, status, status, query, query, device_ids_str, device_ids_str
        )

        islands = await self.db.fetch_all(island_sql, island_params)

        # 确保所有活跃的工艺岛都在结果中（即使所有设备离线/无数据）
        all_islands_sql = """
            SELECT ic.Name as IslandName, ic.SortOrder
            FROM aq.IslandConfiguration ic
            WHERE ic.IsActive = 1
            ORDER BY ic.SortOrder, ic.Name
        """
        all_islands_config = await self.db.fetch_all(all_islands_sql)
        returned_island_names = {row.get("IslandName") for row in islands}
        for cfg in all_islands_config:
            name = cfg.get("IslandName")
            if name and name not in returned_island_names:
                islands.append({
                    "IslandName": name,
                    "SortOrder": cfg.get("SortOrder", 999),
                    "Devices": 0,
                    "Running": 0,
                    "Waiting": 0,
                    "Alarm": 0,
                    "AvgOEE": 0,
                })
        # 按 SortOrder 排序
        islands.sort(key=lambda x: (x.get("SortOrder", 999), x.get("IslandName", "")))

        # Query 3: Top Devices (alarm only, offline removed)
        # NOTE: 添加时间范围过滤，只显示在指定时间范围内有报警状态的设备
        top_sql = """
            WITH IslandMapping AS (
                SELECT id.DeviceId, ic.Name as IslandName
                FROM aq.IslandDevice id
                INNER JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
                WHERE id.IsActive = 1
            )
            SELECT TOP 5
                i.DeviceId,
                COALESCE(mc.Name, ds.Name, CAST(i.DeviceId AS NVARCHAR(50))) as DeviceName,
                i.IslandName,
                COALESCE(ds.Status, 1) as Status,
                CASE
                    WHEN ds.UploadTime IS NOT NULL
                    THEN DATEDIFF(MINUTE,
                        CASE WHEN ds.UploadTime < ? THEN ? ELSE ds.UploadTime END,
                        CASE WHEN SYSDATETIME() < ? THEN SYSDATETIME() ELSE ? END
                    )
                    ELSE 0
                END as DurationMinutes
            FROM IslandMapping i
            LEFT JOIN aq.MachineCatalog mc ON (mc.DeviceID = i.DeviceId OR mc.Id = i.DeviceId)
            OUTER APPLY (
                SELECT TOP 1 s.*
                FROM aq.DeviceStatus s
                WHERE s.Name = mc.Name
                  AND s.UploadTime BETWEEN ? AND ?
                ORDER BY s.UploadTime DESC
            ) ds
            WHERE COALESCE(ds.Status, 1) = 2
            ORDER BY DurationMinutes DESC
        """

        top_devices_raw = await self.db.fetch_all(top_sql, (today_work_start, today_work_start, today_work_end, today_work_end, today_work_start, today_work_end))
        top_devices = []
        for d in top_devices_raw:
            top_devices.append({
                "DeviceId": d.get("DeviceId"),
                "DeviceName": d.get("DeviceName", ""),
                "IslandName": d.get("IslandName", ""),
                "status": status_to_text(d.get("Status", 1)),
                "DurationMinutes": d.get("DurationMinutes", 0),
            })

        return {
            "Kpi": kpi,
            "Islands": islands,
            "Top": top_devices
        }

    async def get_island_summaries(
        self,
        from_time: datetime,
        to_time: datetime,
    ) -> list[dict]:
        """Get all island summaries"""
        overview = await self.get_overview_stats(from_time, to_time)
        return overview.get("Islands", [])

    async def get_island_summary(
        self,
        island_name: str,
        from_time: datetime,
        to_time: datetime,
    ) -> Optional[dict]:
        """Get single island summary by name"""
        islands = await self.get_island_summaries(from_time, to_time)
        for island in islands:
            if island.get("IslandName") == island_name:
                return island
        return None

    async def get_device_oee_trend(
        self,
        device_id: int,
        days: int = 7,
    ) -> dict:
        """Get daily OEE trend for a device over the last N days

        Returns OEE for each day within the work time settings (e.g., 8:30-18:30)
        """
        work_start_str, work_end_str = await self._get_work_time_settings()

        # 将字符串时间转换为 time 对象
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()

        # Calculate date range
        now = datetime.now()
        today = now.date()
        from_date = today - timedelta(days=days - 1)

        # OEE calculation using both DeviceStatusHistory and DeviceStatus tables
        # DeviceStatusHistory has StartTime, EndTime columns already
        # DeviceStatus has UploadTime as the status timestamp
        sql = """
            WITH DateRange AS (
                SELECT CAST(? AS DATE) as WorkDate
                UNION ALL
                SELECT DATEADD(DAY, 1, WorkDate)
                FROM DateRange
                WHERE WorkDate < CAST(? AS DATE)
            ),
            AllStatusEvents AS (
                -- Get events from DeviceStatusHistory (排除status=3)
                SELECT DeviceID, Status, UploadTime as EventTime
                FROM aq.DeviceStatusHistory
                WHERE DeviceID = ? AND Status IN (0, 1, 2)
                UNION ALL
                -- Get events from DeviceStatus (排除status=3)
                SELECT mc.DeviceID, ds.Status, ds.UploadTime as EventTime
                FROM aq.DeviceStatus ds
                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                WHERE mc.DeviceID = ? AND ds.Status IN (0, 1, 2)
            ),
            StatusSegments AS (
                -- Create segments with StartTime and EndTime using LEAD
                SELECT
                    DeviceID,
                    Status,
                    EventTime as StartTime,
                    LEAD(EventTime) OVER (PARTITION BY DeviceID ORDER BY EventTime) as EndTime
                FROM AllStatusEvents
            ),
            DailyStats AS (
                SELECT
                    CAST(d.WorkDate AS DATE) as WorkDate,
                    -- OEE = Running / Total
                    CAST(
                        CASE WHEN SUM(w.OverlapSec) = 0 THEN 0
                             ELSE 1.0 * SUM(CASE WHEN w.Status = 0 THEN w.OverlapSec ELSE 0 END) / SUM(w.OverlapSec)
                        END AS DECIMAL(18,4)
                    ) as OEE,
                    -- Waiting percentage
                    CAST(
                        CASE WHEN SUM(w.OverlapSec) = 0 THEN 0
                             ELSE 1.0 * SUM(CASE WHEN w.Status = 1 THEN w.OverlapSec ELSE 0 END) / SUM(w.OverlapSec)
                        END AS DECIMAL(18,4)
                    ) as WaitingPct,
                    -- Alarm percentage
                    CAST(
                        CASE WHEN SUM(w.OverlapSec) = 0 THEN 0
                             ELSE 1.0 * SUM(CASE WHEN w.Status = 2 THEN w.OverlapSec ELSE 0 END) / SUM(w.OverlapSec)
                        END AS DECIMAL(18,4)
                    ) as AlarmPct
                FROM DateRange d
                OUTER APPLY (
                    SELECT
                        Status,
                        DATEDIFF(SECOND,
                            -- Start: MAX(segment_start, work_start_of_day)
                            CASE WHEN s.StartTime < CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 THEN CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 ELSE s.StartTime END,
                            -- End: MIN(segment_end or now, work_end_of_day)
                            CASE WHEN s.EndTime IS NULL OR s.EndTime > CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 THEN CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 ELSE s.EndTime END
                        ) as OverlapSec
                    FROM StatusSegments s
                    WHERE s.StartTime >= CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                      AND s.StartTime < CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                ) w
                GROUP BY d.WorkDate
            )
            SELECT
                WorkDate,
                ISNULL(OEE, 0) as OEE,
                ISNULL(WaitingPct, 0) as WaitingPct,
                ISNULL(AlarmPct, 0) as AlarmPct
            FROM DailyStats
            ORDER BY WorkDate
            OPTION (MAXRECURSION 30)
        """

        params = (
            from_date, today,  # DateRange CTE
            device_id, device_id,  # Device filter for AllStatusEvents
            work_start_str, work_start_str, work_end_str, work_end_str,  # Work time bounds - 使用字符串格式
            work_start_str, work_end_str,  # Time range filter - 使用字符串格式
        )

        try:
            rows = await self.db.fetch_all(sql, params)

            # Get device name
            name_sql = """
                SELECT COALESCE(mc.Name, CAST(? AS NVARCHAR(50))) as DeviceName
                FROM (SELECT ? as DeviceId) d
                LEFT JOIN aq.MachineCatalog mc ON mc.DeviceID = d.DeviceId OR mc.Id = d.DeviceId
            """
            name_result = await self.db.fetch_one(name_sql, (device_id, device_id))
            device_name = name_result.get("DeviceName", str(device_id)) if name_result else str(device_id)

            trend_data = []
            for row in rows:
                work_date = row.get("WorkDate")
                oee = row.get("OEE", 0)
                waiting_pct = row.get("WaitingPct", 0)
                alarm_pct = row.get("AlarmPct", 0)

                # Convert date to string
                if isinstance(work_date, datetime):
                    date_str = work_date.strftime("%Y-%m-%d")
                else:
                    date_str = str(work_date)

                # Convert Decimal to float
                if isinstance(oee, Decimal):
                    oee = float(oee)
                if isinstance(waiting_pct, Decimal):
                    waiting_pct = float(waiting_pct)
                if isinstance(alarm_pct, Decimal):
                    alarm_pct = float(alarm_pct)

                trend_data.append({
                    "Date": date_str,
                    "Oee": round(oee * 100, 2) if oee else 0,  # Running percentage
                    "Waiting": round(waiting_pct * 100, 2) if waiting_pct else 0,  # Waiting percentage
                    "Alarm": round(alarm_pct * 100, 2) if alarm_pct else 0,  # Alarm percentage
                })

            return {
                "DeviceId": device_id,
                "DeviceName": device_name,
                "Days": days,
                "Trend": trend_data
            }
        except Exception as e:
            logger.error(f"Error getting OEE trend for device {device_id}: {e}")
            return {
                "DeviceId": device_id,
                "DeviceName": str(device_id),
                "Days": days,
                "Trend": []
            }

    async def get_status_calendar(
        self,
        from_date_str: Optional[str] = None,
        to_date_str: Optional[str] = None,
        days: int = 7,
    ) -> dict:
        """Get status calendar data for all devices over a date range

        Returns a matrix of devices x dates with status distribution for each cell
        """
        work_start_str, work_end_str = await self._get_work_time_settings()

        # Calculate date range
        today = datetime.now().date()
        if from_date_str and to_date_str:
            try:
                from_date = datetime.strptime(from_date_str, "%Y-%m-%d").date()
                to_date = datetime.strptime(to_date_str, "%Y-%m-%d").date()
            except ValueError:
                from_date = today - timedelta(days=days - 1)
                to_date = today
        else:
            from_date = today - timedelta(days=days - 1)
            to_date = today

        # Work time range for event filtering (reduce scan and keep consistent with work window)
        work_start = datetime.strptime(work_start_str, "%H:%M").time()
        work_end = datetime.strptime(work_end_str, "%H:%M").time()
        range_start = datetime.combine(from_date, work_start)
        range_end = datetime.combine(to_date, work_end)
        now_local = datetime.now()
        if to_date == today and range_end > now_local:
            range_end = now_local

        # Get all active devices from islands
        devices_sql = """
            SELECT DISTINCT
                id.DeviceId,
                COALESCE(mc.Name, CAST(id.DeviceId AS NVARCHAR(50))) as DeviceName
            FROM aq.IslandDevice id
            INNER JOIN aq.IslandConfiguration ic ON ic.Id = id.IslandId AND ic.IsActive = 1
            LEFT JOIN aq.MachineCatalog mc ON mc.DeviceID = id.DeviceId OR mc.Id = id.DeviceId
            WHERE id.IsActive = 1
            ORDER BY DeviceName
        """
        devices = await self.db.fetch_all(devices_sql)

        if not devices:
            return {"devices": [], "dates": [], "data": []}

        # Generate date list
        date_list = []
        current = from_date
        while current <= to_date:
            date_list.append(current.strftime("%Y-%m-%d"))
            current += timedelta(days=1)

        # Get status data for all devices and dates
        sql = """
            WITH DateRange AS (
                SELECT CAST(? AS DATE) as WorkDate
                UNION ALL
                SELECT DATEADD(DAY, 1, WorkDate)
                FROM DateRange
                WHERE WorkDate < CAST(? AS DATE)
            ),
            AllStatusEvents AS (
                SELECT DeviceID, Status, UploadTime as EventTime
                FROM aq.DeviceStatusHistory
                WHERE UploadTime BETWEEN ? AND ? AND Status IN (0, 1, 2)
                UNION ALL
                SELECT mc.DeviceID, ds.Status, ds.UploadTime as EventTime
                FROM aq.DeviceStatus ds
                INNER JOIN aq.MachineCatalog mc ON mc.Name = ds.Name
                WHERE ds.UploadTime BETWEEN ? AND ? AND ds.Status IN (0, 1, 2)
            ),
            StatusSegments AS (
                SELECT
                    DeviceID,
                    Status,
                    EventTime as StartTime,
                    LEAD(EventTime) OVER (PARTITION BY DeviceID ORDER BY EventTime) as EndTime
                FROM AllStatusEvents
            ),
            DailyStats AS (
                SELECT
                    s.DeviceID,
                    CAST(d.WorkDate AS DATE) as WorkDate,
                    SUM(CASE WHEN s.Status = 0 THEN w.OverlapSec ELSE 0 END) as RunningSec,
                    SUM(CASE WHEN s.Status = 1 THEN w.OverlapSec ELSE 0 END) as WaitingSec,
                    SUM(CASE WHEN s.Status = 2 THEN w.OverlapSec ELSE 0 END) as AlarmSec,
                    SUM(CASE WHEN s.Status IN (0, 1, 2) THEN w.OverlapSec ELSE 0 END) as TotalSec  -- 排除Status=3(离线)时间
                FROM DateRange d
                CROSS JOIN (SELECT DISTINCT DeviceID FROM StatusSegments) dev
                LEFT JOIN StatusSegments s ON s.DeviceID = dev.DeviceID
                OUTER APPLY (
                    SELECT
                        DATEDIFF(SECOND,
                            CASE WHEN s.StartTime < CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 THEN CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 ELSE s.StartTime END,
                            CASE
                                WHEN d.WorkDate = CAST(? AS DATE) THEN
                                    CASE WHEN s.EndTime IS NULL OR s.EndTime > ? THEN ? ELSE s.EndTime END
                                WHEN s.EndTime IS NULL OR s.EndTime > CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 THEN CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                                 ELSE s.EndTime END
                        ) as OverlapSec
                    WHERE s.StartTime >= CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                      AND s.StartTime < CASE
                            WHEN d.WorkDate = CAST(? AS DATE) THEN ?
                            ELSE CAST(CAST(d.WorkDate AS VARCHAR) + ' ' + ? AS DATETIME)
                          END
                ) w
                WHERE w.OverlapSec > 0
                GROUP BY s.DeviceID, d.WorkDate
            )
            SELECT
                DeviceID,
                WorkDate,
                CAST(CASE WHEN TotalSec = 0 THEN 0 ELSE 1.0 * RunningSec / TotalSec END AS DECIMAL(18,4)) as RunningPct,
                CAST(CASE WHEN TotalSec = 0 THEN 0 ELSE 1.0 * WaitingSec / TotalSec END AS DECIMAL(18,4)) as WaitingPct,
                CAST(CASE WHEN TotalSec = 0 THEN 0 ELSE 1.0 * AlarmSec / TotalSec END AS DECIMAL(18,4)) as AlarmPct
            FROM DailyStats
            ORDER BY DeviceID, WorkDate
            OPTION (MAXRECURSION 30)
        """

        params = (
            from_date, to_date,  # DateRange CTE
            range_start, range_end,  # AllStatusEvents filter (history)
            range_start, range_end,  # AllStatusEvents filter (current)
            work_start_str, work_start_str,  # Day start
            today, range_end, range_end,  # Today clamp for day end
            work_end_str, work_end_str,  # Day end for other dates
            work_start_str,  # StartTime lower bound (day start)
            today, range_end, work_end_str,  # StartTime upper bound (today vs other)
        )

        try:
            rows = await self.db.fetch_all(sql, params)

            # Build data matrix: device_id -> date -> stats
            data_map = {}
            for row in rows:
                device_id = row.get("DeviceID")
                work_date = row.get("WorkDate")
                if isinstance(work_date, datetime):
                    date_str = work_date.strftime("%Y-%m-%d")
                else:
                    date_str = str(work_date)

                if device_id not in data_map:
                    data_map[device_id] = {}

                running = float(row.get("RunningPct", 0) or 0)
                waiting = float(row.get("WaitingPct", 0) or 0)
                alarm = float(row.get("AlarmPct", 0) or 0)

                data_map[device_id][date_str] = {
                    "running": round(running * 100, 1),
                    "waiting": round(waiting * 100, 1),
                    "alarm": round(alarm * 100, 1),
                }

            # Build result matrix
            result_devices = []
            result_data = []

            for device in devices:
                device_id = device.get("DeviceId")
                device_name = device.get("DeviceName", str(device_id))
                result_devices.append({
                    "deviceId": device_id,
                    "deviceName": device_name,
                })

                row_data = []
                for date_str in date_list:
                    if device_id in data_map and date_str in data_map[device_id]:
                        row_data.append(data_map[device_id][date_str])
                    else:
                        # No data for this date - return empty distribution
                        row_data.append({
                            "running": 0,
                            "waiting": 0,
                            "alarm": 0,
                        })
                result_data.append(row_data)

            return {
                "devices": result_devices,
                "dates": date_list,
                "data": result_data,
            }
        except Exception as e:
            logger.error(f"Error getting status calendar: {e}")
            return {"devices": [], "dates": [], "data": []}
