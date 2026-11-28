from dataclasses import dataclass
import asyncio
import hashlib
import json
import math
import os
import time

from dotenv import load_dotenv
from langfuse import get_client
from typesafe_sdk import AsyncTypeSafeClient, Score

load_dotenv()
langfuse = get_client()
MODEL = "jev-1.14.0"

JSONL_PATH = "articles_rlhf.jsonl"
TOPIC = "RLHF"

USER_INTENT = "I want to understand RLHF."

def load_articles_jsonl(path: str) -> list[dict]:
    articles = []
    scrape_failed = []

    with open(path, "r", encoding="utf-8") as f:
        for line_number, line in enumerate(f, start=1):
            if not line.strip():
                continue

            record = json.loads(line)
            status = record.get("status")
            text = (record.get("text") or "").strip()

            if status != "ok" or not text:
                scrape_failed.append({
                    "id": record.get("article_id", f"line_{line_number}"),
                    "title": record.get("title", "(untitled)"),
                    "error": record.get("error") or f"status={status}, empty text",
                })
                continue

            articles.append({
                "id": record.get("article_id", f"article_{line_number:03d}"),
                "title": record.get("title") or record.get("url") or "(untitled)",
                "text": text,
                "url": record.get("url"),
            })

    print(f"Loaded {len(articles)} scraped articles from {path}")
    if scrape_failed:
        print(f"Skipped {len(scrape_failed)} scrape-failed/empty records:")
        for item in scrape_failed:
            print(f"  - {item['id']} | {item['title']} | {item['error']}")

    if not articles:
        raise SystemExit(f"No usable articles found in {path}")

    return articles




# ============================================================
# 2. Structured Score criteria (domain-agnostic, no brand names)
# ============================================================
THEME_FIT_INSTRUCTIONS = (
    "How directly does `article` stay on the central theme of `topic` "
    "for a learner with `user_intent`?"
)

THEME_FIT_CRITERIA = [
    {
        "what": "Off-theme or unrelated subject",
        "signals": [
            "Only shares an incidental keyword with `topic`",
            "Belongs to a different domain or answers an unrelated question",
        ],
        "examples": [
            "An article on traffic-light city ordinances when learning physics of light",
            "An article on browser HTTP caching when learning LLM KV cache",
        ],
    },
    {
        "what": "Tangential drift into a different concept",
        "signals": [
            "Falls under the same broad discipline as `topic`, but focuses on a different phenomenon or problem than `user_intent`",
            "Would pull the learner off course from the central theme",
        ],
        "examples": [
            "Special relativity and spacetime dilation when an 8th grader wants to learn reflection and refraction of light",
            "General GPU cluster pricing when a learner wants to understand and build a KV cache",
        ],
    },
    {
        "what": "Partial or specialized theme fit",
        "signals": [
            "Clearly about `topic`, but zooms into a narrow specialization, downstream problem, or niche sub-area rather than the core concept requested in `user_intent`",
            "Useful as supplementary context, not as a primary foundation",
        ],
        "examples": [
            "Laser-interferometry optics when an 8th grader is learning basic light properties",
            "KV cache compression and distributed serving bottlenecks when the learner wants to understand and code a basic KV cache",
        ],
    },
    {
        "what": "Direct central theme match",
        "signals": [
            "Squarely teaches the core concepts, mechanisms, or skills requested in `topic` and `user_intent`",
            "Directly belongs in the main curated synthesis",
        ],
        "examples": [
            "An explanation of reflection, refraction, and mirrors for an 8th grader learning light",
            "A walkthrough explaining how KV cache works and how to implement it in code",
        ],
    },
]

CONCEPTUAL_LEAP_INSTRUCTIONS = (
    "Relative to the learner level and goal implied by `user_intent`, "
    "how big is the prerequisite jump required to understand `article`?"
)

