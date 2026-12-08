"""SQLite persistence (events, alarms, production records) and rotating serial debug logs."""

from __future__ import annotations

from collections import deque
import json
import logging
from logging.handlers import RotatingFileHandler
import os
from pathlib import Path
import sqlite3
import threading
import time
from typing import Any


class SerialLogBuffer:
    """Thread-safe rotating file logger + in-memory ring buffer for controller TX/RX lines."""

    def __init__(
        self,
        name: str,
        log_dir: Path,
        max_bytes: int = 1_048_576,
        backup_count: int = 5,
        ring_size: int = 400,
    ) -> None:
        self.name = name
        self.log_dir = Path(log_dir)
        self.log_dir.mkdir(parents=True, exist_ok=True)
        self._ring: deque[dict[str, Any]] = deque(maxlen=ring_size)
        self._lock = threading.Lock()

        self._logger = logging.getLogger(f"serial.{name}")
        self._logger.setLevel(logging.DEBUG)
        self._logger.propagate = False
        if not self._logger.handlers:
            handler = RotatingFileHandler(
                self.log_dir / f"{name}.log",
                maxBytes=max_bytes,
                backupCount=backup_count,
                encoding="utf-8",
            )
            handler.setFormatter(logging.Formatter("%(asctime)s %(message)s"))
            self._logger.addHandler(handler)

    def record(self, direction: str, line: str) -> None:
        entry = {"ts": time.time(), "dir": direction, "line": line}
        with self._lock:
            self._ring.append(entry)
        self._logger.debug("%s: %s", direction, line)

    def recent(self, limit: int = 150) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._ring)
        return items[-limit:]


