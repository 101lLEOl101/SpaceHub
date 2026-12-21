"""Общая HTTP-сессия бота. Закрывается при остановке диспетчера."""
from contextlib import asynccontextmanager

import aiohttp

_TIMEOUT = aiohttp.ClientTimeout(total=8)
_session: aiohttp.ClientSession | None = None


def get_session() -> aiohttp.ClientSession:
    """Вернуть общую сессию (создать при первом вызове / если была закрыта)."""
    global _session
    if _session is None or _session.closed:
        _session = aiohttp.ClientSession(timeout=_TIMEOUT)
    return _session


@asynccontextmanager
async def session_cm():
    """`async with session_cm() as session:` — отдаёт общую сессию и НЕ закрывает
    её на выходе (в отличие от `async with aiohttp.ClientSession()`). Удобно как
    drop-in замена, чтобы не дедентить вложенные блоки.
    """
    yield get_session()


async def close_session() -> None:
    """Закрыть общую сессию (на shutdown бота)."""
    global _session
    if _session is not None and not _session.closed:
        await _session.close()
    _session = None
