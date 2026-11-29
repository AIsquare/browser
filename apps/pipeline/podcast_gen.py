"""
Brick 1: Offline 2-Host Podcast Generator (Together SDK + Cartesia/ElevenLabs A/B)

Run:
  python .\podcast_gen.py

To A/B test ElevenLabs on the exact same dialogue later:
  1. Change TTS_PROVIDER = "elevenlabs"
  2. Run `python .\podcast_gen.py` again (reuses script.json automatically)
"""

from abc import ABC, abstractmethod
import json
import os
from pathlib import Path
import time

from dotenv import load_dotenv
from langfuse import get_client
from together import Together

load_dotenv()
langfuse = get_client()

# ============================================================
# 1. Config — edit these and run `python .\podcast_gen.py`
# ============================================================
EPISODE_ID = "kv_cache_02"
TTS_PROVIDER = "cartesia"  # "cartesia" or "elevenlabs"
N_TURNS = 14
VOICE_MODEL = os.getenv("VOICE_MODEL", "meta-llama/Llama-3.3-70B-Instruct-Turbo")
EPISODES_ROOT = Path("data/episodes")

ARTICLE_TEXT = """
Synthesized Dossier • 11/24/2026

How the KV Cache Works: Building It from Scratch
KV caches are one of the most critical techniques for efficient inference in LLMs in production. In short, a KV cache stores intermediate key (K) and value (V) computations for reuse during inference (after training), which results in a substantial speed-up when generating text. As Sebastian Raschka explains, "This article explains how they work conceptually and in code with a from-scratch, human-readable implementation."
LLMs generate one word (or token) at a time. Imagine the LLM is generating some text: starting with the prompt "Time", the model generates the next token "flies." In the next step, the full sequence "Time flies" is reprocessed to generate the token "fast". When we implement an LLM text generation function, we typically only use the last generated token from each step.
!Figure 1: The diagram illustrates how an LLM generates text one token at a time.
Note that there is some redundancy in the generated LLM text outputs: the repeated context ("Time flies") must be reprocessed by the LLM at each generation step. This inefficiency becomes more clear if we zoom in on the attention mechanism itself. Each input token (e.g., "Time" and "flies") is projected using learned matrices W_k and W_v to obtain its corresponding key and value vectors. The matrices W are the weight matrices of the attention mechanism that transform these inputs into key, value, and query vectors.
!Figure 3: This figure illustrates how the LLM derives key (k) and value (v) vectors from token embeddings during attention computation.
Suppose the LLM generated the word "fast" so that the prompt for the next round becomes "Time flies fast". Since the LLM does not cache intermediate key/value states, it re-encodes the full sequence every time a new token (e.g., "fast") is generated. When generating the third token ("fast"), the model recomputes the same k(1)/v(1) and k(2)/v(2) vectors again, rather than reusing them. As we can see from comparing the figures, the keys and value vectors for the first two tokens are exactly the same, and it would be wasteful to recompute them in each next-token text generation round.
!Figure 4: This diagram shows how the LLM recomputes key and value vectors for previously seen tokens ("Time" and "flies") during each generation step.
Now, the idea of the KV cache is to implement a caching mechanism that stores the previously generated key and value vectors for reuse, which helps us to avoid these unnecessary recomputations. There are many ways to implement a KV cache, with the main idea being that we only compute the key and value tensors for the newly generated tokens in each generation step. Initially, the model computes and caches key and value vectors for the input tokens. For each new token generated, the model only computes key and value vectors for that specific token, and previously computed vectors are retrieved from the cache to avoid redundant computations. So, if we want to implement a KV cache in code, all we have to do is compute the keys and values as usual but then store them so that we can retrieve them in the next round. And that's basically it: the core store & retrieve mechanism of a KV cache.
The benefits here are that "Time" is computed once and reused twice, and "flies" is computed once and reused once. (It's a short text example for simplicity, but it should be intuitive to see that the longer the text, the more we get to reuse already computed keys and values, which increases the generation speed.) Without caching, the attention at step t must compare the new query with t previous keys, so the cumulative work scales quadratically, O(n²). With a cache, each key and value is computed once and then reused, reducing the total per-step complexity to linear, O(n).
To see this in practice, Raschka shares two self-contained Python scripts on GitHub that implement an LLM with and without KV cache from scratch: `gpt_ch04.py` (self-contained code from Chapters 3 and 4 of *Build a Large Language Model (From Scratch)*) and `gpt_with_kv_cache.py` (the same, but with the necessary changes to implement the KV cache). Running the small 124M parameter LLM to generate 200 new tokens given a 4-token prompt "Hello, I am", both implementations produce exactly the same text — which tells us the KV cache is implemented correctly, since it is easy to make indexing mistakes that can lead to divergent results. (The model generates "gibberish" in both cases because it hasn't been trained yet; the KV cache is only meant to be used during inference.)
On a Mac Mini with an M4 chip (CPU), the results show a ~5x speed-up with a small 124M parameter model and a short 200-token sequence length. On CPUs, the KV cache results in the most substantial speed-up, and compilation boosts that performance even further. Unfortunately, the speed advantages disappear on CUDA devices for this tiny model, as the device transfer and communication outweigh the benefits of a KV cache; on a GPU, the best performance is achieved with the regular compiled model, likely because the tensors are not pre-allocated on the GPU and the models are relatively small.
The implementation itself is straightforward: inside the `MultiHeadAttention` constructor, two buffers, `cache_k` and `cache_v`, hold concatenated keys and values across steps. After the cache is initialized via `if self.cache_k is None: ...`, the newly generated keys and values are appended via `self.cache_k = torch.cat(...)` and `self.cache_v = torch.cat(...)`. The forward method is extended to accept a `use_cache` argument; when set, `keys, values = self.cache_k, self.cache_v` retrieves the stored keys and values from the cache. The `GPTModel` class adds position tracking (`self.current_pos`), a simple counter that remembers how many tokens the model has already cached during an incremental generation session — new queries must line up directly after the keys and values already stored, otherwise every new step would start at position 0 again and the model would treat new tokens as if they overlapped earlier ones. When using the cache, we only feed the model the new token via `logits = model(next_idx, use_cache=True)`, then bump the counter so the next decoding call continues where we left off. One important caveat: we have to remember to reset both the key and value buffers between two separate text-generation calls. Otherwise, the queries of a new prompt will attend to stale keys left over from the previous sequence, which causes the model to rely on irrelevant context and produce incoherent output.
As sequence length increases, the benefits and downsides of a KV cache become more pronounced. Computational efficiency increases: with a cache, per-step complexity is linear, O(n). But memory usage increases linearly too: each new token appends to the KV cache, and for long sequences and larger LLMs the cumulative cache can consume a significant or even prohibitive amount of (GPU) memory. The downside of a KV cache is that it adds more complexity to the code, increases memory requirements, and can't be used during training. However, the inference speed-ups are often well worth the trade-offs in code complexity and memory when using LLMs in production.
The readability-oriented `torch.cat` approach has its own costs: continuously concatenating tensors leads to performance bottlenecks due to frequent memory allocation and reallocation. Rather than concatenating tensors repeatedly, we could pre-allocate a sufficiently large tensor based on the expected maximum sequence length and, during inference, simply write into slices of these pre-allocated tensors — this ensures consistent memory use and reduces overhead. To avoid blowing up GPU memory, we can also implement a sliding window approach with dynamic truncation, maintaining only the last `window_size` tokens in the cache. These optimizations are available in the `gpt_with_kv_cache_optimized.py` file. Note that with Llama 3 and Qwen3 supporting very large context sizes (131k and 41k tokens, respectively), pre-allocated tensors consume ~8 GB of additional memory, which is quite expensive.
KV Cache Compression and the Infrastructure Problem
The KV cache is what makes autoregressive inference affordable: each token's K and V are computed once and saved, and every later step reuses them instead of recomputing — O(n) work per step instead of O(n²). But nothing ever shrinks it: every generated token appends new K and V rows across all layers and heads. As the NVIDIA research blog puts it, "An entire field is devoted to compressing the KV cache so that long inference fits in GPU memory; most of it works in the lab, much less in real deployment."
The memory pressure is concrete. Consider serving a coding agent on a local GPU with a capable reasoning model: the agent picks up a simple task — read a handful of documents, write a weekly report — and crashes halfway through. Not because the task is hard, but because the GPU ran out of memory. Qwen3-32B with 4-bit quantized weights — a configuration people actually deploy — crashes with an out-of-memory error on a 24 GB GPU after roughly 24,000 generated tokens, short of the 32K-token traces reasoning models routinely produce on hard problems.
Compression is possible because attention is sparse: a small fraction of tokens collect the overwhelming majority of attention weight, and a token that never gets attended to could, in principle, be deleted from the cache without changing the model's outputs. The field launched in 2023 from this observation. Models devote a disproportionate share of attention weight to the very first tokens — "attention sinks," not semantically important but always present (StreamingLLM) — while roughly 20% of tokens collect 80% of the total weight, "heavy hitters" that tend to stay important over time (H2O; Scissorhands).
The standard recipe: always keep the sinks, always keep a sliding window of recent tokens, and keep a budget of heavy hitters from the middle. The recipe leaves its key question open: how does a method know which middle tokens are the heavy hitters? The answer that defines the largest category of compression methods is to read the model's own historical attention scores. Every decode step computes attention over the whole history anyway, and those scores are a running record of which cached tokens the model actually uses. H2O is the canonical example: it maintains, for every cached token, a cumulative sum of the attention that token has received across all decode steps so far, and after each step it evicts the lowest-scoring token to hold the cache at a fixed budget. SnapKV is the most influential refinement of the same idea: instead of accumulating scores continuously, it scores once — the most recent W tokens of the prompt form an "observation window," and the attention they pay to the full history decides, at the end of prefill, once and for all, which tokens stay. The category has many further variants on the same ingredients: Scissorhands and TOVA swap the decode-time scoring signal; PyramidKV and Ada-KV split the one-shot budget per layer and per head.
But these methods run into two walls. That shared requirement — observing attention scores — collides with production infrastructure in two ways. Methods that select tokens by observed attention hit the first: FlashAttention never exposes the scores they need. Methods that evict repeatedly during decode hit the second: eviction frees no GPU memory when the allocator works in whole blocks and the survivors stay scattered. In paged memory, a block can only be returned to the allocator once every slot in it is dead — eviction scores merely mark tokens, so the survivors must be physically consolidated until whole blocks actually empty out. A score by itself frees nothing. A method that cannot clear the second wall saves compute but not memory — the scarcer resource during long inference.
The way out starts from a different question. Instead of "which tokens received high attention recently?", ask: "does the geometry of the model's learned representation space predict that a token will be important?" The distinction changes what information a method needs at runtime — and therefore what infrastructure it requires. TriAttention is the method built on this question. Its answer to Problem 1 is to never need attention scores in the first place: it decides which KV entries to keep from the geometry of the model's learned representation space — no attention score is ever observed at runtime, so the records FlashAttention refuses to write are records the method never asks for. The mechanism rests on a stable geometric property of the model's learned Q/K vectors. Because RoPE — the rotation that encodes each token's position into its query vector — orients every query by its position, only the most recent queries, empirically about 25, reflect where the model is actually attending. The result is a method that reduces the physical memory footprint of the KV cache in production paged-attention deployment — and, because pre-RoPE geometry predicts a token's importance at any distance rather than through a ~25-query observation window, sustains accuracy at compression ratios where observation-window methods collapse.
TriAttention also clears the second wall by physically consolidating survivors into a dense prefix so that tail blocks are actually freed. It runs this consolidation roughly every 128 decoded tokens, and there are two ways to do it. The order-preserving repack slides every survivor forward so the cache stays in original token order: no extra position bookkeeping, and the changes to an inference engine like vLLM stay minimal. The hole-filling variant instead drops the newest survivors straight into the slots vacated by eviction: far less data movement per compaction, at the cost of a scrambled physical order that must then be tracked explicitly. Both variants live in the TriAttention codebase and remain maintained.
On competition math, where KV cache compression matters most, the accuracy gap between methods is large. All methods run at the same budget: for AIME 2024 and AIME 2025 the KV budget is 2,048 tokens — one-sixteenth of what a full 32K-token trace would otherwise cache; for MATH500 it is 512.
| Method | AIME 2024 | AIME 2025 | MATH 500 | |---|---|---|---| | Full Attention (no compression) | 57.1% | 40.8% | 69.6% | | SnapKV | 34.6% | 20.0% | 49.2% | | R-KV | 25.4% | 17.5% | 46.4% | | TriAttention | 42.1% | 32.9% | 56.0% |
At budget 2,048, TriAttention nearly doubles R-KV's AIME 2025 accuracy (32.9% vs. 17.5%). At a slightly larger budget of 3,072 tokens, it matches the full-attention baseline (40.8%) while delivering 2.5× higher throughput (563 vs. 223 tokens/second) and 10.7× KV memory reduction.
The memory pressure of long inference reappears in video generation — at larger scale. A video model's tokens are spatial patches rather than words, and an autoregressive generator caches KV entries for every frame produced so far, exactly the way an LLM caches past tokens; within seconds of 480p video, the cache outgrows the model's own weights. The video community has pursued the same two tracks as text — quantization and token eviction. On the quantization track, Quant VideoGen pushes the cache down to 2 bits per element. The enabler is a property specific to video: adjacent frames are nearly identical, so the cache is full of near-duplicate tokens; grouping those tokens and storing each one's small residual from its group average instead of full-precision K and V tensors makes the data quantization-friendly, and progressively refining and quantizing the residuals yields up to 7× memory compression — no retraining, and less than 4% latency overhead. LongLive 2.0 takes the same track to production scale, quantizing both weights and KV cache to NVFP4 (4-bit) on a 5B-parameter generator for 1.84× throughput at negligible quality cost. Storing the cache in 4 bits means every block must be dequantized before each attention step, and the naive approach launches one GPU kernel per block. Dequantization, however, is embarrassingly parallel in principle — every 4-bit value can be decoded independently of all the others — and the per-block loop hides that parallelism behind a queue of small sequential launches; the fused kernel instead issues one launch whose threads map one-to-one onto every packed pair of FP4 values across the whole cache window, presenting the entire workload to the GPU at once. In practice, this keeps the overall quantization/dequantization overhead below 2%.
On the eviction track, TriAttention's trigonometric scoring has been applied to LongLive, a real-time video generator built on Wan2.1-T2V-1.3B. Each KV entry corresponds to spatial patches from one frame, and the scoring decides which frames to evict — no attention scores observed, nothing for the serving stack to fight — cutting the cache by 50% with negligible quality drop.
From 2023 to 2025 the field's framing was: find the right heuristic for which tokens matter — heavy hitters, sinks plus recency, observation windows, redundancy. Both domains are converging on the same insight: good compression is not primarily about finding the right scoring heuristic. It is about understanding why a signal has the structure it has — and exploiting that structure at the kernel level. One open question remains: whether the pre-RoPE insight generalizes further — to model interpretability, to dynamic sparse attention, to other modalities — is an open problem worth exploring.
Sources
https://magazine.sebastianraschka.com/p/coding-the-kv-cache-in-llms
https://research.nvidia.com/labs/eai/blogs/kv-cache-compression-and-its-infra-problems/
"""


