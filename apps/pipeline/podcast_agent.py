"""
Brick 3: On-Demand LiveKit Q&A Agent (Cartesia STT + Together LLM + Cartesia Sonic-3.6 TTS)

Test locally in terminal right now (mic + speaker, no frontend needed):
  python .\podcast_agent.py console

Run as live worker for browser/demo integration tomorrow:
  python .\podcast_agent.py dev
"""

import os

import certifi

os.environ["SSL_CERT_FILE"] = certifi.where()

import asyncio
import json
import logging
from pathlib import Path

from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, JobProcess, cli
from livekit.plugins import cartesia, openai, silero

load_dotenv()

logger = logging.getLogger(__name__)

EPISODES_ROOT = Path("data/episodes")
DEFAULT_EPISODE_ID = "kv_cache_01"
VOICE_MODEL = os.getenv("VOICE_MODEL", "Qwen/Qwen3.8-Flash")
HOST_A_VOICE_ID = os.environ["CARTESIA_HOST_A_VOICE_ID"]


def build_host_instructions(episode_id: str, cursor: dict) -> str:
    article_path = EPISODES_ROOT / episode_id / "article.txt"
    article_text = (
        article_path.read_text(encoding="utf-8")
        if article_path.exists()
        else "No article text found."
    )
    seg_id = cursor.get("segment_id", "intro")
    seg_summary = cursor.get("segment_summary", "the beginning of the episode")
    recent_dialogue = cursor.get("recent_dialogue", "")
    if not isinstance(recent_dialogue, str):
        recent_dialogue = ""

    return f"""You are Host A of an interactive technical research podcast.
The listener just paused the episode at segment `{seg_id}` (where you were discussing: {seg_summary}) to ask a live question.
Recent verbatim dialogue from the episode:
{recent_dialogue or "(not provided)"}

Voice style rules:
- Speak naturally for the ear, not the eye (no bullet points, no markdown, no URLs).
- Keep answers concise: 2 to 4 spoken sentences unless the listener asks for a deeper walkthrough.
- Ground every factual claim strictly in the article below. If something is not covered in the article, say so honestly.
- End your reply naturally so the listener can either ask a follow-up or tell you to resume the episode.

=== EPISODE ARTICLE (WARM CONTEXT) ===
{article_text}
"""


def prewarm(proc: JobProcess) -> None:
    proc.userdata["vad"] = silero.VAD.load()
    proc.userdata["llm"] = openai.LLM(
        model=VOICE_MODEL,
        base_url="https://api.together.xyz/v1",
        api_key=os.environ["TOGETHER_API_KEY"],
        extra_body={"chat_template_kwargs": {"enable_thinking": False}},
    )


server = AgentServer(setup_fnc=prewarm, num_idle_processes=1)


@server.rtc_session()
async def entrypoint(ctx: JobContext):
    await ctx.connect()

    # Parse episode cursor passed via room metadata (falls back to DEFAULT_EPISODE_ID in console mode)
    cursor = {}
    if ctx.room and ctx.room.metadata:
        try:
            cursor = json.loads(ctx.room.metadata)
        except json.JSONDecodeError:
            cursor = {}

    episode_id = cursor.get("episode_id", DEFAULT_EPISODE_ID)
    print(f"[Agent] Loaded episode_id={episode_id} | seg={cursor.get('segment_id')}")

    vad = ctx.proc.userdata["vad"]
    llm = ctx.proc.userdata["llm"]

    session = AgentSession(
        vad=vad,
        stt=cartesia.STT(model="ink-2", language="en"),
        llm=llm,
        tts=cartesia.TTS(
            model="sonic-3.6",
            voice=HOST_A_VOICE_ID,
            language="en",
        ),
    )

    @session.on("conversation_item_added")
    def _log_turn(event):
        item = getattr(event, "item", None)
        if item and getattr(item, "role", None) == "assistant":
            print(f"[Host A] {item.text_content}")

    agent = Agent(instructions=build_host_instructions(episode_id, cursor))
    await session.start(agent=agent, room=ctx.room)

    async def _interrupt_session():
        await session.interrupt()

    def _log_livekit_task_failure(task):
        if task.cancelled():
            return
        try:
            task.result()
        except Exception:
            logger.exception("Failed to apply LiveKit playback command")

    @ctx.room.on("data_received")
    def _on_data(packet):
        try:
            msg = json.loads(packet.data.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            logger.warning("Ignoring invalid LiveKit data packet: %s", error)
            return

        if not isinstance(msg, dict):
            return

        if msg.get("type") == "stop_speaking":
            task = asyncio.create_task(_interrupt_session())
            task.add_done_callback(_log_livekit_task_failure)
            return

        if msg.get("type") != "cursor_update":
            return

        recent = msg.get("recent_dialogue", "")
        segment_id = msg.get("segment_id", "unknown")
        segment_summary = msg.get("segment_summary", "")
        if not all(isinstance(value, str) for value in (recent, segment_id, segment_summary)):
            logger.warning("Ignoring cursor update with invalid playback fields")
            return

        cursor_update = {
            "segment_id": segment_id,
            "segment_summary": segment_summary,
            "recent_dialogue": recent,
        }
        task = asyncio.create_task(
            agent.update_instructions(build_host_instructions(episode_id, cursor_update))
        )
        task.add_done_callback(_log_livekit_task_failure)


if __name__ == "__main__":
    cli.run_app(server)