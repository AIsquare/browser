"""
Pipeline API — internal service called by the Node.js frontend.

Endpoints:
  POST /triage          classify and cluster browser tab metadata
  POST /jobs             enqueue a pipeline job for a set of URLs
  GET  /jobs/{job_id}    status of a job
  POST /jobs/{job_id}/resume resume a job paused for user input
  GET  /articles/{id}    fetch a finished article
  GET  /health           liveness check

Not public-facing. Node is the gate. No auth here.
"""
from __future__ import annotations

import json
import os
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

from dotenv import load_dotenv
load_dotenv()

import redis
from fastapi import FastAPI, Header, HTTPException
from pydantic import AliasChoices, BaseModel, Field
from rq import Queue
from rq.exceptions import NoSuchJobError
from rq.job import Job

from db import connect, connect_signal
from podcast_routes import router as podcast_router
from triage import TriageTab, triage_tabs

def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


app = FastAPI(title="Pipeline API")
app.include_router(podcast_router)


redis_url = os.environ.get('REDIS_URL', 'redis://localhost:6379/0')
redis_conn = redis.from_url(
    redis_url,
    socket_timeout=30,
    socket_connect_timeout=30,
    protocol=2  # Required for the local Windows Redis zip
)
job_queue = Queue('default', connection=redis_conn)


# ----------------------------------------------------------------------
# Schemas
# ----------------------------------------------------------------------

class JobRequest(BaseModel):
    urls: list[str] = Field(..., min_length=1)
    search_query: str | None = None
    user_id: str = 'anonymous'
    session_id: str | None = None
    surface: str = 'web'
    intent: str = 'deep_dive'


class ResumeRequest(BaseModel):
    user_choice: str = Field(
        ...,
        min_length=1,
        validation_alias=AliasChoices('choice', 'user_choice'),
    )


class JobResponse(BaseModel):
    job_id: str
    status: str


class TriageRequest(BaseModel):
    tabs: list[TriageTab] = Field(default_factory=list)




# ----------------------------------------------------------------------
# Helpers
# ----------------------------------------------------------------------

def _canonical(url: str) -> tuple[str, str]:
    from dom_extract import canonicalize, sha16
    c = canonicalize(url)
    return c, sha16(c)


def _domain(url: str) -> str:
    return urlparse(url).netloc.lower().lstrip('www.')


def _record_selection_events(job_id: str, req: JobRequest) -> None:
    """Write one selection_events row per URL to the signal store."""
    conn = connect_signal()
    try:
        for url in req.urls:
            canonical_url, url_id = _canonical(url)
            conn.execute("""
              INSERT INTO selection_events
                (event_id, url_id, url, canonical_url, domain,
                 search_query, topic_id, user_id, session_id,
                 selected_at, surface, metadata_json)
              VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """, (
                uuid.uuid4().hex, url_id, url, canonical_url,
                _domain(canonical_url),
                req.search_query, job_id, req.user_id, req.session_id,
                utcnow(), req.surface,
                json.dumps({'job_id': job_id}),
            ))
        conn.commit()
    finally:
        conn.close()


# ----------------------------------------------------------------------
# Endpoints
# ----------------------------------------------------------------------

@app.post("/triage")
def triage(req: TriageRequest):
    try:
        return triage_tabs(req.tabs)
    except RuntimeError as error:
        status_code = 503 if "TOGETHER_API_KEY" in str(error) else 502
        raise HTTPException(status_code, str(error)) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@app.post("/jobs", response_model=JobResponse)
def create_job(
    req: JobRequest,
    x_together_api_key: str | None = Header(default=None, alias="X-Together-API-Key"),
    x_jev_api_key: str | None = Header(default=None, alias="X-Jev-API-Key"),
):
    if not x_together_api_key or not x_together_api_key.strip():
        raise HTTPException(401, "X-Together-API-Key header is required")
    if not x_jev_api_key or not x_jev_api_key.strip():
        raise HTTPException(401, "X-Jev-API-Key header is required")

    from credentials import delete_credentials, store_credentials
    try:
        cred_id = store_credentials(x_together_api_key, x_jev_api_key)
    except Exception:
        raise HTTPException(503, "Unable to securely store API credentials")

    job_id = uuid.uuid4().hex[:16]

    try:
        _record_selection_events(job_id, req)
    except Exception:
        delete_credentials(cred_id)
        raise HTTPException(500, "failed to record selection")

    try:
        from pipeline import run_topic_job
        rq_job = job_queue.enqueue(
            run_topic_job,
            kwargs={
                'urls': req.urls,
                'search_query': req.search_query,
                'user_id': req.user_id,
                'session_id': req.session_id,
                'surface': req.surface,
                'cred_id': cred_id,
            },
            job_id=job_id,
            job_timeout='30m',
            result_ttl=7 * 24 * 3600,
            failure_ttl=7 * 24 * 3600,
        )
    except Exception:
        delete_credentials(cred_id)
        raise HTTPException(500, "failed to enqueue pipeline job")

    return JobResponse(job_id=rq_job.id, status='queued')