# ============================================================
# 2. Swappable TTS Provider Interface (A/B Ready)
# ============================================================
class TTSProvider(ABC):
    name: str
    model_id: str
    file_ext: str

    @abstractmethod
    def voice_for(self, speaker_id: str) -> str:
        ...

    @abstractmethod
    def synthesize(
        self,
        text: str,
        speaker_id: str,
        out_path: Path,
        emotion: str = "neutral",
    ) -> None:
        ...

    def close(self) -> None:
        pass


class CartesiaTTS(TTSProvider):
    name = "cartesia"
    model_id = "sonic-3.6"
    file_ext = "mp3"

    def __init__(self):
        from cartesia import Cartesia

        api_key = os.getenv("CARTESIA_API_KEY")
        if not api_key:
            raise SystemExit("Missing CARTESIA_API_KEY in .env")
        self.voices = {
            "host_a": os.getenv("CARTESIA_HOST_A_VOICE_ID", "ef191366-f52f-447a-a398-ed8c0f2943a1"),
            "host_b": os.getenv("CARTESIA_HOST_B_VOICE_ID", "86faee7e-bf54-4293-bd90-076138544609"),
        }
        if not all(self.voices.values()):
            raise SystemExit("Set CARTESIA_HOST_A_VOICE_ID and CARTESIA_HOST_B_VOICE_ID in .env")
        self._client = Cartesia(api_key=api_key)

    def voice_for(self, speaker_id: str) -> str:
        return self.voices[speaker_id]

    def synthesize(
        self,
        text: str,
        speaker_id: str,
        out_path: Path,
        emotion: str = "neutral",
    ) -> None:
        speed = 1.02 if speaker_id == "host_a" else 1.06
        response = self._client.tts.generate(
            model_id=self.model_id,
            transcript=text,
            voice=self.voice_for(speaker_id),
            locale="en",
            generation_config={"speed": speed, "emotion": emotion},
            output_format={
                "container": "mp3",
                "sample_rate": 44100,
                "bit_rate": 128000,
            },
        )
        response.write_to_file(out_path)

    def close(self) -> None:
        self._client.close()


