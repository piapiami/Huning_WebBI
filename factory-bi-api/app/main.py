"""FastAPI application entry point"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from loguru import logger
import sys
from pathlib import Path

from app.config import settings
from app.database import db

# Configure loguru
logger.remove()
logger.add(
    sys.stdout,
    format="<green>{time:YYYY-MM-DD HH:mm:ss}</green> | <level>{level: <8}</level> | <cyan>{name}</cyan>:<cyan>{function}</cyan>:<cyan>{line}</cyan> - <level>{message}</level>",
    level="DEBUG" if settings.debug else "INFO",
)
logger.add(
    "logs/factorybi_{time:YYYY-MM-DD}.log",
    rotation="1 day",
    retention="30 days",
    level="INFO",
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Application lifespan events"""
    # Startup
    logger.info(f"Starting {settings.app_name} v{settings.app_version}")
    logger.info(f"Database: {settings.db.server}/{settings.db.database}")
    logger.info(f"Mock data mode: {settings.use_mock_data}")
    
    if not settings.use_mock_data:
        try:
            await db.connect()
        except Exception as e:
            logger.error(f"Failed to connect to database: {e}")
            # Continue anyway, will retry on first request
    
    yield
    
    # Shutdown
    logger.info("Shutting down application")
    await db.disconnect()


# Create FastAPI application
app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="Factory Device Monitoring and BI Analysis System API",
    lifespan=lifespan,
)

# Configure CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins + ["*"],  # Allow all for development
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Import and include routers
from app.routers import devices, stats, settings as settings_router, islands, machine_catalog, production

# Note: routers already have their prefixes defined, so we don't add prefix here
app.include_router(devices.router)
app.include_router(stats.router)
app.include_router(settings_router.router)
app.include_router(islands.router)
app.include_router(machine_catalog.router)
app.include_router(production.router)


@app.get("/api/health", tags=["Health"])
async def health_check():
    """Detailed health check"""
    db_status = "unknown"
    try:
        if not settings.use_mock_data:
            result = await db.fetch_one("SELECT 1 as check_value")
            db_status = "connected" if result else "error"
        else:
            db_status = "mock_mode"
    except Exception as e:
        db_status = f"error: {str(e)}"

    return {
        "status": "ok",
        "app": settings.app_name,
        "version": settings.app_version,
        "database": db_status,
        "mock_mode": settings.use_mock_data,
    }


# Mount static files for frontend (if exists)
# This must be at the end to serve index.html for all non-API routes
wwwroot_path = Path("wwwroot")
if wwwroot_path.exists():
    app.mount("/", StaticFiles(directory="wwwroot", html=True), name="static")
    logger.info(f"Static files mounted from: {wwwroot_path.absolute()}")
else:
    logger.warning(f"wwwroot directory not found at: {wwwroot_path.absolute()}")
    # Fallback: provide a simple root endpoint
    @app.get("/", tags=["Health"])
    async def root():
        """Health check endpoint (fallback when no frontend)"""
        return {
            "status": "ok",
            "app": settings.app_name,
            "version": settings.app_version,
            "message": "Frontend not deployed. Access /api/health for API status."
        }


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        reload=settings.debug,
    )

