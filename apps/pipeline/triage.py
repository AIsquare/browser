"""Metadata-only browser tab triage; never evaluates learner depth."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import time
import uuid
from collections import Counter
from typing import Any, Literal

from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict

from usage_telemetry import record_usage_event

load_dotenv()

logger = logging.getLogger(__name__)
TRIAGE_MODEL = os.environ.get(
    "TRIAGE_MODEL",
    "zai-org/GLM-5.3-Flash",
)
BATCH_SIZE = 60
MAX_ATTEMPTS = 3
INTENT_BUCKETS = {
    "research",
    "reference_docs",
    "personal_entertainment",
    "shopping_misc",
    "app_utility",
}
SourceIntent = Literal[
    "research",
    "reference_docs",
    "personal_entertainment",
    "shopping_misc",
    "app_utility",
]


class TriageTab(BaseModel):
    model_config = ConfigDict(extra="ignore")

    tab_id: int | str
    window_id: int | str
    url: str
    normalized_url: str
    title: str = ""
    source_type: str
    pinned: bool = False
    active: bool = False


SYSTEM_PROMPT = """You organize browser tab metadata for a research collection.
Analyze metadata only: do not claim to have read page contents and do not infer
learner skill, depth, conceptual leaps, or any L1-L4 score.
Classify every tab as exactly one of research, reference_docs,
personal_entertainment, shopping_misc, app_utility. Preserve the supplied
source_type. Group only research/reference_docs tabs into concise topic
clusters; do not put leisure, cooking, movies, gaming, music, or social feeds
into research clusters. Identify semantic duplicate tabs only when the titles
and metadata indicate the same narrow tutorial, announcement, or specific
subject; provide a short metadata-based reason. Return one JSON object with:
tab_intents [{tab_id, intent}], clusters [{label, summary, tab_ids}],
duplicate_groups [{kind:"semantic", canonical_tab_id, tab_ids, reason}].
Do not return exact duplicate groups; those are computed from normalized URLs.
Use only tab IDs present in the input."""


def _build_client() -> Any:
    api_key = os.environ.get("TOGETHER_API_KEY")
    if not api_key or not api_key.strip():
        raise RuntimeError("TOGETHER_API_KEY is not configured on the backend")

    from together import Together

    return Together(api_key=api_key, timeout=60.0, max_retries=0)


def _response_content(response: Any) -> str:
    choices = getattr(response, "choices", None) or []
    message = getattr(choices[0], "message", None) if choices else None
    content = getattr(message, "content", None) if message is not None else None
    if not isinstance(content, str) or not content.strip():
        raise RuntimeError("Together triage response did not contain JSON content")
    return content


def _usage_value(response: Any, key: str) -> int:
    usage = getattr(response, "usage", None)
    value = getattr(usage, key, 0) if usage is not None else 0
    return value if isinstance(value, int) and value >= 0 else 0


def _parse_json_object(content: str) -> dict[str, Any]:
    text = content.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE)
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("Together triage response was not a JSON object")
        parsed = json.loads(text[start : end + 1])
    if not isinstance(parsed, dict):
        raise ValueError("Together triage response must be a JSON object")
    return parsed


def _id_key(tab_id: int | str) -> str:
    return str(tab_id)


def _fallback_intent(tab: TriageTab) -> SourceIntent:
    title = tab.title.lower()
    url = tab.url.lower()
    source_type = tab.source_type.lower()
    if source_type == "app_utility":
        return "app_utility"
    if any(
        word in f"{title} {url}"
        for word in (
            "recipe", "cooking", "movie", "film", "gaming", "gameplay",
            "music", "playlist", "social feed", "instagram", "tiktok",
        )
    ):
        return "personal_entertainment"
    if source_type in {"paper", "github_repo", "youtube"}:
        return "research"
    if any(word in title for word in ("documentation", "docs", "api reference")):
        return "reference_docs"
    return "research"


def _normalized_label(label: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", label.casefold()))


def _stable_cluster_id(label: str) -> str:
    digest = hashlib.sha256(_normalized_label(label).encode("utf-8")).hexdigest()
    return f"cluster-{digest[:12]}"


def _canonical_tab(tabs: list[TriageTab]) -> TriageTab:
    return next((tab for tab in tabs if tab.active), tabs[0])


class TriageBatchError(RuntimeError):
    def __init__(
        self,
        message: str,
        *,
        input_tokens: int,
        output_tokens: int,
        retry_count: int,
    ) -> None:
        super().__init__(message)
        self.input_tokens = input_tokens
        self.output_tokens = output_tokens
        self.retry_count = retry_count


def _exact_duplicate_groups(
    tabs: list[TriageTab],
) -> list[dict[str, Any]]:
    by_url: dict[str, list[TriageTab]] = {}
    for tab in tabs:
        by_url.setdefault(tab.normalized_url, []).append(tab)
    groups: list[dict[str, Any]] = []
    for normalized_url, matching_tabs in by_url.items():
        if normalized_url and len(matching_tabs) > 1:
            canonical = _canonical_tab(matching_tabs)
            groups.append(
                {
                    "group_id": f"exact-{hashlib.sha256(normalized_url.encode()).hexdigest()[:12]}",
                    "kind": "exact",
                    "canonical_tab_id": canonical.tab_id,
                    "tab_ids": [tab.tab_id for tab in matching_tabs],
                    "reason": "Identical normalized URL.",
                }
            )
    return groups


def _call_batch(client: Any, batch: list[TriageTab]) -> tuple[dict[str, Any], int, int, int]:
    from together import (
        AuthenticationError,
        BadRequestError,
        NotFoundError,
        PermissionDeniedError,
    )

    payload = [
        {
            "tab_id": tab.tab_id,
            "window_id": tab.window_id,
            "url": tab.url,
            "normalized_url": tab.normalized_url,
            "title": tab.title,
            "source_type": tab.source_type,
            "pinned": tab.pinned,
            "active": tab.active,
        }
        for tab in batch
    ]
    prompt = (
        "Triage this batch of browser tab metadata. Every tab must get one "
        "intent. Return JSON matching the requested structure.\n\n"
        + json.dumps({"tabs": payload}, ensure_ascii=False)
    )
    retries = 0
    input_tokens = 0
    output_tokens = 0
    for attempt in range(MAX_ATTEMPTS):
        response = None
        try:
            response = client.chat.completions.create(
                model=TRIAGE_MODEL,
                messages=[
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": prompt},
                ],
                temperature=0.1,
                max_tokens=8192,
                response_format={"type": "json_object"},
                reasoning_effort="low",
            )
            parsed = _parse_json_object(_response_content(response))
            input_tokens += _usage_value(response, "prompt_tokens")
            output_tokens += _usage_value(response, "completion_tokens")
            return (
                parsed,
                input_tokens,
                output_tokens,
                retries,
            )
        except (
            AuthenticationError,
            NotFoundError,
            BadRequestError,
            PermissionDeniedError,
        ) as error:
            if response is not None:
                input_tokens += _usage_value(response, "prompt_tokens")
                output_tokens += _usage_value(response, "completion_tokens")
            raise TriageBatchError(
                str(error),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                retry_count=retries,
            ) from error
        except Exception as error:
            if response is not None:
                input_tokens += _usage_value(response, "prompt_tokens")
                output_tokens += _usage_value(response, "completion_tokens")
            if attempt + 1 >= MAX_ATTEMPTS:
                raise TriageBatchError(
                    str(error),
                    input_tokens=input_tokens,
                    output_tokens=output_tokens,
                    retry_count=retries,
                ) from error
            retries += 1
            logger.warning("Metadata triage batch failed; retrying", exc_info=True)
    raise RuntimeError("Metadata triage attempts exhausted")


def triage_tabs(
    tabs: list[TriageTab | dict[str, Any]],
    *,
    client: Any | None = None,
    job_id: str | None = None,
) -> dict[str, Any]:
    """Classify and cluster metadata in batches of at most 60 tabs."""
    started = time.monotonic()
    event_status = "failed"
    input_tokens = 0
    output_tokens = 0
    retry_count = 0
    try:
        parsed_tabs = [
            item if isinstance(item, TriageTab) else TriageTab.model_validate(item)
            for item in tabs
        ]
        if len({_id_key(tab.tab_id) for tab in parsed_tabs}) != len(parsed_tabs):
            raise ValueError("tab_id values must be unique")

        model_client = client if client is not None else _build_client()
        batch_results: list[tuple[list[TriageTab], dict[str, Any]]] = []
        for offset in range(0, len(parsed_tabs), BATCH_SIZE):
            batch = parsed_tabs[offset : offset + BATCH_SIZE]
            try:
                result, prompt_tokens, completion_tokens, batch_retries = _call_batch(
                    model_client, batch
                )
            except TriageBatchError as error:
                input_tokens += error.input_tokens
                output_tokens += error.output_tokens
                retry_count += error.retry_count
                raise
            input_tokens += prompt_tokens
            output_tokens += completion_tokens
            retry_count += batch_retries
            batch_results.append((batch, result))

        all_intents: dict[str, SourceIntent] = {
            _id_key(tab.tab_id): _fallback_intent(tab) for tab in parsed_tabs
        }
        cluster_map: dict[str, dict[str, Any]] = {}
        tab_cluster_labels: dict[str, str] = {}
        semantic_candidates: list[dict[str, Any]] = []
        valid_ids = set(all_intents)

        for batch, result in batch_results:
            batch_ids = {_id_key(tab.tab_id) for tab in batch}
            intent_items = result.get("tab_intents", [])
            if isinstance(intent_items, list):
                for item in intent_items:
                    if not isinstance(item, dict):
                        continue
                    key = _id_key(item.get("tab_id", ""))
                    intent = item.get("intent")
                    if key in batch_ids and intent in INTENT_BUCKETS:
                        all_intents[key] = intent

            clusters = result.get("clusters", [])
            if isinstance(clusters, list):
                for cluster in clusters:
                    if not isinstance(cluster, dict):
                        continue
                    label = cluster.get("label")
                    raw_ids = cluster.get("tab_ids", [])
                    if not isinstance(label, str) or not label.strip() or not isinstance(raw_ids, list):
                        continue
                    normalized_label = _normalized_label(label)
                    member_ids: list[int | str] = []
                    for tab_id in raw_ids:
                        key = _id_key(tab_id)
                        if (
                            key in batch_ids
                            and all_intents[key] in {"research", "reference_docs"}
                            and tab_cluster_labels.get(key, normalized_label)
                            == normalized_label
                        ):
                            member_ids.append(tab_id)
                            tab_cluster_labels[key] = normalized_label
                    if not member_ids:
                        continue
                    entry = cluster_map.setdefault(
                        normalized_label,
                        {
                            "cluster_id": _stable_cluster_id(label),
                            "label": label.strip(),
                            "summary": "",
                            "tab_ids": [],
                        },
                    )
                    summary = cluster.get("summary")
                    if isinstance(summary, str) and summary.strip():
                        if not entry["summary"]:
                            entry["summary"] = summary.strip()
                    existing = {_id_key(item) for item in entry["tab_ids"]}
                    entry["tab_ids"].extend(
                        item for item in member_ids if _id_key(item) not in existing
                    )

            duplicate_groups = result.get("duplicate_groups", [])
            if isinstance(duplicate_groups, list):
                for duplicate in duplicate_groups:
                    if (
                        isinstance(duplicate, dict)
                        and duplicate.get("kind") == "semantic"
                        and isinstance(duplicate.get("tab_ids"), list)
                    ):
                        member_ids = [
                            tab_id
                            for tab_id in duplicate["tab_ids"]
                            if _id_key(tab_id) in batch_ids
                        ]
                        if len({_id_key(tab_id) for tab_id in member_ids}) > 1:
                            semantic_candidates.append(
                                {
                                    "canonical_tab_id": duplicate.get(
                                        "canonical_tab_id"
                                    ),
                                    "tab_ids": member_ids,
                                    "reason": str(duplicate.get("reason", ""))[:500],
                                }
                            )

        tab_by_id = {_id_key(tab.tab_id): tab for tab in parsed_tabs}
        exact_groups = _exact_duplicate_groups(parsed_tabs)
        exact_members = {
            _id_key(tab_id)
            for group in exact_groups
            for tab_id in group["tab_ids"]
        }
        duplicate_groups = list(exact_groups)
        seen_semantic_sets: set[frozenset[str]] = set()
        for candidate in semantic_candidates:
            member_keys = list(dict.fromkeys(_id_key(item) for item in candidate["tab_ids"]))
            member_keys = [key for key in member_keys if key in valid_ids and key not in exact_members]
            member_set = frozenset(member_keys)
            if len(member_set) < 2 or member_set in seen_semantic_sets:
                continue
            seen_semantic_sets.add(member_set)
            requested_canonical = _id_key(candidate["canonical_tab_id"])
            canonical_key = (
                requested_canonical
                if requested_canonical in member_set
                else _id_key(_canonical_tab([tab_by_id[key] for key in member_keys]).tab_id)
            )
            duplicate_groups.append(
                {
                    "group_id": f"semantic-{hashlib.sha256('|'.join(sorted(member_set)).encode()).hexdigest()[:12]}",
                    "kind": "semantic",
                    "canonical_tab_id": tab_by_id[canonical_key].tab_id,
                    "tab_ids": [tab_by_id[key].tab_id for key in member_keys],
                    "reason": candidate["reason"]
                    or "Titles and metadata suggest the same narrow subject.",
                }
            )

        cluster_list: list[dict[str, Any]] = []
        clustered_ids: set[str] = set()
        for cluster in cluster_map.values():
            member_keys = [_id_key(tab_id) for tab_id in cluster["tab_ids"]]
            source_type_counts = Counter(
                tab_by_id[key].source_type for key in member_keys if key in tab_by_id
            )
            cluster["source_type_counts"] = dict(source_type_counts)
            cluster_list.append(cluster)
            clustered_ids.update(member_keys)

        entertainment_ids = [
            tab.tab_id
            for tab in parsed_tabs
            if all_intents[_id_key(tab.tab_id)] == "personal_entertainment"
        ]
        utility_ids = [
            tab.tab_id
            for tab in parsed_tabs
            if all_intents[_id_key(tab.tab_id)] == "app_utility"
        ]
        unclustered_ids = [
            tab.tab_id
            for tab in parsed_tabs
            if all_intents[_id_key(tab.tab_id)] in {"research", "reference_docs"}
            and _id_key(tab.tab_id) not in clustered_ids
        ]
        event_status = "success"
        return {
            "triage_id": uuid.uuid4().hex,
            "tab_intents": [
                {
                    "tab_id": tab.tab_id,
                    "intent": all_intents[_id_key(tab.tab_id)],
                    "source_type": tab.source_type,
                }
                for tab in parsed_tabs
            ],
            "clusters": cluster_list,
            "entertainment_tab_ids": entertainment_ids,
            "utility_tab_ids": utility_ids,
            "duplicate_groups": duplicate_groups,
            "unclustered_tab_ids": unclustered_ids,
            "stats": {
                "tab_count": len(parsed_tabs),
                "batch_count": len(batch_results),
                "classified_count": len(all_intents),
                "cluster_count": len(cluster_list),
                "exact_duplicate_group_count": len(exact_groups),
                "semantic_duplicate_group_count": len(duplicate_groups)
                - len(exact_groups),
            },
        }
    finally:
        record_usage_event(
            job_id=job_id,
            stage="triage",
            provider="together",
            model=TRIAGE_MODEL,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            retry_count=retry_count,
            duration_ms=max(0, int((time.monotonic() - started) * 1000)),
            status=event_status,
            metadata={"tab_count": len(tabs)},
        )