class ElevenLabsTTS(TTSProvider):
    name = "elevenlabs"
    model_id = "eleven_flash_v2_5"
    file_ext = "mp3"

    def __init__(self):
        from elevenlabs.client import ElevenLabs

        api_key = os.getenv("ELEVENLABS_API_KEY")
        if not api_key:
            raise SystemExit("Missing ELEVENLABS_API_KEY in .env")
        self.voices = {
            "host_a": os.getenv("ELEVENLABS_HOST_A_VOICE_ID", ""),
            "host_b": os.getenv("ELEVENLABS_HOST_B_VOICE_ID", ""),
        }
        if not all(self.voices.values()):
            raise SystemExit("Set ELEVENLABS_HOST_A_VOICE_ID and ELEVENLABS_HOST_B_VOICE_ID in .env")
        self._client = ElevenLabs(api_key=api_key)

    def voice_for(self, speaker_id: str) -> str:
        return self.voices[speaker_id]

    def synthesize(
        self,
        text: str,
        speaker_id: str,
        out_path: Path,
        emotion: str = "neutral",
    ) -> None:
        audio_iter = self._client.text_to_speech.convert(
            voice_id=self.voice_for(speaker_id),
            model_id=self.model_id,
            text=text,
            output_format="mp3_44100_128",
        )
        with open(out_path, "wb") as f:
            for chunk in audio_iter:
                f.write(chunk)