class ProductionLogger:
    """Thread-safe SQLite logger for events, alarm history, production cycles, and image rotation."""

    def __init__(
        self,
        db_path: Path,
        images_dir: Path,
        max_events: int = 50_000,
        max_saved_images: int = 500,
    ) -> None:
        self.db_path = Path(db_path)
        self.images_dir = Path(images_dir)
        self.max_events = max_events
        self.max_saved_images = max_saved_images
        self._lock = threading.Lock()
        self._event_inserts = 0

        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.images_dir.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        with self._lock, self._conn:
            self._conn.executescript(
                """
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS events (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts REAL NOT NULL,
                    level TEXT NOT NULL,
                    source TEXT NOT NULL,
                    code TEXT NOT NULL,
                    message TEXT NOT NULL,
                    details_json TEXT
                );
                CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts DESC);

                CREATE TABLE IF NOT EXISTS alarm_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    alarm_id TEXT NOT NULL,
                    code TEXT NOT NULL,
                    level TEXT NOT NULL,
                    text TEXT NOT NULL,
                    suggested_action TEXT NOT NULL,
                    halts_sequence INTEGER NOT NULL,
                    ts REAL NOT NULL,
                    ack INTEGER NOT NULL DEFAULT 0,
                    ack_ts REAL,
                    cleared_ts REAL
                );
                CREATE INDEX IF NOT EXISTS idx_alarm_history_ts ON alarm_history(ts DESC);

                CREATE TABLE IF NOT EXISTS production (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts REAL NOT NULL,
                    cycle INTEGER NOT NULL,
                    batch_cycle INTEGER NOT NULL,
                    verdict TEXT NOT NULL,
                    cycle_time_s REAL NOT NULL,
                    checks_json TEXT NOT NULL,
                    image_path TEXT,
                    mode TEXT NOT NULL DEFAULT 'sim'
                );
                CREATE INDEX IF NOT EXISTS idx_production_ts ON production(ts DESC);
                """
            )
            cols = {r["name"] for r in self._conn.execute("PRAGMA table_info(production)").fetchall()}
            if "mode" not in cols:
                self._conn.execute("ALTER TABLE production ADD COLUMN mode TEXT NOT NULL DEFAULT 'sim'")
            self._conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_production_mode_ts ON production(mode, ts DESC)"
            )

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def log_event(
        self,
        level: str,
        source: str,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
    ) -> None:
        now = time.time()
        payload = json.dumps(details) if details else None
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO events (ts, level, source, code, message, details_json) VALUES (?, ?, ?, ?, ?, ?)",
                (now, level, source, code, message, payload),
            )
            self._event_inserts += 1
            if self.max_events > 0 and self._event_inserts % 100 == 0:
                self._conn.execute(
                    """
                    DELETE FROM events WHERE id < COALESCE(
                        (SELECT id FROM events ORDER BY id DESC LIMIT 1 OFFSET ?), 0
                    )
                    """,
                    (max(0, self.max_events - 1),),
                )

    def log_alarm_event(self, event_type: str, alarm_dict: dict[str, Any]) -> None:
        now = time.time()
        with self._lock, self._conn:
            if event_type == "RAISED":
                self._conn.execute(
                    """
                    INSERT INTO alarm_history
                        (alarm_id, code, level, text, suggested_action, halts_sequence, ts, ack)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        alarm_dict["id"],
                        alarm_dict["code"],
                        alarm_dict["level"],
                        alarm_dict["text"],
                        alarm_dict["suggested_action"],
                        1 if alarm_dict["halts_sequence"] else 0,
                        alarm_dict["ts"],
                        0,
                    ),
                )
            elif event_type == "ACK":
                self._conn.execute(
                    "UPDATE alarm_history SET ack = 1, ack_ts = ? WHERE alarm_id = ?",
                    (now, alarm_dict["id"]),
                )
            elif event_type == "CLEARED":
                self._conn.execute(
                    "UPDATE alarm_history SET cleared_ts = ? WHERE alarm_id = ?",
                    (now, alarm_dict["id"]),
                )

    def log_production(
        self,
        *,
        cycle: int,
        batch_cycle: int,
        verdict: str,
        cycle_time_s: float,
        checks: list[dict[str, Any]],
        image_path: str | None,
        mode: str = "sim",
    ) -> int:
        now = time.time()
        with self._lock, self._conn:
            cur = self._conn.execute(
                """
                INSERT INTO production
                    (ts, cycle, batch_cycle, verdict, cycle_time_s, checks_json, image_path, mode)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (now, cycle, batch_cycle, verdict, round(cycle_time_s, 3), json.dumps(checks), image_path, mode),
            )
            row_id = int(cur.lastrowid or 0)
        self.prune_old_images()
        return row_id

    def prune_old_images(self) -> None:
        if self.max_saved_images <= 0 or not self.images_dir.exists():
            return
        entries = [
            e for e in os.scandir(self.images_dir)
            if e.name.endswith(".jpg") and e.is_file()
        ]
        if len(entries) <= self.max_saved_images:
            return
        entries.sort(key=lambda e: e.stat().st_mtime, reverse=True)
        for stale in entries[self.max_saved_images :]:
            try:
                os.unlink(stale.path)
            except OSError:
                pass

    def get_events(self, limit: int = 200, level: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if level:
                rows = self._conn.execute(
                    "SELECT * FROM events WHERE level = ? ORDER BY id DESC LIMIT ?",
                    (level, limit),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM events ORDER BY id DESC LIMIT ?",
                    (limit,),
                ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            item["details"] = json.loads(item.pop("details_json")) if item.get("details_json") else None
            out.append(item)
        return out

    def get_alarm_history(
        self, limit: int = 200, level: str | None = None, code: str | None = None
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if level:
            clauses.append("level = ?")
            params.append(level)
        if code:
            clauses.append("code LIKE ?")
            params.append(f"%{code}%")
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM alarm_history {where} ORDER BY id DESC LIMIT ?",
                params,
            ).fetchall()
        return [dict(r) for r in rows]

    def get_production(
        self,
        limit: int = 100,
        *,
        mode: str | None = None,
        verdict: str | None = None,
        start_ts: float | None = None,
        end_ts: float | None = None,
    ) -> list[dict[str, Any]]:
        clauses: list[str] = []
        params: list[Any] = []
        if mode:
            clauses.append("mode = ?")
            params.append(mode)
        if verdict in ("PASS", "FAIL"):
            clauses.append("verdict = ?")
            params.append(verdict)
        if start_ts is not None:
            clauses.append("ts >= ?")
            params.append(start_ts)
        if end_ts is not None:
            clauses.append("ts <= ?")
            params.append(end_ts)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM production {where} ORDER BY id DESC LIMIT ?",
                params,
            ).fetchall()
        out = []
        for r in rows:
            item = dict(r)
            item["checks"] = json.loads(item.pop("checks_json"))
            out.append(item)
        return out

    def get_production_stats(
        self,
        *,
        mode: str | None = None,
        since_ts: float | None = None,
    ) -> dict[str, Any]:
        clauses: list[str] = []
        params: list[Any] = []
        if mode:
            clauses.append("mode = ?")
            params.append(mode)
        if since_ts is not None:
            clauses.append("ts >= ?")
            params.append(since_ts)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            row = self._conn.execute(
                f"""
                SELECT
                    COUNT(*) AS total,
                    SUM(CASE WHEN verdict = 'PASS' THEN 1 ELSE 0 END) AS accept,
                    SUM(CASE WHEN verdict != 'PASS' THEN 1 ELSE 0 END) AS reject,
                    AVG(cycle_time_s) AS avg_cycle_time_s
                FROM production
                {where}
                """,
                params,
            ).fetchone()
            last_row = self._conn.execute(
                f"SELECT cycle_time_s FROM production {where} ORDER BY id DESC LIMIT 1",
                params,
            ).fetchone()
        total = int(row["total"] or 0) if row else 0
        accept = int(row["accept"] or 0) if row else 0
        reject = int(row["reject"] or 0) if row else 0
        avg_ct = float(row["avg_cycle_time_s"] or 0.0) if row else 0.0
        last_ct = float(last_row["cycle_time_s"]) if last_row else 0.0
        return {
            "total": total,
            "accept": accept,
            "reject": reject,
            "avg_cycle_time_s": round(avg_ct, 2),
            "last_cycle_time_s": round(last_ct, 2),
        }

    def clear_sim_production(self) -> int:
        with self._lock, self._conn:
            cur = self._conn.execute("DELETE FROM production WHERE mode = 'sim'")
            return int(cur.rowcount or 0)
