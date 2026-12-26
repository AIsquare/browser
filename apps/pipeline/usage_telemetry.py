"""Best-effort PostgreSQL usage event persistence."""
from __future__ import annotations

import json
import logging
import uuid
from typing import Any

from db import connect

logger = logging.getLogger(__name__)

USAGE_EVENTS_DDL = """
CREATE TABLE IF NOT EXISTS usage_events (
  event_id TEXT PRIMARY KEY,
  job_id TEXT,
  stage TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  tts_chars INTEGER DEFAULT 0,
  audio_duration_sec DOUBLE PRECISION DEFAULT 0,
  retry_count INTEGER DEFAULT 0,
  duration_ms INTEGER DEFAULT 0,
  cache_hit BOOLEAN DEFAULT FALSE,
  status TEXT NOT NULL,
  metadata_json JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
)
"""


def ensure_usage_events_table(connection: Any) -> None:
    """Create the telemetry table if it does not exist yet."""
    connection.execute(USAGE_EVENTS_DDL)


def record_usage_event(
    *,
    stage: str,
    provider: str,
    model: str,
    status: str,
    job_id: str | None = None,
    input_tokens: int = 0,
    output_tokens: int = 0,
    tts_chars: int = 0,
    audio_duration_sec: float = 0,
    retry_count: int = 0,
    duration_ms: int = 0,
    cache_hit: bool = False,
    metadata: dict[str, Any] | None = None,
) -> None:
    """Persist telemetry without allowing logging failures to fail a request."""
    conn = None
    try:
        conn = connect()
        ensure_usage_events_table(conn)
        conn.execute(
            """
            INSERT INTO usage_events (
              event_id, job_id, stage, provider, model, input_tokens,
              output_tokens, tts_chars, audio_duration_sec, retry_count,
              duration_ms, cache_hit, status, metadata_json
            ) VALUES (
              %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb
            )
            """,
            (
                uuid.uuid4().hex,
                job_id,
                stage,
                provider,
                model,
                input_tokens,
                output_tokens,
                tts_chars,
                audio_duration_sec,
                retry_count,
                duration_ms,
                cache_hit,
                status,
                json.dumps(metadata) if metadata is not None else None,
            ),
        )
        conn.commit()
    except Exception:
        if conn is not None:
            try:
                conn.rollback()
            except Exception:
                logger.warning("Unable to roll back failed usage telemetry write")
        logger.warning("Unable to record usage telemetry event", exc_info=True)
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                logger.warning("Unable to close usage telemetry connection")