def get_tts_provider(name: str) -> TTSProvider:
    if name == "cartesia":
        return CartesiaTTS()
    if name == "elevenlabs":
        return ElevenLabsTTS()
    raise SystemExit(f"Unsupported TTS_PROVIDER: {name}")


# ============================================================
# 3. Dialogue Planner (Together SDK -> Structured 5-12s Segments)
# ============================================================

DIALOGUE_SYSTEM_PROMPT = """You are an expert podcast producer transforming a technical research article into a natural, engaging two-host audio discussion.

HOST PERSONALITIES
- host_a: A clear, confident explainer who guides the discussion and makes complex concepts understandable.
- host_b: A curious, sharp co-host who asks meaningful questions, offers intuitive analogies, and challenges unclear assumptions.

OBJECTIVE
Create a podcast discussion that helps a listener understand the article's central ideas, methodology, important findings, limitations, and implications.

RULES
1. Write conversational spoken English. No markdown, bullet lists, URLs, or written-out section headings.
2. Each segment should contain approximately 15–35 words, suitable for 5–12 seconds of speech.
3. Make the conversation feel natural. Hosts should respond to each other's points rather than simply taking turns delivering summaries.
4. Alternate speakers naturally. Both hosts should contribute meaningfully.
5. Follow the article's logical structure, moving from the central problem to the approach, findings, and conclusions where applicable.
6. Prioritize the article's most important ideas. Do not give every section equal attention.
7. Explain technical concepts clearly while preserving their actual meaning.
8. Use analogies only when they accurately clarify the concept. Do not introduce analogies as factual claims about the article.
9. Ground factual claims strictly in the provided article. Do not invent experiments, results, statistics, citations, or conclusions.
10. Clearly distinguish the authors' findings from interpretations or implications.
11. Do not repeat the same explanation unnecessarily. Each segment should advance the discussion.
12. Keep the discussion focused on the article. Avoid generic podcast introductions, filler, exaggerated reactions, and unsupported opinions.
13. Each segment_summary must briefly describe the information covered in that segment. It will be used later for playback context and article-grounded questions.
14. Use sequential segment IDs beginning with seg_001.
15. Use only host_a and host_b as speaker_id values.
16. Return ONLY valid JSON matching this exact structure:

{
  "title": "Short, engaging episode title",
  "segments": [
    {
      "segment_id": "seg_001",
      "speaker_id": "host_a",
      "article_section_id": "intro",
      "dialogue_text": "Spoken dialogue for this segment.",
      "segment_summary": "Brief summary of the information covered."
    }
  ]
}

The segments array must contain the requested number of segments.
Do not include markdown fences or any text outside the JSON object.
"""