CONCEPTUAL_LEAP_CRITERIA = [
    {
        "what": "Foundational entry point",
        "signals": [
            "Explains core ideas from first principles using intuition, visuals, or everyday analogies",
            "Assumes minimal prior background; ideal first read",
        ],
        "examples": [
            "An illustrated middle-school intro to how light travels in straight lines and bounces off mirrors",
            "A conceptual visual guide to why LLMs recompute attention without a KV cache",
        ],
    },
    {
        "what": "Right on target for `user_intent`",
        "signals": [
            "Matches the exact conceptual and practical depth requested by `user_intent`",
            "Introduces new terminology or implementation steps progressively without skipping prerequisites",
        ],
        "examples": [
            "An 8th-grade lesson covering refraction angles and lenses with worked examples",
            "A step-by-step tutorial on coding a KV cache from scratch",
        ],
    },
    {
        "what": "Stretch or next-level follow-up",
        "signals": [
            "Assumes the learner already grasps the core concept in `user_intent`",
            "Extends into deeper mechanics, edge cases, or applied trade-offs suitable right after the core readings",
        ],
        "examples": [
            "High-school Snell's law trigonometric calculations after learning basic refraction",
            "Comparing multi-query attention and grouped-query attention to shrink KV cache size",
        ],
    },
    {
        "what": "Too far ahead (prerequisite overload)",
        "signals": [
            "Assumes heavy unstated prerequisites such as advanced math, research-paper conventions, or production systems architecture",
            "Will confuse or overwhelm the learner if mixed into the core synthesis",
        ],
        "examples": [
            "Relativistic electrodynamics or Lorentz transformations for an 8th grader learning light",
            "A research paper on KV cache compression algorithms and distributed serving bottlenecks for someone still learning how KV cache works",
        ],
    },
]

QUESTIONS = {
    "theme_fit": Score(
        instructions=THEME_FIT_INSTRUCTIONS,
        criteria=THEME_FIT_CRITERIA,
    ),
    "conceptual_leap": Score(
        instructions=CONCEPTUAL_LEAP_INSTRUCTIONS,
        criteria=CONCEPTUAL_LEAP_CRITERIA,
    ),
}

# ============================================================
# 3. Cache keyed by (content, model, topic, intent, instructions, criteria)
# ============================================================
CACHE_DIR = ".cache/stage1"


def cache_key(article_text: str, topic: str, intent: str) -> str:
    h = hashlib.sha256()
    h.update(article_text.encode())
    h.update(MODEL.encode())
    h.update(topic.encode())
    h.update(intent.encode())
    h.update(json.dumps({
        "theme_instructions": THEME_FIT_INSTRUCTIONS,
        "theme_criteria": THEME_FIT_CRITERIA,
        "leap_instructions": CONCEPTUAL_LEAP_INSTRUCTIONS,
        "leap_criteria": CONCEPTUAL_LEAP_CRITERIA,
    }, sort_keys=True).encode())
    return h.hexdigest()


def _load_cache(path: str):
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    return None


def _save_cache(path: str, payload: dict):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f)


# Be conservative about dense code and math: estimate tokens as chars / 4,
# then add 30% for tokenization variance and the rubric/context wrapper.
STAGE1_MAX_TOKENS = 26_000
STAGE1_EXCERPT_TOKENS = 20_000
STAGE1_CHARS_PER_TOKEN = 4
STAGE1_TOKEN_SAFETY_FACTOR = 1.3
STAGE1_MAX_CHARS = math.floor(
    STAGE1_MAX_TOKENS * STAGE1_CHARS_PER_TOKEN / STAGE1_TOKEN_SAFETY_FACTOR
)
STAGE1_OMISSION_MARKER = "\n\n[... omitted for Stage 1 evaluation ...]\n\n"
STAGE1_EXCERPT_CHARS = (
    math.floor(
        STAGE1_EXCERPT_TOKENS
        * STAGE1_CHARS_PER_TOKEN
        / STAGE1_TOKEN_SAFETY_FACTOR
    )
    - 2 * len(STAGE1_OMISSION_MARKER)
)
STAGE1_HEAD_CHARS = int(STAGE1_EXCERPT_CHARS * 0.60)
STAGE1_MIDDLE_CHARS = int(STAGE1_EXCERPT_CHARS * 0.25)
STAGE1_TAIL_CHARS = STAGE1_EXCERPT_CHARS - STAGE1_HEAD_CHARS - STAGE1_MIDDLE_CHARS
STAGE1_CONCURRENCY = 10


