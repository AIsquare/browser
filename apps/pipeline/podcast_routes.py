"""
Brick 2: FastAPI routes for passive episode playback (mount in api.py)
"""

import json
import os
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse
from livekit import api as lk_api
from pydantic import BaseModel
from dotenv import load_dotenv

from db import connect
from podcast_gen import generate_episode_from_text

load_dotenv()

router = APIRouter(prefix="/podcast", tags=["podcast"])

EPISODES_ROOT = Path("data/episodes")
PLAYER_HTML = Path(__file__).parent / "podcast_player.html"


@router.get("/player", response_class=HTMLResponse)
def get_player():
    if not PLAYER_HTML.exists():
        raise HTTPException(status_code=404, detail="podcast_player.html not found")
    return PLAYER_HTML.read_text(encoding="utf-8")


@router.get("/assets/jump_in.mp3")
def get_jump_in_audio():
    audio_path = EPISODES_ROOT / "jump_in.mp3"
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="jump_in.mp3 not found")
    return FileResponse(audio_path, media_type="audio/mpeg")


@router.get("/episodes/{episode_id}/manifest")
def get_manifest(episode_id: str, provider: str = "cartesia"):
    manifest_path = EPISODES_ROOT / episode_id / f"manifest_{provider}.json"
    if not manifest_path.exists():
        raise HTTPException(status_code=404, detail=f"Manifest not found: {manifest_path}")

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for seg in manifest["segments"]:
        filename = Path(seg["audio_file"]).name
        seg["audio_url"] = f"/podcast/episodes/{episode_id}/audio/{provider}/{filename}"
    return manifest


@router.get("/episodes/{episode_id}/audio/{provider}/{filename}")
def get_audio(episode_id: str, provider: str, filename: str):
    # Prevent path traversal
    safe_name = Path(filename).name
    audio_path = EPISODES_ROOT / episode_id / f"audio_{provider}" / safe_name
    if not audio_path.exists():
        raise HTTPException(status_code=404, detail="Audio segment not found")
    return FileResponse(audio_path, media_type="audio/mpeg")


@router.post("/episodes/{article_id}/generate")
def generate_episode(article_id: str, provider: str = "cartesia"):
    conn = connect()
    try:
        row = conn.execute(
            "SELECT markdown FROM articles WHERE article_id = %s",
            (article_id,),
        ).fetchone()
    finally:
        conn.close()

    if not row or not row["markdown"]:
        raise HTTPException(status_code=404, detail="Article not found in database")

    manifest = generate_episode_from_text(
        episode_id=article_id,
        article_text=row["markdown"],
        provider_name=provider,
    )
    for seg in manifest["segments"]:
        filename = Path(seg["audio_file"]).name
        seg["audio_url"] = f"/podcast/episodes/{article_id}/audio/{provider}/{filename}"
    return manifest


class LiveSessionRequest(BaseModel):
    segment_id: str = "seg_001"
    segment_summary: str = ""
    offset_ms: int = 0


@router.post("/episodes/{episode_id}/livekit-token")
async def create_livekit_token(episode_id: str, body: LiveSessionRequest):
    lk_url = os.getenv("LIVEKIT_URL")
    lk_key = os.getenv("LIVEKIT_API_KEY")
    lk_secret = os.getenv("LIVEKIT_API_SECRET")
    if not lk_url or not lk_key or not lk_secret:
        raise HTTPException(status_code=500, detail="Missing LiveKit env vars")

    room_name = f"podcast-{episode_id}-{int(time.time())}"
    metadata = json.dumps({
        "episode_id": episode_id,
        "segment_id": body.segment_id,
        "segment_summary": body.segment_summary,
        "offset_ms": body.offset_ms,
    })

    async with lk_api.LiveKitAPI(lk_url, lk_key, lk_secret) as lk:
        await lk.room.create_room(
            lk_api.CreateRoomRequest(name=room_name, metadata=metadata)
        )

    token = (
        lk_api.AccessToken(lk_key, lk_secret)
        .with_identity(f"listener-{int(time.time())}")
        .with_grants(lk_api.VideoGrants(room_join=True, room=room_name))
        .to_jwt()
    )
    return {"url": lk_url, "room": room_name, "token": token}
