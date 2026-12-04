"""Tiny in-memory WebSocket hub. For multiple server instances, swap for Redis pub/sub."""
import asyncio
from collections import defaultdict

from fastapi import WebSocket


class Hub:
    def __init__(self) -> None:
        self.rooms: dict[int, set[WebSocket]] = defaultdict(set)
        self.loop: asyncio.AbstractEventLoop | None = None

    async def connect(self, order_id: int, ws: WebSocket) -> None:
        await ws.accept()
        self.rooms[order_id].add(ws)

    def disconnect(self, order_id: int, ws: WebSocket) -> None:
        self.rooms[order_id].discard(ws)

    async def _broadcast(self, order_id: int, payload: dict) -> None:
        for ws in list(self.rooms.get(order_id, ())):
            try:
                await ws.send_json(payload)
            except Exception:
                self.rooms[order_id].discard(ws)

    def notify(self, order_id: int, payload: dict) -> None:
        """Safe to call from sync (threadpool) request handlers."""
        if self.loop and self.rooms.get(order_id):
            asyncio.run_coroutine_threadsafe(self._broadcast(order_id, payload), self.loop)


hub = Hub()
