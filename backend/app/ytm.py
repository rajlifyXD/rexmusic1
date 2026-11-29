"""Thin wrapper around ytmusicapi (unofficial). Normalises results into small JSON shapes."""
"""Thin wrapper around ytmusicapi with bounded process-local catalogue caching.

Only public catalogue responses are cached. Account data remains in Supabase,
and cache entries are disposable: a restart simply causes a fresh upstream read.
"""
from urllib.parse import quote
from collections import OrderedDict
from copy import deepcopy
from hashlib import sha256
import json
import threading
import time

from ytmusicapi import YTMusic

_raw_ytm = YTMusic()  # public, unauthenticated. Authenticated features are optional (see README).

# Short TTLs for volatile feeds/search; longer TTLs for relatively stable release
# and artist metadata. No user-specific library or auth response enters this cache.
_CACHE_TTLS = {
    "search": 120,
    "get_search_suggestions": 45,
    "get_home": 300,
    "get_charts": 900,
    "get_mood_categories": 1800,
    "get_mood_playlists": 900,
    "get_album": 3600,
    "get_artist": 1800,
    "get_artist_albums": 1800,
    "get_playlist": 600,
    "get_watch_playlist": 120,
    "get_song": 900,
}
_CACHE_MAX = 512
_catalog_cache = OrderedDict()
_catalog_inflight = {}
_catalog_lock = threading.RLock()


def _catalog_key(method, args, kwargs):
    encoded = json.dumps(
        [method, args, kwargs], sort_keys=True, separators=(",", ":"), default=str
    )
    return sha256(encoded.encode("utf-8")).hexdigest()


def _prune_catalog_cache(now):
    expired = [key for key, (expires, _) in _catalog_cache.items() if expires <= now]
    for key in expired:
        _catalog_cache.pop(key, None)
    while len(_catalog_cache) > _CACHE_MAX:
        _catalog_cache.popitem(last=False)


class _CachedYTMusic:
    """Transparent wrapper: same YTMusic methods, bounded TTL + single-flight."""

    def __getattr__(self, name):
        method = getattr(_raw_ytm, name)
        ttl = _CACHE_TTLS.get(name)
        if not callable(method) or ttl is None:
            return method

        def cached_call(*args, **kwargs):
            key = _catalog_key(name, args, kwargs)
            while True:
                now = time.monotonic()
                with _catalog_lock:
                    entry = _catalog_cache.get(key)
                    if entry and entry[0] > now:
                        _catalog_cache.move_to_end(key)
                        return deepcopy(entry[1])
                    if entry:
                        _catalog_cache.pop(key, None)
                    event = _catalog_inflight.get(key)
                    if event is None:
                        event = threading.Event()
                        _catalog_inflight[key] = event
                        leader = True
                    else:
                        leader = False

                if not leader:
                    event.wait(timeout=40)
                    continue

                try:
                    result = method(*args, **kwargs)
                    snapshot = deepcopy(result)
                    with _catalog_lock:
                        _catalog_cache[key] = (time.monotonic() + ttl, snapshot)
                        _catalog_cache.move_to_end(key)
                        _prune_catalog_cache(time.monotonic())
                    return deepcopy(snapshot)
                finally:
                    with _catalog_lock:
                        pending = _catalog_inflight.pop(key, None)
                        if pending:
                            pending.set()

        return cached_call


ytm = _CachedYTMusic()


def art(thumbs, size=544):
    if not thumbs:
        return ""
    url = thumbs[-1].get("url", "")
    if "=w" in url and "googleusercontent" in url:
        return url.split("=w")[0] + f"=w{size}-h{size}-l90-rj"
    return url


def _artist_entries(value):
    """Extract readable artist/text labels from common YT Music response shapes."""
    if value is None:
        return []
    if isinstance(value, str):
        text = value.strip()
        return [text] if text else []
    if isinstance(value, dict):
        # YTMusic has returned plain strings, text runs, and nested endpoint
        # objects for artist labels across different search/browse responses.
        for key in ("name", "artistName", "displayName", "artist", "title", "simpleText", "text", "label"):
            candidate = value.get(key)
            if isinstance(candidate, str) and candidate.strip():
                return [candidate.strip()]
            if isinstance(candidate, (dict, list, tuple)):
                nested_names = _artist_entries(candidate)
                if nested_names:
                    return nested_names
        for key in ("runs", "items", "artists", "results", "contents"):
            nested = value.get(key)
            if nested is not None:
                nested_names = _artist_entries(nested)
                if nested_names:
                    return nested_names
        return []
    if isinstance(value, (list, tuple)):
        result = []
        seen = set()
        for entry in value:
            for name in _artist_entries(entry):
                folded = name.casefold()
                if folded not in seen:
                    seen.add(folded)
                    result.append(name)
        return result
    return []


