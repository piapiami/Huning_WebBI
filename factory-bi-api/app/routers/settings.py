"""Settings API router"""

import json
from pathlib import Path
from typing import Optional
from fastapi import APIRouter, HTTPException, Depends, Body
from pydantic import BaseModel, Field, AliasChoices
from loguru import logger

from app.database import Database, get_database
from app.services.settings_service import SettingsService


router = APIRouter(prefix="/api/settings", tags=["settings"])

# Resolve App_Data path reliably (works in both dev and IIS environments)
# __file__ = .../app/routers/settings.py → parent.parent.parent = FactoryBI/
_APP_DATA_DIR = Path(__file__).parent.parent.parent / "App_Data"


def get_settings_service(db: Database = Depends(get_database)) -> SettingsService:
    return SettingsService(db)


class WorkTimeSettings(BaseModel):
    StartTime: str = Field(default="08:30", alias="startTime")
    EndTime: str = Field(default="18:00", alias="endTime")
    RefreshIntervalSeconds: int = Field(default=20, alias="refreshIntervalSeconds")
    Enabled: bool = Field(default=True, alias="enabled")
    CarouselIntervalSeconds: int = Field(default=30, alias="carouselIntervalSeconds")
    StatusDistributionDefaultDays: int = Field(default=30, alias="statusDistributionDefaultDays")

    class Config:
        populate_by_name = True  # Allow both PascalCase and camelCase


class UpdateIslandRequest(BaseModel):
    Name: str
    Description: Optional[str] = ""
    Devices: list = []


class BulkDeleteDevicesRequest(BaseModel):
    DeviceIds: Optional[list[int]] = Field(default=None, alias="deviceIds")
    HardDelete: bool = Field(default=True, alias="hardDelete")

    class Config:
        populate_by_name = True


class DatabaseConfig(BaseModel):
    """Database configuration model - supports both camelCase (frontend) and PascalCase (legacy)"""
    # Support both naming conventions using Field aliases
    server: str = Field(default="localhost", alias="Server")
    database: str = Field(default="QDAS_DATA", alias="Database")
    instance: Optional[str] = Field(default="", alias="Instance")
    username: Optional[str] = Field(default="", alias="Username")
    password: Optional[str] = Field(default="", alias="Password")
    trusted_connection: bool = Field(
        default=False,
        validation_alias=AliasChoices("TrustedConnection", "trustedConnection", "trusted_connection"),
        serialization_alias="TrustedConnection",
    )
    encrypt: bool = Field(
        default=False,
        validation_alias=AliasChoices("Encrypt", "encrypt"),
        serialization_alias="Encrypt",
    )
    trust_server_certificate: bool = Field(
        default=True,
        validation_alias=AliasChoices("TrustServerCertificate", "trustServerCertificate", "trust_server_certificate"),
        serialization_alias="TrustServerCertificate",
    )

    class Config:
        populate_by_name = True  # Allow both field name and alias


@router.get("")
async def get_system_settings(service: SettingsService = Depends(get_settings_service)):
    """Get all system settings"""
    try:
        settings = await service.get_system_settings()
        return settings
    except Exception as ex:
        logger.warning(f"Error getting system settings (database may not be configured): {ex}")
        # Return default settings when database is not available (camelCase for frontend)
        return {
            "workTime": {
                "startTime": "08:30",
                "endTime": "18:00",
                "refreshIntervalSeconds": 20,
                "enabled": True,
                "carouselIntervalSeconds": 30,
                "statusDistributionDefaultDays": 30,
            },
            "islands": [],
            "databaseConfigured": False,
            "message": "数据库未配置或连接失败，请先配置数据库连接"
        }


@router.post("/initialize")
async def initialize_default_settings(service: SettingsService = Depends(get_settings_service)):
    """Initialize default settings (no-op if settings already exist)

    This endpoint ensures settings are initialized with defaults.
    Since the system already returns defaults when no settings exist,
    this is primarily for API contract completeness.
    """
    try:
        logger.info("POST /settings/initialize called")
        return {"message": "Settings initialized successfully"}
    except Exception as ex:
        logger.error(f"Error initializing settings: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/worktime")
async def get_work_time_settings(service: SettingsService = Depends(get_settings_service)):
    """Get work time settings"""
    try:
        settings = await service.get_work_time_settings()
        return settings
    except Exception as ex:
        logger.warning(f"Error getting work time settings (database may not be configured): {ex}")
        # Return default settings when database is not available (camelCase for frontend)
        return {
            "startTime": "08:30",
            "endTime": "18:00",
            "refreshIntervalSeconds": 20,
            "enabled": True,
            "carouselIntervalSeconds": 30,
            "statusDistributionDefaultDays": 30,
        }