@app.get("/jobs/{job_id}")
def get_job(job_id: str):
    try:
        job = Job.fetch(job_id, connection=redis_conn)
        resumed_job_id = job.meta.get('resumed_job_id')
        if resumed_job_id:
            job = Job.fetch(resumed_job_id, connection=redis_conn)
    except NoSuchJobError:
        raise HTTPException(404, "job not found")
    except redis.exceptions.RedisError as e:
        return {
            'job_id': job_id,
            'status': 'unknown',
            'progress': 0,
            'stage': None,
            'error': None,
            'article_id': None,
            'transient_error': str(e),
        }

    status = job.get_status()
    result = job.result or {}
    out = {
        'job_id': job_id,
        'status': status,
        'progress': job.meta.get('progress', 0),
        'stage': job.meta.get('stage'),
        'error': None,
        'article_id': None,
    }

    if status == 'finished' and result.get('status') in ('needs_input', 'needs_sources'):
        out['status'] = result['status']
        out['message'] = result.get('message')
        out['options'] = result.get('options', [])
        out['sources'] = result.get('sources', [])
        out['evidence'] = result.get('evidence', [])
        out['progress'] = 65
    elif status == 'finished' and result.get('status') == 'failed':
        out['status'] = 'failed'
        out['error'] = result.get('error', 'Pipeline job failed')
    elif status == 'finished':
        out['article_id'] = result.get('article_id')
        out['trace_id'] = result.get('trace_id')
        out['progress'] = 100
    elif status == 'failed':
        out['error'] = str(job.exc_info or 'unknown error')

    return out


@app.post("/jobs/{source_job_id}/resume", response_model=JobResponse)
def resume_job(source_job_id: str, req: ResumeRequest):
    try:
        source_job = Job.fetch(source_job_id, connection=redis_conn)
    except NoSuchJobError:
        raise HTTPException(404, "job not found")
    except redis.exceptions.RedisError as e:
        raise HTTPException(503, f"failed to retrieve paused job: {e}")

    resumed_job_id = source_job.meta.get('resumed_job_id')
    if resumed_job_id:
        return JobResponse(job_id=resumed_job_id, status='already_resumed')

    result = source_job.result or {}
    if source_job.get_status() != 'finished' or result.get('status') != 'needs_input':
        raise HTTPException(409, "job is not paused for user input")
    if req.user_choice not in result.get('options', []):
        raise HTTPException(400, "user_choice must match one of the offered options")

    pause_state_path = Path(f"jobs/{source_job_id}/pause_state.json")
    try:
        with pause_state_path.open('r', encoding='utf-8') as pause_file:
            pause_state = json.load(pause_file)
    except (OSError, json.JSONDecodeError):
        raise HTTPException(409, "paused job state is unavailable")

    cred_id = pause_state.get('cred_id')
    from credentials import get_credentials
    if not get_credentials(cred_id):
        raise HTTPException(
            410,
            "Session credentials expired—please re-enter your API keys.",
        )

    try:
        from pipeline import resume_topic_job
        rq_job = job_queue.enqueue(
            resume_topic_job,
            source_job_id,
            req.user_choice,
            job_id=uuid.uuid4().hex[:16],
            job_timeout='30m',
            result_ttl=7 * 24 * 3600,
            failure_ttl=7 * 24 * 3600,
        )
        source_job.meta['resumed_job_id'] = rq_job.id
        source_job.save_meta()
    except NoSuchJobError:
        raise HTTPException(404, "job not found")
    except redis.exceptions.RedisError as e:
        raise HTTPException(503, f"failed to link resumed job: {e}")
    except Exception as e:
        raise HTTPException(500, f"failed to enqueue resume: {e}")

    return JobResponse(job_id=rq_job.id, status='queued')


@app.get("/articles/{article_id}")
def get_article(article_id: str):
    conn = connect()
    try:
        row = conn.execute("""
          SELECT article_id, title, markdown, model, created_at
          FROM articles WHERE article_id = %s
        """, (article_id,)).fetchone()
    finally:
        conn.close()

    if not row:
        raise HTTPException(404, "article not found")

    return dict(row)


@app.get("/health")
def health():
    try:
        redis_conn.ping()
        redis_ok = True
    except Exception:
        redis_ok = False

    try:
        c = connect()
        c.execute("SELECT 1")
        c.close()
        db_ok = True
    except Exception:
        db_ok = False

    return {'ok': redis_ok and db_ok, 'redis': redis_ok, 'db': db_ok, 'time': utcnow()}