def names(artists):
    """Return readable artist names from any common YTMusic response shape."""
    return ", ".join(_artist_entries(artists))


def artist_id(artists):
    """Extract the first artist browse ID from list, object, or wrapper shapes."""
    if isinstance(artists, dict):
        for key in ("id", "browseId", "artistId", "channelId"):
            value = artists.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
        for key in ("items", "artists", "results", "contents"):
            nested = artists.get(key)
            if nested is not None:
                found = artist_id(nested)
                if found:
                    return found
    elif isinstance(artists, (list, tuple)):
        for artist in artists:
            found = artist_id(artist)
            if found:
                return found
    return None


def track(i, album_name="", album_art="", album_artist="", album_artist_id=None):
    album = i.get("album")
    # Preserve motion artwork only when a provider explicitly supplies a playable
    # animated asset. Standard YouTube Music thumbnails are still images.
    animated = i.get("animatedThumb") or i.get("animatedThumbnail") or i.get("motionArtwork")
    if isinstance(animated, list):
        animated = art(animated)
    elif isinstance(animated, dict):
        animated = animated.get("url") or animated.get("src") or ""
    # Some album tracklists omit per-track artist metadata because every track
    # inherits the album artist. Other response variants use `artist` instead
    # of `artists`, or wrap the list in an `items` object.
    artist_data = i.get("artists") or i.get("artist") or i.get("artistName") or i.get("author")
    resolved_artist = names(artist_data) or names(album_artist)
    resolved_artist_id = artist_id(i.get("artists")) or artist_id(i.get("artist")) or album_artist_id
    return {
        "type": "song",
        "videoId": i.get("videoId"),
        "title": i.get("title", ""),
        "artist": resolved_artist,
        "artistId": resolved_artist_id,
        "album": (album.get("name") if isinstance(album, dict) else album) or album_name,
        "albumId": album.get("id") if isinstance(album, dict) else None,
        "duration": int(i.get("duration_seconds") or 0),
        "thumb": art(i.get("thumbnails") or i.get("thumbnail")) or album_art,
        **({"animatedThumb": animated} if isinstance(animated, str) and animated.startswith(("http://", "https://")) else {}),
    }


def item(i):
    """Classify a search/home item and preserve artist labels/IDs defensively."""
    if not isinstance(i, dict):
        return None
    rt = str(i.get("resultType") or "").strip().casefold()
    browse_id = i.get("browseId") or i.get("channelId") or i.get("artistId")

    # This is a music app: do not mix arbitrary YouTube video search results
    # into the catalogue. Home/radio results commonly omit resultType.
    if i.get("videoId") and rt in ("", "song"):
        return track(i)

    if rt == "album" or str(browse_id or "").startswith("MPRE"):
        album_id = browse_id or i.get("id")
        title = names(i.get("title")) or names(i.get("name")) or "Untitled album"
        return {"type": "album", "id": album_id, "title": title,
                "subtitle": names(i.get("artists")) or str(i.get("year") or ""),
                "thumb": art(i.get("thumbnails") or i.get("thumbnail"))}

    if rt == "artist" or str(browse_id or "").startswith("UC"):
        artist_name = (names(i.get("artist")) or names(i.get("artists"))
                       or names(i.get("artistName")) or names(i.get("name"))
                       or names(i.get("title")) or names(i))
        artist_browse_id = browse_id or i.get("id") or artist_id(i.get("artist")) or artist_id(i.get("artists"))
        if artist_browse_id:
            return {"type": "artist", "id": artist_browse_id,
                    "title": artist_name or "Unknown artist",
                    "subtitle": i.get("subscribers") or i.get("monthlyListeners") or "",
                    "thumb": art(i.get("thumbnails") or i.get("thumbnail"))}

    if rt == "playlist" or i.get("playlistId"):
        pid = i.get("playlistId") or i.get("browseId") or i.get("id")
        if pid:
            title = names(i.get("title")) or names(i.get("name")) or "Untitled playlist"
            return {"type": "playlist", "id": pid, "title": title,
                    "subtitle": names(i.get("author")) or names(i.get("description")),
                    "thumb": art(i.get("thumbnails") or i.get("thumbnail"))}
    return None



def items(lst):
    return [x for x in (item(i) for i in (lst or [])) if x and (x.get("videoId") or x.get("id"))]


def proxied(url):
    return f"/api/img?u={quote(url, safe='')}" if url else ""