def generate_or_load_script(episode_dir: Path, episode_id: str, article_text: str, n_turns: int) -> dict:
    script_path = episode_dir / "script.json"
    if script_path.exists():
        print(f"Reusing existing script: {script_path}")
        return json.loads(script_path.read_text(encoding="utf-8"))

    if not os.getenv("TOGETHER_API_KEY"):
        raise SystemExit("Missing TOGETHER_API_KEY in .env")

    client = Together()
    print(f"Generating ~{n_turns}-turn dialogue via Together ({VOICE_MODEL})...")

    resp = client.chat.completions.create(
        model=VOICE_MODEL,
        temperature=0.6,
        response_format={"type": "json_object"},
        messages=[
            {"role": "system", "content": DIALOGUE_SYSTEM_PROMPT},
            {
                "role": "user",
                "content": (
                    f"Create an engaging {n_turns}-segment two-host podcast discussion "
                    f"covering the key ideas of this article:\n\n{article_text}"
                ),
            },
        ],
    )

    script = json.loads(resp.choices[0].message.content)
    segments = script["segments"]
    for i, seg in enumerate(segments):
        seg["segment_id"] = f"seg_{i + 1:03d}"
        seg["episode_id"] = episode_id
        seg["article_version"] = "v1"
        seg["next_segment_id"] = f"seg_{i + 2:03d}" if i + 1 < len(segments) else None

    episode_dir.mkdir(parents=True, exist_ok=True)
    script_path.write_text(json.dumps(script, indent=2), encoding="utf-8")
    print(f"Saved script ({len(segments)} segments) -> {script_path}")
    return script