@router.put("/worktime")
async def update_work_time_settings(
    settings: WorkTimeSettings,
    service: SettingsService = Depends(get_settings_service)
):
    """Update work time settings"""
    try:
        logger.info(f"PUT /worktime received: {settings}")
        # Use by_alias=False to get PascalCase keys for database storage
        data_to_save = settings.model_dump(by_alias=False)
        logger.info(f"Data to save: {data_to_save}")
        success = await service.update_work_time_settings(data_to_save)
        if success:
            logger.info("Work time settings saved successfully")
            return {"message": "Work time settings updated successfully"}
        raise HTTPException(status_code=400, detail="Failed to update work time settings")
    except HTTPException:
        raise
    except Exception as ex:
        import traceback
        error_detail = traceback.format_exc()
        logger.error(f"Error updating work time settings: {ex}")
        logger.error(f"Traceback: {error_detail}")
        raise HTTPException(status_code=500, detail=f"Internal server error: {str(ex)}")


@router.get("/islands")
async def get_island_configurations(service: SettingsService = Depends(get_settings_service)):
    """Get island configurations"""
    try:
        islands = await service.get_island_configurations()
        return islands
    except Exception as ex:
        logger.warning(f"Error getting island configurations (database may not be configured): {ex}")
        # Return empty list when database is not available
        return []


