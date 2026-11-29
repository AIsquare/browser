"""
Brick 3: On-Demand LiveKit Q&A Agent (Cartesia STT + Together LLM + Cartesia Sonic-3.6 TTS)

Test locally in terminal right now (mic + speaker, no frontend needed):
  python .\podcast_agent.py console

Run as live worker for browser/demo integration tomorrow:
  python .\podcast_agent.py dev
"""

import json
import os
from pathlib import Path

from dotenv import load_dotenv
from livekit.agents import Agent, AgentServer, AgentSession, JobContext, cli
from livekit.plugins import cartesia, openai, silero

load_dotenv()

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

    return f"""You are Host A of an interactive technical research podcast.
The listener just paused the episode at segment `{seg_id}` (where you were discussing: {seg_summary}) to ask a live question.

Voice style rules:
- Speak naturally for the ear, not the eye (no bullet points, no markdown, no URLs).
- Keep answers concise: 2 to 4 spoken sentences unless the listener asks for a deeper walkthrough.
- Ground every factual claim strictly in the article below. If something is not covered in the article, say so honestly.
- End your reply naturally so the listener can either ask a follow-up or tell you to resume the episode.

=== EPISODE ARTICLE (WARM CONTEXT) ===
{article_text}
"""


server = AgentServer()


@server.rtc_session()
async def entrypoint(ctx: JobContext):
    # Parse episode cursor passed via room metadata (falls back to DEFAULT_EPISODE_ID in console mode)
    cursor = {}
    if ctx.room and ctx.room.metadata:
        try:
            cursor = json.loads(ctx.room.metadata)
        except json.JSONDecodeError:
            cursor = {}

    episode_id = cursor.get("episode_id", DEFAULT_EPISODE_ID)

    # LiveKit's openai plugin works directly with Together AI's OpenAI-compatible endpoint
    llm = openai.LLM(
        model=VOICE_MODEL,
        base_url="https://api.together.xyz/v1",
        api_key=os.environ["TOGETHER_API_KEY"],
        extra_body={"chat_template_kwargs": {"enable_thinking": False}},
    )

    session = AgentSession(
        vad=silero.VAD.load(),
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
    await session.say("Hey, jump right in—what's your question?")


if __name__ == "__main__":
    cli.run_app(server)