# ============================================================
# 4. Build Episode Audio + Manifest
# ============================================================
def generate_episode_from_text(
    episode_id: str,
    article_text: str,
    provider_name: str = "cartesia",
    n_turns: int = 12,
) -> dict:
    episode_dir = EPISODES_ROOT / episode_id
    manifest_path = episode_dir / f"manifest_{provider_name}.json"
    if manifest_path.exists():
        return json.loads(manifest_path.read_text(encoding="utf-8"))

    audio_dir = episode_dir / f"audio_{provider_name}"
    audio_dir.mkdir(parents=True, exist_ok=True)
    normalized_text = article_text.strip()
    (episode_dir / "article.txt").write_text(normalized_text, encoding="utf-8")

    script = generate_or_load_script(episode_dir, episode_id, normalized_text, n_turns)
    tts = get_tts_provider(provider_name)
    manifest_segments = []
    total_chars = 0
    total_tts_ms = 0.0

    try:
        for seg in script["segments"]:
            filename = f"{seg['segment_id']}.{tts.file_ext}"
            out_path = audio_dir / filename
            text = seg["dialogue_text"]
            char_count = len(text)
            total_chars += char_count

            t0 = time.perf_counter()
            tts.synthesize(
                text=text,
                speaker_id=seg["speaker_id"],
                out_path=out_path,
                emotion=seg.get("emotion", "neutral"),
            )
            gen_ms = round((time.perf_counter() - t0) * 1000, 1)
            total_tts_ms += gen_ms
            print(
                f"  [{seg['segment_id']}] {seg['speaker_id']} "
                f"({char_count} chars, {gen_ms} ms) -> {out_path.name}"
            )
            manifest_segments.append({
                **seg,
                "audio_file": f"audio_{provider_name}/{filename}",
                "tts_provider": tts.name,
                "tts_model": tts.model_id,
                "voice_id": tts.voice_for(seg["speaker_id"]),
                "char_count": char_count,
                "gen_ms": gen_ms,
            })
    finally:
        tts.close()

    manifest = {
        "episode_id": episode_id,
        "article_version": "v1",
        "title": script.get("title", episode_id),
        "tts_provider": tts.name,
        "tts_model": tts.model_id,
        "total_segments": len(manifest_segments),
        "total_chars": total_chars,
        "total_tts_ms": round(total_tts_ms, 1),
        "segments": manifest_segments,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main():
    article_text = ARTICLE_TEXT.strip()
    if "PASTE YOUR FINAL SYNTHESIZED ARTICLE" in article_text or not article_text:
        raise SystemExit("Paste your article text into ARTICLE_TEXT first.")

    with langfuse.start_as_current_observation(
        as_type="span",
        name="brick1-generate-episode",
        input={"episode_id": EPISODE_ID, "provider": TTS_PROVIDER, "n_turns": N_TURNS},
    ) as span:
        manifest = generate_episode_from_text(
            EPISODE_ID, article_text, TTS_PROVIDER, N_TURNS
        )
        manifest_path = EPISODES_ROOT / EPISODE_ID / f"manifest_{TTS_PROVIDER}.json"

        span.update(output={
            "manifest_path": str(manifest_path),
            "total_segments": manifest["total_segments"],
            "total_chars": manifest["total_chars"],
            "total_tts_ms": manifest["total_tts_ms"],
        })

        print(f"\nDone! Manifest -> {manifest_path}")
        print(
            f"Total chars: {manifest['total_chars']:,} | "
            f"Total TTS time: {manifest['total_tts_ms'] / 1000:.2f}s"
        )

    langfuse.flush()


if __name__ == "__main__":
    main()