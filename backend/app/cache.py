"""Small bounded, thread-safe TTL cache for public YouTube Music catalogue metadata.

Only deterministic provider metadata is cached. Authenticated Supabase data and
live audio responses are deliberately excluded. Failed provider calls are never
cached, and concurrent misses for the same key share one upstream request.
"""
from __future__ import annotations

import copy
import json
import threading
import time
from collections import OrderedDict

_TTLS = {
    "search": 120,
    "get_search_suggestions": 300,
    "get_home": 180,
    "get_charts": 300,
    "get_mood_categories": 3600,
    "get_mood_playlists": 600,
    "get_album": 3600,
    "get_artist": 1800,
    "get_artist_albums": 900,
    "get_playlist": 900,
    "get_watch_playlist": 180,
    "get_song": 600,
}
_MAX_ENTRIES = 1500
_cache: OrderedDict[str, tuple[float, object]] = OrderedDict()
_inflight: dict[str, threading.Event] = {}
_lock = threading.RLock()


def _key(fn, args, kwargs) -> str:
    identity = f"{getattr(fn, '__module__', '')}.{getattr(fn, '__qualname__', repr(fn))}"
    payload = json.dumps([args, kwargs], sort_keys=True, separators=(",", ":"), default=repr)
    return identity + ":" + payload


def cached_call(fn, *args, **kwargs):
    """Call a provider function with TTL/LRU caching and per-key request coalescing."""
    ttl = _TTLS.get(getattr(fn, "__name__", ""), 0)
    if ttl <= 0:
        return fn(*args, **kwargs)

    key = _key(fn, args, kwargs)
    while True:
        now = time.monotonic()
        with _lock:
            entry = _cache.get(key)
            if entry and entry[0] > now:
                _cache.move_to_end(key)
                return copy.deepcopy(entry[1])
            if entry:
                _cache.pop(key, None)

            event = _inflight.get(key)
            if event is None:
                event = threading.Event()
                _inflight[key] = event
                leader = True
            else:
                leader = False

        if not leader:
            event.wait(timeout=45)
            # Re-check the cache; if the leader failed, this caller may retry.
            continue

        try:
            value = fn(*args, **kwargs)
            stored = copy.deepcopy(value)
            with _lock:
                _cache[key] = (time.monotonic() + ttl, stored)
                _cache.move_to_end(key)
                while len(_cache) > _MAX_ENTRIES:
                    _cache.popitem(last=False)
            return value
        finally:
            with _lock:
                finished = _inflight.pop(key, None)
                if finished:
                    finished.set()
