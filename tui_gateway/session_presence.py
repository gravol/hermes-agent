"""``session.presence``: the app says which chat it is LOOKING at — no guessing.

Lease heuristics for "user is watching this session" always leaked: a turn lease
is acquired at turn START with a 300s TTL, renewed mid-turn, and RELEASED before
the final assistant message row is written, so a poller reading the lease after
turn end sees a stale expiry and pushes anyway (field-verified twice, 2026-11-30).
Presence is the direct signal: while a chat is on screen the app pings this verb
every ~15s over its existing gateway WS; the row simply expires 45s after the
last ping. Chat visible → row alive → watchers (hermes-ops turnwatch) stay
silent. App closed/killed/rebooted → heartbeats stop → pushes resume within 45s.

Storage is a tiny WAL-mode side DB (NOT state.db): the gateway owns state.db's
write path and presence is a high-frequency, low-value side channel — a separate
file keeps it off every state.db lock and makes the whole feature removable by
deleting one file. Readers (turnwatch) open it read-only with a short timeout.

Reversal: revert the server.py registration + delete this file; the table just
stops being written and turnwatch falls back to lease rules. Full map:
gravol/hermes-clone docs/PRESENCE_WATCHING_SYSTEM.md.
"""
from __future__ import annotations

import os
import sqlite3
import time

# A ping covers 3 heartbeat intervals plus slack; short enough that closing the
# app resumes pushes in well under a minute, long enough that one dropped
# heartbeat never opens a push hole.
PRESENCE_TTL_SEC = 45.0


def presence_db_path(hermes_home: str | os.PathLike) -> str:
    return os.path.join(str(hermes_home), "presence.db")


def touch_presence(db_path: str, session_id: str,
                   ttl: float = PRESENCE_TTL_SEC) -> float:
    """Record 'a client is looking at session_id right now'. Returns expires_at.

    Idempotent CREATE keeps deploys order-free (app can ship before the table
    exists). Opportunistic sweep of expired rows bounds the table to roughly
    the number of live viewers.
    """
    now = time.time()
    expires = now + ttl
    conn = sqlite3.connect(db_path, timeout=2.0)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute(
            "CREATE TABLE IF NOT EXISTS session_presence ("
            " session_id TEXT PRIMARY KEY, expires_at REAL NOT NULL)"
        )
        conn.execute(
            "INSERT INTO session_presence(session_id, expires_at) VALUES(?, ?) "
            "ON CONFLICT(session_id) DO UPDATE SET expires_at=excluded.expires_at",
            (session_id, expires),
        )
        conn.execute("DELETE FROM session_presence WHERE expires_at < ?", (now - 3600,))
        conn.commit()
    finally:
        conn.close()
    return expires
