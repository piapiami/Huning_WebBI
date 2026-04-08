"""Application configuration using pydantic-settings"""

import json
from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings
from pydantic import Field


class DatabaseSettings(BaseSettings):
    """Database connection settings"""
    server: str = Field(default="localhost", description="SQL Server hostname")
    database: str = Field(default="QDAS_DATA", description="Database name")
    instance: Optional[str] = Field(default=None, description="SQL Server instance name")
    username: Optional[str] = Field(default=None, description="Database username")
    password: Optional[str] = Field(default=None, description="Database password")
    trusted_connection: bool = Field(default=True, description="Use Windows authentication")
    encrypt: bool = Field(default=False, description="Encrypt connection")
    trust_server_certificate: bool = Field(default=True, description="Trust server certificate")
    
    @property
    def connection_string(self) -> str:
        """Build ODBC connection string for SQL Server"""
        server_part = self.server
        if self.instance:
            server_part = f"{self.server}\\{self.instance}"
        
        parts = [
            f"DRIVER={{ODBC Driver 17 for SQL Server}}",
            f"SERVER={server_part}",
            f"DATABASE={self.database}",
        ]
        
        if self.trusted_connection:
            parts.append("Trusted_Connection=yes")
        else:
            parts.append(f"UID={self.username or ''}")
            parts.append(f"PWD={self.password or ''}")
        
        if self.encrypt:
            parts.append("Encrypt=yes")
        else:
            parts.append("Encrypt=no")
            
        if self.trust_server_certificate:
            parts.append("TrustServerCertificate=yes")
            
        return ";".join(parts)

    class Config:
        env_prefix = "DB_"


class Settings(BaseSettings):
    """Application settings"""
    # Application
    app_name: str = "FactoryBI API"
    app_version: str = "1.0.0"
    debug: bool = Field(default=False, description="Debug mode")
    
    # Server
    host: str = Field(default="0.0.0.0", description="Server host")
    port: int = Field(default=5000, description="Server port")
    
    # CORS
    cors_origins: list[str] = Field(
        default=["http://localhost:3000", "http://localhost:3003", "http://localhost:5173"],
        description="Allowed CORS origins"
    )
    
    # Database
    use_mock_data: bool = Field(default=False, description="Use mock data instead of real database")
    
    # Database settings (loaded from external config or environment)
    db: DatabaseSettings = Field(default_factory=DatabaseSettings)
    
    class Config:
        env_file = ".env"
        env_file_encoding = "utf-8"


def load_database_config(config_path: Optional[Path] = None) -> DatabaseSettings:
    """Load database configuration from external JSON file

    Search order:
    1. Explicit config_path parameter
    2. App_Data/database.json (relative to CWD)
    3. App_Data/database.json (relative to this file's parent directory, i.e. app/../App_Data)
    4. ../App_Data/database.json (relative to CWD)
    5. config/database.json (relative to CWD)
    """
    # Build search paths including paths relative to the application root
    app_root = Path(__file__).parent.parent  # factory-bi-api/ or FactoryBI/
    search_paths = [
        config_path,
        Path("App_Data/database.json"),
        app_root / "App_Data" / "database.json",
        Path("../App_Data/database.json"),
        Path("config/database.json"),
    ]

    for path in search_paths:
        if path and path.exists():
            try:
                with open(path, "r", encoding="utf-8") as f:
                    data = json.load(f)

                # Support both PascalCase and camelCase keys; treat "" as missing
                def pick(*keys: str, default=None):
                    for k in keys:
                        if k in data and data.get(k) not in (None, ""):
                            return data.get(k)
                    return default

                server = pick("Server", "server", default="localhost")
                database = pick("Database", "database", default="QDAS_DATA")
                instance = pick("Instance", "instance", default=None)
                username = pick("Username", "username", default=None)
                password = pick("Password", "password", default=None)

                def pick_bool(*keys: str, default=False):
                    for k in keys:
                        if k in data and data.get(k) is not None:
                            return bool(data.get(k))
                    return default

                print(f"[CONFIG] Loaded database config from: {path.absolute()}")
                print(f"[CONFIG] Server={server}, Database={database}, Instance={instance}")

                return DatabaseSettings(
                    server=server,
                    database=database,
                    instance=instance,
                    username=username,
                    password=password,
                    trusted_connection=pick_bool("TrustedConnection", "trustedConnection", "trusted_connection", default=True),
                    encrypt=pick_bool("Encrypt", "encrypt", default=False),
                    trust_server_certificate=pick_bool("TrustServerCertificate", "trustServerCertificate", "trust_server_certificate", default=True),
                )
            except Exception as e:
                print(f"[CONFIG] Failed to load {path}: {e}")
                continue

    print(f"[CONFIG] WARNING: No database.json found, using defaults. CWD={Path.cwd()}")
    return DatabaseSettings()


# Global settings instance
settings = Settings()

# Try to load external database config
try:
    settings.db = load_database_config()
except Exception:
    pass
