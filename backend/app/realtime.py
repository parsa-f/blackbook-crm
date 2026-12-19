import asyncio
import time
from dataclasses import dataclass
from typing import Any, Iterable

from fastapi import WebSocket


@dataclass
class ActiveConnection:
    websocket: WebSocket
    user_id: int
    username: str
    role: str
    client_id: str
    connected_at: float


class RealtimeManager:
    def __init__(self) -> None:
        self._connections: list[ActiveConnection] = []
        self._lock = asyncio.Lock()

    async def connect(
        self,
        websocket: WebSocket,
        *,
        user_id: int,
        username: str,
        role: str,
        client_id: str,
    ) -> ActiveConnection:
        await websocket.accept()
        conn = ActiveConnection(
            websocket=websocket,
            user_id=user_id,
            username=username,
            role=role,
            client_id=client_id,
            connected_at=time.time(),
        )
        async with self._lock:
            self._connections.append(conn)
        return conn

    async def disconnect(self, conn: ActiveConnection | None) -> None:
        if not conn:
            return
        async with self._lock:
            self._connections = [c for c in self._connections if c is not conn]

    def get_online_user_ids(self) -> list[int]:
        return sorted({int(c.user_id) for c in self._connections})

    async def _dispatch(self, targets: list[ActiveConnection], message: dict[str, Any]) -> None:
        if not targets:
            return
        dead: list[ActiveConnection] = []
        for conn in targets:
            try:
                await asyncio.wait_for(conn.websocket.send_json(message), timeout=4.0)
            except Exception:
                dead.append(conn)

        if dead:
            dead_set = set(id(c) for c in dead)
            async with self._lock:
                self._connections = [c for c in self._connections if id(c) not in dead_set]

    async def broadcast(
        self,
        event_type: str,
        payload: dict[str, Any] | None = None,
        *,
        origin_client_id: str | None = None,
    ) -> None:
        message = {
            "type": event_type,
            "origin_client_id": origin_client_id or "",
            "ts": int(time.time() * 1000),
            **(payload or {}),
        }
        async with self._lock:
            snapshot = list(self._connections)
        await self._dispatch(snapshot, message)

    async def send_to_users(
        self,
        user_ids: Iterable[int],
        event_type: str,
        payload: dict[str, Any] | None = None,
        *,
        origin_client_id: str | None = None,
        exclude_client_id: str | None = None,
    ) -> None:
        uid_set = {int(uid) for uid in user_ids if uid is not None}
        if not uid_set:
            return
        message = {
            "type": event_type,
            "origin_client_id": origin_client_id or "",
            "ts": int(time.time() * 1000),
            **(payload or {}),
        }
        async with self._lock:
            targets = [
                c
                for c in self._connections
                if int(c.user_id) in uid_set
                and (not exclude_client_id or c.client_id != exclude_client_id)
            ]
        await self._dispatch(targets, message)

    @property
    def active_count(self) -> int:
        return len(self._connections)


realtime_manager = RealtimeManager()