def _stage1_text(text: str) -> str:
    if len(text) <= STAGE1_MAX_CHARS:
        return text

    tail_start = len(text) - STAGE1_TAIL_CHARS
    available_middle = tail_start - STAGE1_HEAD_CHARS - STAGE1_MIDDLE_CHARS
    middle_start = STAGE1_HEAD_CHARS + max(0, available_middle // 2)
    middle_end = middle_start + STAGE1_MIDDLE_CHARS
    return (
        text[:STAGE1_HEAD_CHARS]
        + STAGE1_OMISSION_MARKER
        + text[middle_start:middle_end]
        + STAGE1_OMISSION_MARKER
        + text[tail_start:]
    )


# ============================================================
# 4. Tagging
# ============================================================
@dataclass
class Tag:
    theme_fit_score: float
    theme_fit_probs: dict
    theme_fit_conf: float
    conceptual_leap_score: float
    conceptual_leap_probs: dict
    conceptual_leap_conf: float
    usage: dict
    from_cache: bool


def _resp_to_tag(resp: dict, from_cache: bool = False) -> Tag:
    tf = resp["scores"]["theme_fit"]
    cl = resp["scores"]["conceptual_leap"]
    return Tag(
        theme_fit_score=float(tf["score"]),
        theme_fit_probs={int(k): float(v) for k, v in tf["probabilities"].items()},
        theme_fit_conf=float(tf["confidence"]),
        conceptual_leap_score=float(cl["score"]),
        conceptual_leap_probs={int(k): float(v) for k, v in cl["probabilities"].items()},
        conceptual_leap_conf=float(cl["confidence"]),
        usage=resp.get("usage", {}),
        from_cache=from_cache,
    )


async def tag_article_async(
    client: AsyncTypeSafeClient,
    article: dict,
    topic: str,
    intent: str,
) -> Tag:
    article_text = _stage1_text(article["text"])
    key = cache_key(article_text, topic, intent)
    path = os.path.join(CACHE_DIR, f"{key}.json")

    cached = _load_cache(path)
    if cached is not None:
        return _resp_to_tag(cached, from_cache=True)

    resp = await client.system_one(
        state={
            "topic": topic,
            "user_intent": intent,
            "article": article_text,
        },
        questions=QUESTIONS,
    )

    payload = {
        "model": resp.model,
        "scores": {
            "theme_fit": {
                "score": resp.scores["theme_fit"].score,
                "probabilities": dict(resp.scores["theme_fit"].probabilities),
                "confidence": resp.scores["theme_fit"].confidence,
            },
            "conceptual_leap": {
                "score": resp.scores["conceptual_leap"].score,
                "probabilities": dict(resp.scores["conceptual_leap"].probabilities),
                "confidence": resp.scores["conceptual_leap"].confidence,
            },
        },
        "usage": {
            "input_tokens": resp.usage.input_tokens,
            "output_tokens": resp.usage.output_tokens,
        },
    }
    _save_cache(path, payload)
    return _resp_to_tag(payload)


async def tag_all(
    articles: list[dict],
    topic: str,
    intent: str,
) -> list[Tag | BaseException]:
    semaphore = asyncio.Semaphore(STAGE1_CONCURRENCY)
    async with AsyncTypeSafeClient(model=MODEL) as client:
        async def tag_one(article: dict):
            async with semaphore:
                return await tag_article_async(client, article, topic, intent)

        return await asyncio.gather(
            *(tag_one(article) for article in articles),
            return_exceptions=True,
        )


# ============================================================
# 5. Routing (REVIEW_SPLIT first, preserving proposed_decision)
# ============================================================
def _p(probs: dict, i: int) -> float:
    return float(probs.get(i, 0.0))


def _prob_vec(probs: dict, n_levels: int = 4) -> list[float]:
    return [round(_p(probs, i), 2) for i in range(n_levels)]


@dataclass
class Decision:
    decision: str
    proposed_decision: str | None
    review_reasons: list
    rationale: str


def _propose_bucket(tag: Tag) -> tuple[str, str]:
    drift_prob = _p(tag.theme_fit_probs, 0) + _p(tag.theme_fit_probs, 1)
    too_far_prob = _p(tag.conceptual_leap_probs, 3)

    if drift_prob >= 0.55:
        return "DROP_DRIFT", f"theme_fit P(0+1)={drift_prob:.2f} >= 0.55 -> off-theme/tangential"

    if too_far_prob >= 0.50:
        return "PARK_TOO_FAR", f"conceptual_leap P(3)={too_far_prob:.2f} >= 0.50 -> prerequisite overload"

    if (
        tag.theme_fit_score >= 2.2
        and tag.conceptual_leap_score <= 1.6
        and too_far_prob <= 0.20
    ):
        return (
            "KEEP_CORE",
            f"theme_fit={tag.theme_fit_score:.2f}>=2.2, "
            f"conceptual_leap={tag.conceptual_leap_score:.2f}<=1.6, "
            f"P(3)={too_far_prob:.2f}<=0.20",
        )

    if tag.theme_fit_score >= 1.8 and 1.6 < tag.conceptual_leap_score < 2.5:
        return (
            "KEEP_STRETCH",
            f"theme_fit={tag.theme_fit_score:.2f}>=1.8, "
            f"1.6 < conceptual_leap={tag.conceptual_leap_score:.2f} < 2.5",
        )

    return (
        "REVIEW_SPLIT",
        f"theme_fit={tag.theme_fit_score:.2f}, "
        f"conceptual_leap={tag.conceptual_leap_score:.2f} -> outside all buckets",
    )


def route(tag: Tag) -> Decision:
    proposed, rationale = _propose_bucket(tag)

    review_reasons = []
    if tag.theme_fit_conf < 0.45:
        review_reasons.append(f"theme_fit conf {tag.theme_fit_conf:.2f} < 0.45")
    if tag.conceptual_leap_conf < 0.45:
        review_reasons.append(f"conceptual_leap conf {tag.conceptual_leap_conf:.2f} < 0.45")

    # 1. Confidence gate ALWAYS runs first
    if review_reasons:
        return Decision(
            decision="REVIEW_SPLIT",
            proposed_decision=proposed,
            review_reasons=review_reasons,
            rationale=f"Low confidence (proposed: {proposed} | {rationale})",
        )

    if proposed == "REVIEW_SPLIT":
        return Decision(
            decision="REVIEW_SPLIT",
            proposed_decision=None,
            review_reasons=["no routing rule matched"],
            rationale=rationale,
        )

    return Decision(
        decision=proposed,
        proposed_decision=proposed,
        review_reasons=[],
        rationale=rationale,
    )


# ============================================================
# 6. Output
# ============================================================
DECISION_BADGE = {
    "KEEP_CORE":         "✅ CORE",
    "KEEP_STRETCH":      "🔼 STRETCH",
    "PARK_TOO_FAR":      "🅿️  PARK",
    "DROP_DRIFT":        "❌ DROP",
    "REVIEW_SPLIT":      "🔍 REVIEW",
    "EVALUATION_FAILED": "💥 FAILED",
}


def print_results(rows: list):
    order = {
        "KEEP_CORE": 0, "KEEP_STRETCH": 1, "PARK_TOO_FAR": 2,
        "DROP_DRIFT": 3, "REVIEW_SPLIT": 4, "EVALUATION_FAILED": 5,
    }
    rows = sorted(
        rows,
        key=lambda r: (
            order[r["decision"].decision],
            -(r["tag"].theme_fit_score if r["tag"] else -1.0),
        ),
    )

    print("\n" + "=" * 78)
    print("STAGE 1 — LEARNER-FIT GATE")
    print("=" * 78)
    for r in rows:
        d, t = r["decision"], r["tag"]
        badge = DECISION_BADGE[d.decision]
        cache = "  (cached)" if (t and t.from_cache) else ""
        print(f"\n{badge}  {r['title']}{cache}")
        if t is not None:
            print(
                f"  theme_fit        {t.theme_fit_score:.2f}  "
                f"(P={_prob_vec(t.theme_fit_probs)}, conf {t.theme_fit_conf:.2f})"
            )
            print(
                f"  conceptual_leap  {t.conceptual_leap_score:.2f}  "
                f"(P={_prob_vec(t.conceptual_leap_probs)}, conf {t.conceptual_leap_conf:.2f})"
            )
        print(f"  -> {d.rationale}")
        for reason in d.review_reasons:
            print(f"    ⚠️  {reason}")

    print("\n" + "-" * 78)
    kept = [r for r in rows if r["decision"].decision in ("KEEP_CORE", "KEEP_STRETCH")]
    failed = [r for r in rows if r["decision"].decision == "EVALUATION_FAILED"]

    if failed:
        print(f"⚠️  INCOMPLETE CURATION: {len(failed)}/{len(rows)} article(s) failed to evaluate.")

    print(f"Shortlist for Stage 2 ({len(kept)}/{len(rows)}):")
    for r in kept:
        print(f"  • {r['title']}  [{r['decision'].decision}]")

    evaluated = [r for r in rows if r["tag"] is not None]
    total_input = sum(r["tag"].usage.get("input_tokens", 0) for r in evaluated)
    total_output = sum(r["tag"].usage.get("output_tokens", 0) for r in evaluated)
    cached_count = sum(1 for r in evaluated if r["tag"].from_cache)
    print(
        f"\nTokens: {total_input:,} in / {total_output:,} out  "
        f"({cached_count}/{len(evaluated)} cached)"
    )


# ============================================================
# 7. Main (Concurrent)
# ============================================================
def main():
    if not USER_INTENT.strip():
        raise SystemExit("USER_INTENT cannot be empty.")

    articles = load_articles_jsonl(JSONL_PATH)

    with langfuse.start_as_current_observation(
        as_type="span",
        name="stage1-learner-fit-gate",
        input={
            "n_articles": len(articles),
            "topic": TOPIC,
            "intent": USER_INTENT,
            "model": MODEL,
            "input_jsonl": JSONL_PATH,
        },
    ) as root:
        print(
            f"Tagging {len(articles)} articles concurrently "
            f"(limit {STAGE1_CONCURRENCY})..."
        )
        t0 = time.time()
        rows = []

        outcomes = asyncio.run(tag_all(articles, TOPIC, USER_INTENT))
        for article, outcome in zip(articles, outcomes):
            if isinstance(outcome, BaseException):
                rows.append({
                    "id": article["id"],
                    "title": article["title"],
                    "tag": None,
                    "decision": Decision(
                        decision="EVALUATION_FAILED",
                        proposed_decision=None,
                        review_reasons=[f"exception: {type(outcome).__name__}"],
                        rationale=str(outcome),
                    ),
                })
                continue

            rows.append({
                "id": article["id"],
                "title": article["title"],
                "tag": outcome,
                "decision": route(outcome),
            })

        elapsed = time.time() - t0
        print(f"  done in {elapsed:.1f}s")
        print_results(rows)

        incomplete = any(
            r["decision"].decision == "EVALUATION_FAILED" for r in rows
        )
        root.update(output={
            "curation_complete": not incomplete,
            "results": [
                {
                    "id": r["id"],
                    "title": r["title"],
                    "decision": r["decision"].decision,
                    "proposed_decision": r["decision"].proposed_decision,
                    "review_reasons": r["decision"].review_reasons,
                    "rationale": r["decision"].rationale,
                    "theme_fit": (
                        {
                            "score": r["tag"].theme_fit_score,
                            "probs": _prob_vec(r["tag"].theme_fit_probs),
                            "conf": r["tag"].theme_fit_conf,
                        }
                        if r["tag"] else None
                    ),
                    "conceptual_leap": (
                        {
                            "score": r["tag"].conceptual_leap_score,
                            "probs": _prob_vec(r["tag"].conceptual_leap_probs),
                            "conf": r["tag"].conceptual_leap_conf,
                        }
                        if r["tag"] else None
                    ),
                    "from_cache": r["tag"].from_cache if r["tag"] else False,
                }
                for r in rows
            ],
            "elapsed_seconds": round(elapsed, 2),
        })

    langfuse.flush()


if __name__ == "__main__":
    main()