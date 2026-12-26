"""SQLite persistence layer for conversations, messages, settings, and profile."""

from __future__ import annotations

import re
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from backend.config import DB_PATH, DEFAULT_SETTINGS


def utc_now_iso() -> str:
    """Return current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


def make_title_from_text(text: str, max_length: int = 56) -> str:
    """Derive a clean, short conversation title from the first user message."""
    cleaned = re.sub(r"```[\s\S]*?```", " [code] ", text or "")
    cleaned = re.sub(r"[#*_`>~\[\]()]+", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return "New Chat"
    if len(cleaned) <= max_length:
        return cleaned
    trimmed = cleaned[: max_length - 1].rsplit(" ", 1)[0].strip()
    return f"{trimmed or cleaned[: max_length - 1]}…"


class ChatDatabase:
    """Thread-safe SQLite store for My AI Chatbot."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.db_path), timeout=15.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        conn.execute("PRAGMA journal_mode = WAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS conversations (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    model TEXT NOT NULL DEFAULT '',
                    provider TEXT NOT NULL DEFAULT 'ollama',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    conversation_id TEXT NOT NULL,
                    role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
                    content TEXT NOT NULL,
                    model TEXT NOT NULL DEFAULT '',
                    provider TEXT NOT NULL DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'done',
                    created_at TEXT NOT NULL,
                    FOREIGN KEY(conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_messages_conversation
                    ON messages(conversation_id, created_at);

                CREATE INDEX IF NOT EXISTS idx_conversations_updated
                    ON conversations(updated_at DESC);

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )
            for key, value in DEFAULT_SETTINGS.items():
                conn.execute(
                    "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                    (key, str(value)),
                )

    # ---------- Settings & Profile ----------

    def get_settings(self) -> Dict[str, str]:
        with self._lock, self._connect() as conn:
            rows = conn.execute("SELECT key, value FROM settings").fetchall()
        merged = dict(DEFAULT_SETTINGS)
        for row in rows:
            merged[row["key"]] = row["value"]
        return merged

    def update_settings(self, updates: Dict[str, Any]) -> Dict[str, str]:
        allowed_keys = set(DEFAULT_SETTINGS.keys())
        with self._lock, self._connect() as conn:
            for key, value in updates.items():
                if key in allowed_keys and value is not None:
                    conn.execute(
                        "INSERT INTO settings (key, value) VALUES (?, ?) "
                        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                        (key, str(value)),
                    )
        return self.get_settings()

    # ---------- Conversations ----------

    def list_conversations(self, search: str = "") -> List[Dict[str, Any]]:
        query = (search or "").strip()
        with self._lock, self._connect() as conn:
            if query:
                like = f"%{query}%"
                rows = conn.execute(
                    """
                    SELECT
                        c.id, c.title, c.model, c.provider, c.created_at, c.updated_at,
                        COUNT(m.id) AS message_count,
                        COALESCE(
                            (SELECT content FROM messages m2
                             WHERE m2.conversation_id = c.id
                             ORDER BY m2.created_at DESC, m2.rowid DESC LIMIT 1),
                            ''
                        ) AS last_message
                    FROM conversations c
                    LEFT JOIN messages m ON m.conversation_id = c.id
                    WHERE c.title LIKE ?
                       OR EXISTS (
                           SELECT 1 FROM messages ms
                           WHERE ms.conversation_id = c.id AND ms.content LIKE ?
                       )
                    GROUP BY c.id
                    ORDER BY c.updated_at DESC
                    """,
                    (like, like),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT
                        c.id, c.title, c.model, c.provider, c.created_at, c.updated_at,
                        COUNT(m.id) AS message_count,
                        COALESCE(
                            (SELECT content FROM messages m2
                             WHERE m2.conversation_id = c.id
                             ORDER BY m2.created_at DESC, m2.rowid DESC LIMIT 1),
                            ''
                        ) AS last_message
                    FROM conversations c
                    LEFT JOIN messages m ON m.conversation_id = c.id
                    GROUP BY c.id
                    ORDER BY c.updated_at DESC
                    """
                ).fetchall()

        results = []
        for row in rows:
            item = dict(row)
            preview = re.sub(r"\s+", " ", item.get("last_message") or "").strip()
            item["last_message"] = (preview[:110] + "…") if len(preview) > 110 else preview
            results.append(item)
        return results

    def create_conversation(
        self,
        title: str = "New Chat",
        model: str = "",
        provider: str = "ollama",
    ) -> Dict[str, Any]:
        cid = str(uuid.uuid4())
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO conversations (id, title, model, provider, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (cid, (title or "New Chat").strip()[:120], model, provider, now, now),
            )
        return {
            "id": cid,
            "title": (title or "New Chat").strip()[:120],
            "model": model,
            "provider": provider,
            "created_at": now,
            "updated_at": now,
            "message_count": 0,
            "last_message": "",
        }

    def get_conversation(self, conversation_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if not row:
                return None
            msgs = conn.execute(
                """
                SELECT id, conversation_id, role, content, model, provider, status, created_at
                FROM messages
                WHERE conversation_id = ?
                ORDER BY created_at ASC, rowid ASC
                """,
                (conversation_id,),
            ).fetchall()
        data = dict(row)
        data["messages"] = [dict(m) for m in msgs]
        return data

    def update_conversation(
        self,
        conversation_id: str,
        title: Optional[str] = None,
        model: Optional[str] = None,
        provider: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if not row:
                return None
            new_title = title.strip()[:120] if title is not None and title.strip() else row["title"]
            new_model = model if model is not None else row["model"]
            new_provider = provider if provider is not None else row["provider"]
            now = utc_now_iso()
            conn.execute(
                """
                UPDATE conversations
                SET title = ?, model = ?, provider = ?, updated_at = ?
                WHERE id = ?
                """,
                (new_title, new_model, new_provider, now, conversation_id),
            )
            updated = conn.execute(
                "SELECT * FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
        return dict(updated) if updated else None

    def delete_conversation(self, conversation_id: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM conversations WHERE id = ?",
                (conversation_id,),
            )
            return cur.rowcount > 0

    def delete_all_conversations(self) -> int:
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM conversations")
            return cur.rowcount

    def clear_conversation_messages(self, conversation_id: str) -> bool:
        with self._lock, self._connect() as conn:
            exists = conn.execute(
                "SELECT id FROM conversations WHERE id = ?",
                (conversation_id,),
            ).fetchone()
            if not exists:
                return False
            conn.execute("DELETE FROM messages WHERE conversation_id = ?", (conversation_id,))
            conn.execute(
                "UPDATE conversations SET title = 'New Chat', updated_at = ? WHERE id = ?",
                (utc_now_iso(), conversation_id),
            )
            return True

    # ---------- Messages ----------

    def add_message(
        self,
        conversation_id: str,
        role: str,
        content: str,
        model: str = "",
        provider: str = "",
        status: str = "done",
    ) -> Dict[str, Any]:
        mid = str(uuid.uuid4())
        now = utc_now_iso()
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO messages (id, conversation_id, role, content, model, provider, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (mid, conversation_id, role, content, model, provider, status, now),
            )
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (now, conversation_id),
            )
        return {
            "id": mid,
            "conversation_id": conversation_id,
            "role": role,
            "content": content,
            "model": model,
            "provider": provider,
            "status": status,
            "created_at": now,
        }

    def get_messages(self, conversation_id: str) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, conversation_id, role, content, model, provider, status, created_at
                FROM messages
                WHERE conversation_id = ?
                ORDER BY created_at ASC, rowid ASC
                """,
                (conversation_id,),
            ).fetchall()
        return [dict(r) for r in rows]

    def delete_last_assistant_message(self, conversation_id: str) -> bool:
        """Delete the most recent assistant message if it is the last turn in the conversation."""
        with self._lock, self._connect() as conn:
            last = conn.execute(
                """
                SELECT id, role FROM messages
                WHERE conversation_id = ?
                ORDER BY created_at DESC, rowid DESC
                LIMIT 1
                """,
                (conversation_id,),
            ).fetchone()
            if not last or last["role"] != "assistant":
                return False
            conn.execute("DELETE FROM messages WHERE id = ?", (last["id"],))
            conn.execute(
                "UPDATE conversations SET updated_at = ? WHERE id = ?",
                (utc_now_iso(), conversation_id),
            )
            return True
