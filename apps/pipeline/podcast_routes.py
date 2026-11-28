"""
Brick 2: FastAPI routes for passive episode playback (mount in api.py)
"""

import json
from pathlib import Path
from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse

router = APIRouter(prefix="/podcast", tags=["podcast"])

EPISODES_ROOT = Path("data/episodes")
PLAYER_HTML = Path(__file__).parent / "podcast_player.html"


@router.get("/player", response_class=HTMLResponse)
def get_player():
    if not PLAYER_HTML.exists():
        raise HTTPException(status_code=404, detail="podcast_player.html not found")
    return PLAYER_HTML.read_text(encoding="utf-8")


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