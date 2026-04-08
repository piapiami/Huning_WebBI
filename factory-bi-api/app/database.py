"""Database connection management using aioodbc for async SQL Server access"""

import asyncio
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Any, Optional
import aioodbc
from loguru import logger

from app.config import settings

# 连接池配置常量
POOL_MIN_SIZE = 1
POOL_MAX_SIZE = 10
QUERY_TIMEOUT_SECONDS = 30  # 查询超时时间（秒）
POOL_RECYCLE_SECONDS = 3600  # 连接回收时间（1小时）


class Database:
    """Async database connection pool manager

    Features:
    - Connection pooling with configurable min/max size
    - Automatic connection recycling to prevent stale connections
    - Query timeout to prevent long-running queries from blocking
    - Proper resource cleanup in all methods
    - Thread-safe hot reload support
    """

    def __init__(self):
        self._pool: Optional[aioodbc.Pool] = None
        self._connection_string = settings.db.connection_string
        self._reload_lock = asyncio.Lock()  # 防止并发重载

    def _is_connection_error(self, ex: Exception) -> bool:
        """Detect recoverable connection errors for reconnect"""
        msg = str(ex).lower()
        error_signatures = [
            "imc06",
            "08s01",
            "08001",
            "connection is broken",
            "connection is closed",
            "communication link failure",
            "login timeout expired",
            "server is not found",
            "named pipes provider",
            "tcp provider",
            "network-related",
            "invalid connection",
        ]
        return any(sig in msg for sig in error_signatures)

    async def _reconnect(self) -> None:
        """Force reconnect to database"""
        try:
            await self.disconnect()
        except Exception:
            # Ignore disconnect failures; we'll try to connect anyway
            pass
        await self.connect()

    async def connect(self) -> None:
        """Initialize the connection pool"""
        if self._pool is not None:
            return

        try:
            logger.info(f"Connecting to database: {settings.db.server}/{settings.db.database}")
            self._pool = await aioodbc.create_pool(
                dsn=self._connection_string,
                minsize=POOL_MIN_SIZE,
                maxsize=POOL_MAX_SIZE,
                autocommit=True,
                # 连接池配置：确保连接被正确回收
                pool_recycle=POOL_RECYCLE_SECONDS,
            )
            logger.info(f"Database connection pool created successfully (min={POOL_MIN_SIZE}, max={POOL_MAX_SIZE})")
        except Exception as e:
            logger.error(f"Failed to create database connection pool: {e}")
            raise
    
    async def disconnect(self) -> None:
        """Close the connection pool"""
        if self._pool is not None:
            self._pool.close()
            await self._pool.wait_closed()
            self._pool = None
            logger.info("Database connection pool closed")
    
    @asynccontextmanager
    async def get_connection(self) -> AsyncGenerator[aioodbc.Connection, None]:
        """Get a connection from the pool

        Connection is automatically returned to the pool when context exits.
        Uses async context manager to ensure proper cleanup.
        """
        if self._pool is None:
            await self.connect()

        async with self._pool.acquire() as conn:
            yield conn

    async def execute(self, query: str, params: Optional[tuple] = None, timeout: int = QUERY_TIMEOUT_SECONDS, _retry: bool = False) -> int:
        """Execute a query without returning results, returns rows affected

        Args:
            query: SQL query to execute
            params: Optional query parameters
            timeout: Query timeout in seconds (default: QUERY_TIMEOUT_SECONDS)

        Returns:
            Number of rows affected
        """
        async with self.get_connection() as conn:
            async with conn.cursor() as cursor:
                try:
                    if params:
                        await asyncio.wait_for(cursor.execute(query, params), timeout=timeout)
                    else:
                        await asyncio.wait_for(cursor.execute(query), timeout=timeout)
                    return cursor.rowcount
                except asyncio.TimeoutError:
                    logger.error(f"Query timeout after {timeout}s: {query[:100]}...")
                    raise
                except Exception as ex:
                    if (not _retry) and self._is_connection_error(ex):
                        logger.warning(f"Database connection error detected, reconnecting... ({ex})")
                        await self._reconnect()
                        return await self.execute(query, params, timeout, _retry=True)
                    raise

    async def fetch_one(self, query: str, params: Optional[tuple] = None, timeout: int = QUERY_TIMEOUT_SECONDS, _retry: bool = False) -> Optional[dict]:
        """Fetch a single row as dictionary

        Args:
            query: SQL query to execute
            params: Optional query parameters
            timeout: Query timeout in seconds (default: QUERY_TIMEOUT_SECONDS)

        Returns:
            Dictionary of column:value pairs, or None if no row found
        """
        async with self.get_connection() as conn:
            async with conn.cursor() as cursor:
                try:
                    if params:
                        await asyncio.wait_for(cursor.execute(query, params), timeout=timeout)
                    else:
                        await asyncio.wait_for(cursor.execute(query), timeout=timeout)

                    row = await cursor.fetchone()
                    if row is None:
                        return None

                    columns = [column[0] for column in cursor.description]
                    return dict(zip(columns, row))
                except asyncio.TimeoutError:
                    logger.error(f"Query timeout after {timeout}s: {query[:100]}...")
                    raise
                except Exception as ex:
                    if (not _retry) and self._is_connection_error(ex):
                        logger.warning(f"Database connection error detected, reconnecting... ({ex})")
                        await self._reconnect()
                        return await self.fetch_one(query, params, timeout, _retry=True)
                    raise

    async def fetch_all(self, query: str, params: Optional[tuple] = None, timeout: int = QUERY_TIMEOUT_SECONDS, _retry: bool = False) -> list[dict]:
        """Fetch all rows as list of dictionaries

        Args:
            query: SQL query to execute
            params: Optional query parameters
            timeout: Query timeout in seconds (default: QUERY_TIMEOUT_SECONDS)

        Returns:
            List of dictionaries, each representing a row
        """
        async with self.get_connection() as conn:
            async with conn.cursor() as cursor:
                try:
                    if params:
                        await asyncio.wait_for(cursor.execute(query, params), timeout=timeout)
                    else:
                        await asyncio.wait_for(cursor.execute(query), timeout=timeout)

                    rows = await cursor.fetchall()
                    if not rows:
                        return []

                    columns = [column[0] for column in cursor.description]
                    return [dict(zip(columns, row)) for row in rows]
                except asyncio.TimeoutError:
                    logger.error(f"Query timeout after {timeout}s: {query[:100]}...")
                    raise
                except Exception as ex:
                    if (not _retry) and self._is_connection_error(ex):
                        logger.warning(f"Database connection error detected, reconnecting... ({ex})")
                        await self._reconnect()
                        return await self.fetch_all(query, params, timeout, _retry=True)
                    raise

    async def fetch_multiple(self, query: str, params: Optional[tuple] = None, timeout: int = QUERY_TIMEOUT_SECONDS, _retry: bool = False) -> list[list[dict]]:
        """Fetch multiple result sets (for queries with multiple SELECT statements)

        Args:
            query: SQL query to execute
            params: Optional query parameters
            timeout: Query timeout in seconds (default: QUERY_TIMEOUT_SECONDS)

        Returns:
            List of result sets, each containing list of row dictionaries
        """
        results = []
        async with self.get_connection() as conn:
            async with conn.cursor() as cursor:
                try:
                    if params:
                        await asyncio.wait_for(cursor.execute(query, params), timeout=timeout)
                    else:
                        await asyncio.wait_for(cursor.execute(query), timeout=timeout)

                    while True:
                        rows = await cursor.fetchall()
                        if cursor.description:
                            columns = [column[0] for column in cursor.description]
                            results.append([dict(zip(columns, row)) for row in rows])

                        if not await cursor.nextset():
                            break
                except asyncio.TimeoutError:
                    logger.error(f"Query timeout after {timeout}s: {query[:100]}...")
                    raise
                except Exception as ex:
                    if (not _retry) and self._is_connection_error(ex):
                        logger.warning(f"Database connection error detected, reconnecting... ({ex})")
                        await self._reconnect()
                        return await self.fetch_multiple(query, params, timeout, _retry=True)
                    raise

        return results


    async def reload_connection(self, new_connection_string: str) -> None:
        """Reload connection pool with a new connection string (hot reload)

        This method allows changing the database connection without restarting
        the application. It will:
        1. Acquire lock to prevent concurrent reloads
        2. Close the existing connection pool
        3. Update the connection string
        4. Create a new connection pool

        Args:
            new_connection_string: The new ODBC connection string to use

        Raises:
            Exception: If the new connection fails, the old connection is NOT restored
        """
        async with self._reload_lock:
            logger.info("Reloading database connection...")

            # Disconnect existing pool
            await self.disconnect()

            # Update connection string
            self._connection_string = new_connection_string

            # Reconnect with new string
            await self.connect()

            logger.info("Database connection reloaded successfully")


# Global database instance
db = Database()


async def get_db() -> Database:
    """Dependency for getting database instance"""
    return db


async def get_database() -> Database:
    """Alias for get_db for FastAPI dependency injection"""
    return db