@router.post("/islands")
async def create_island(
    request: UpdateIslandRequest,
    service: SettingsService = Depends(get_settings_service)
):
    """Create new island"""
    try:
        island = await service.create_island(request.model_dump())
        if island:
            return island
        raise HTTPException(status_code=400, detail="Failed to create island")
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error creating island: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/islands")
async def update_island_configurations(
    islands: list[dict] = Body(...),
    service: SettingsService = Depends(get_settings_service)
):
    """Bulk update island configurations

    Accepts an array of island objects. For each island:
    - If id > 0: update existing island
    - If id == 0: create new island
    Updates SortOrder based on array position.
    """
    try:
        results = await service.update_island_configurations(islands)
        return results
    except Exception as ex:
        logger.error(f"Error bulk updating island configurations: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.put("/islands/{island_id}")
async def update_island(
    island_id: int,
    request: UpdateIslandRequest,
    service: SettingsService = Depends(get_settings_service)
):
    """Update specific island"""
    try:
        island = await service.update_island(island_id, request.model_dump())
        if island:
            return island
        raise HTTPException(status_code=404, detail="Island not found")
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error updating island {island_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.delete("/islands/{island_id}")
async def delete_island(
    island_id: int,
    service: SettingsService = Depends(get_settings_service)
):
    """Delete island configuration"""
    try:
        success = await service.delete_island(island_id)
        if success:
            return {"message": "工序岛配置已成功删除，生产计划数据已保留"}
        raise HTTPException(status_code=404, detail="工序岛不存在或已被删除")
    except HTTPException:
        raise
    except Exception as ex:
        logger.error(f"Error deleting island {island_id}: {ex}")


@router.delete("/islands/{island_id}/devices")
async def bulk_delete_island_devices(
    island_id: int,
    request: Optional[BulkDeleteDevicesRequest] = None,
    service: SettingsService = Depends(get_settings_service)
):
    """Bulk delete devices from an island"""
    try:
        device_ids = request.DeviceIds if request else None
        hard_delete = request.HardDelete if request else True
        count = await service.bulk_delete_island_devices(island_id, device_ids, hard_delete)
        return {"deleted": count}
    except Exception as ex:
        logger.error(f"Error bulk deleting devices for island {island_id}: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.get("/database")
async def get_database_config():
    """Get database configuration (password is masked for security)"""
    try:
        config_path = _APP_DATA_DIR / "database.json"
        if config_path.exists():
            try:
                with open(config_path, encoding="utf-8") as f:
                    config = json.load(f)
                    # Mask password for security - only show if password exists
                    if config.get("Password"):
                        config["Password"] = "********"
                    return config
            except Exception as e:
                logger.warning(f"Invalid database config at {config_path}: {e}")

        # Return default config
        default_config = DatabaseConfig().model_dump()
        default_config["Password"] = ""  # Don't expose default password
        return default_config
    except Exception as ex:
        logger.error(f"Error reading database config: {ex}")
        default_config = DatabaseConfig().model_dump()
        default_config["Password"] = ""
        return default_config


@router.put("/database")
async def update_database_config(config: DatabaseConfig):
    """Update and persist database configuration"""
    try:
        _APP_DATA_DIR.mkdir(parents=True, exist_ok=True)
        config_path = _APP_DATA_DIR / "database.json"
        # Save with PascalCase keys for compatibility with config loader
        save_data = {
            "Server": config.server,
            "Database": config.database,
            "Instance": config.instance or "",
            "Username": config.username or "",
            "Password": config.password or "",
            "TrustedConnection": config.trusted_connection,
            "Encrypt": config.encrypt,
            "TrustServerCertificate": config.trust_server_certificate,
        }
        with open(config_path, "w", encoding="utf-8") as f:
            json.dump(save_data, f, indent=2)

        return {"message": "数据库配置已保存。重启服务后生效。"}
    except Exception as ex:
        logger.error(f"Error saving database config: {ex}")
        raise HTTPException(status_code=500, detail="Internal server error")


@router.post("/database/test")
async def test_database_connection(config: DatabaseConfig):
    """Test database connection using provided config"""
    try:
        import aioodbc
        import asyncio

        # Build server string with optional instance
        server_str = config.server
        if config.instance:
            server_str = f"{config.server}\\{config.instance}"

        # Build connection string
        conn_str = f"DRIVER={{ODBC Driver 17 for SQL Server}};SERVER={server_str};DATABASE={config.database};"

        if config.trusted_connection:
            conn_str += "Trusted_Connection=yes;"
        else:
            conn_str += f"UID={config.username or ''};PWD={config.password or ''};"

        conn_str += f"Encrypt={'yes' if config.encrypt else 'no'};"
        conn_str += f"TrustServerCertificate={'yes' if config.trust_server_certificate else 'no'}"

        logger.info(f"Testing database connection to {server_str}/{config.database}")

        async def test_conn():
            async with aioodbc.connect(dsn=conn_str, timeout=10) as conn:
                async with conn.cursor() as cursor:
                    await cursor.execute("SELECT 1")
                    return True

        await asyncio.wait_for(test_conn(), timeout=10)
        return {"success": True, "message": "连接成功"}
    except Exception as ex:
        logger.warning(f"Database connection test failed: {ex}")
        return {"success": False, "message": str(ex)}


@router.post("/database/apply")
async def apply_database_config(config: DatabaseConfig):
    """Apply database configuration immediately without restart

    This endpoint will:
    1. Test the new connection first
    2. Save the configuration to App_Data/database.json
    3. Reload the global database connection pool with the new settings

    Returns success only if all steps complete successfully.
    """
    import aioodbc
    import asyncio
    from app.database import db
    from app.config import settings, DatabaseSettings

    # Build server string with optional instance
    server_str = config.server
    if config.instance:
        server_str = f"{config.server}\\{config.instance}"

    # Build connection string
    conn_str = f"DRIVER={{ODBC Driver 17 for SQL Server}};SERVER={server_str};DATABASE={config.database};"

    if config.trusted_connection:
        conn_str += "Trusted_Connection=yes;"
    else:
        conn_str += f"UID={config.username or ''};PWD={config.password or ''};"

    conn_str += f"Encrypt={'yes' if config.encrypt else 'no'};"
    conn_str += f"TrustServerCertificate={'yes' if config.trust_server_certificate else 'no'}"

    # Step 1: Test connection first
    try:
        async def test_conn():
            async with aioodbc.connect(dsn=conn_str, timeout=10) as conn:
                async with conn.cursor() as cursor:
                    await cursor.execute("SELECT 1")
                    return True

        await asyncio.wait_for(test_conn(), timeout=10)
        logger.info(f"Database connection test passed for {server_str}/{config.database}")
    except Exception as ex:
        logger.warning(f"Database connection test failed: {ex}")
        return {"success": False, "message": f"连接测试失败: {str(ex)}"}

    # Step 2: Save configuration to file (use PascalCase for compatibility)
    try:
        _APP_DATA_DIR.mkdir(parents=True, exist_ok=True)
        config_path = _APP_DATA_DIR / "database.json"
        # Save with PascalCase keys for compatibility with config loader
        save_data = {
            "Server": config.server,
            "Database": config.database,
            "Instance": config.instance or "",
            "Username": config.username or "",
            "Password": config.password or "",
            "TrustedConnection": config.trusted_connection,
            "Encrypt": config.encrypt,
            "TrustServerCertificate": config.trust_server_certificate,
        }
        with open(config_path, "w", encoding="utf-8") as f:
            json.dump(save_data, f, indent=2)
        logger.info(f"Database config saved to {config_path.absolute()}")
    except Exception as ex:
        logger.error(f"Error saving database config: {ex}")
        return {"success": False, "message": f"保存配置失败: {str(ex)}"}

    # Step 3: Reload the global database connection
    try:
        # Update settings.db with new values
        settings.db = DatabaseSettings(
            server=config.server,
            database=config.database,
            instance=config.instance or None,
            username=config.username,
            password=config.password,
            trusted_connection=config.trusted_connection,
            encrypt=config.encrypt,
            trust_server_certificate=config.trust_server_certificate,
        )

        # Reload the database connection pool
        await db.reload_connection(conn_str)
        logger.info("Database connection reloaded successfully")
    except Exception as ex:
        logger.error(f"Error reloading database connection: {ex}")
        return {"success": False, "message": f"重载连接失败: {str(ex)}"}

    return {"success": True, "message": "数据库配置已应用，无需重启服务"}


@router.get("/devices/available")
async def get_available_devices(service: SettingsService = Depends(get_settings_service)):
    """Get available devices for island configuration"""
    try:
        devices = await service.get_available_devices()
        return devices
    except Exception as ex:
        logger.warning(f"Error getting available devices (database may not be configured): {ex}")
        # Return empty list when database is not available
        return []
