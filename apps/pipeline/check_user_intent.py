import math
from dataclasses import dataclass


@dataclass(frozen=True)
class IntentRule:
    axis: str                  # e.g. "hands_on", "theory", "empirical", "intro"
    label: str                 # Human-readable label shown in UI options
    capability_keys: tuple[str, ...]  # Any matching capability key in manifest["capabilities"]
    query_cues: tuple[str, ...]       # Phrases showing the user explicitly asked for this axis


# Extend or swap these rules for any domain (STEM, K-12, coding, policy, etc.)
INTENT_RULES: tuple[IntentRule, ...] = (
    IntentRule(
        axis="hands_on",
        label="Code, Implementation & Worked Examples",
        capability_keys=("has_executable_code", "has_worked_examples", "has_step_by_step_guide"),
        query_cues=("tutorial", "code", "implement", "build", "hands-on", "step by step", "step-by-step", "walkthrough"),
    ),
    IntentRule(
        axis="theory",
        label="Core Theory & Formal Frameworks",
        capability_keys=("has_theoretical_framework", "has_mathematical_derivation", "has_conceptual_model"),
        query_cues=("theory", "theoretical", "math", "proof", "derivation", "formal", "first principles"),
    ),
    IntentRule(
        axis="empirical",
        label="Benchmarks, Data & Case Studies",
        capability_keys=("has_empirical_benchmarks", "has_case_study", "has_production_architecture"),
        query_cues=("benchmark", "performance", "production", "infra", "scale", "case study", "metrics"),
    ),
    IntentRule(
        axis="intro",
        label="Foundational Intuition & Overview",
        capability_keys=("has_beginner_analogy", "has_foundational_overview"),
        query_cues=("beginner", "intro", "basics", "eli5", "simple", "8th grade", "from scratch", "overview"),
    ),
)


def _axis_present(manifests: list[dict], rule: IntentRule, threshold: float = 0.70) -> bool:
    return any(
        max((m.get("capabilities", {}).get(k, 0.0) for k in rule.capability_keys), default=0.0) >= threshold
        for m in manifests
    )


def _requested_axes(user_query: str) -> list[IntentRule]:
    q = user_query.lower()
    return [r for r in INTENT_RULES if any(cue in q for cue in r.query_cues)]


def _depth_score(manifest: dict) -> float | None:
    score = manifest.get("conceptual_leap_score")
    if score is None:
        return None
    try:
        numeric_score = float(score)
    except (TypeError, ValueError, OverflowError):
        return None
    return numeric_score if math.isfinite(numeric_score) else None


def _build_evidence(manifests: list[dict]) -> list[dict]:
    """Group source titles and URLs by depth band for the clarification UI."""
    groups = {
        "Foundational & Tutorials": [],
        "Advanced & Deep-Dives": [],
        "Too Far Ahead (Parked)": [],
    }

    for manifest in manifests:
        url = manifest.get("url")
        if not isinstance(url, str) or not url.strip():
            continue

        identity = manifest.get("identity")
        if not isinstance(identity, dict):
            identity = {}

        item = {
            "title": manifest.get("title") or url,
            "url": url,
            "angle": identity.get("angle") or identity.get("source_type", ""),
        }
        decision = manifest.get("decision", "KEEP_CORE")
        if decision == "DROP_DRIFT":
            continue

        leap = _depth_score(manifest)
        if leap is None:
            leap = 1.5

        if decision == "PARK_TOO_FAR" or leap >= 2.5:
            groups["Too Far Ahead (Parked)"].append(item)
        elif leap >= 1.8:
            groups["Advanced & Deep-Dives"].append(item)
        else:
            groups["Foundational & Tutorials"].append(item)

    return [
        {"group": group, "articles": articles}
        for group, articles in groups.items()
        if articles
    ]


def check_user_intent(manifests: list[dict], user_query: str) -> dict:
    """
    Domain-agnostic pre-synthesis intent & variance check.
    Expects each manifest to optionally include:
      - decision: Stage 1 bucket ("KEEP_CORE", "KEEP_STRETCH", "PARK_TOO_FAR", "DROP_DRIFT")
      - conceptual_leap_score: float in [0.0, 3.0]
      - capabilities: dict[str, float] (e.g. from Jev Noul/Score tags)
    """
    if not manifests:
        return {
            "status": "needs_sources",
            "reason": "no_sources",
            "message": "No articles were selected. Add at least one source to synthesize.",
        }

    source_breakdown = [
        {
            "title": m.get("title") or m.get("url"),
            "url": m.get("url"),
            "bucket": m.get("decision", "KEEP_CORE"),
            "depth_score": m.get("conceptual_leap_score"),
        }
        for m in manifests
    ]
    evidence = _build_evidence(manifests)

    # 1. Check Stage 1 usable coverage (works even with zero capability tags)
    usable = [
        m for m in manifests
        if m.get("decision", "KEEP_CORE") in ("KEEP_CORE", "KEEP_STRETCH")
    ]
    if not usable:
        parked = [m for m in manifests if m.get("decision") == "PARK_TOO_FAR"]
        if parked:
            return {
                "status": "needs_input",
                "reason": "all_sources_too_advanced",
                "message": "All selected articles are significantly more advanced than your stated goal.",
                "sources": source_breakdown,
                "evidence": evidence,
                "options": [
                    "Synthesize an accessible summary from these advanced sources anyway",
                    "Keep the advanced depth as-is",
                    "Let me add more introductory sources first",
                ],
            }
        return {
            "status": "needs_sources",
            "reason": "all_sources_off_topic",
            "message": "None of the selected articles closely match your topic. Try selecting more relevant sources.",
        }

    # 2. Check explicit user intent vs. available capabilities
    requested = _requested_axes(user_query)
    missing_requested = [r for r in requested if not _axis_present(usable, r)]
    if missing_requested:
        missing_labels = ", ".join(r.label.lower() for r in missing_requested)
        return {
            "status": "needs_sources",
            "reason": "missing_requested_capability",
            "missing_axes": [r.axis for r in missing_requested],
            "message": (
                f"Your request asks for {missing_labels}, "
                "but none of your usable articles strongly cover that."
            ),
            "options": [
                "Proceed anyway with the conceptual/available material",
                "Let me add matching sources first",
            ],
        }

    # 3. Check depth variance across all non-drift sources, including parked ones.
    depth_relevant = [
        m for m in manifests
        if m.get("decision", "KEEP_CORE") != "DROP_DRIFT"
    ]
    leaps = []
    for manifest in depth_relevant:
        score = _depth_score(manifest)
        if score is not None:
            leaps.append(score)
    depth_spread = (max(leaps) - min(leaps)) if len(leaps) >= 2 else 0.0
    query_is_underspecified = len(requested) == 0

    if depth_spread >= 1.50 and query_is_underspecified:
        return {
            "status": "needs_input",
            "reason": "high_depth_variance",
            "message": "Your sources span different levels of depth. What would you like to achieve with this collection?",
            "sources": source_breakdown,
            "evidence": evidence,
            "options": [
                "Focus on core foundational concepts first",
                "Focus on the advanced technical depth",
                "Build a progressive guide: fundamentals first, then advanced",
            ],
        }

    # 4. Check capability/style variance across usable sources (dynamic options)
    present_axes = [r for r in INTENT_RULES if _axis_present(usable, r)]
    # Ignore "intro" as a conflicting style when paired with only one other axis
    non_intro_axes = [r for r in present_axes if r.axis != "intro"]

    if len(non_intro_axes) >= 2 and query_is_underspecified:
        a, b = non_intro_axes[0], non_intro_axes[1]
        return {
            "status": "needs_input",
            "reason": "mixed_source_styles",
            "detected_axes": [r.axis for r in non_intro_axes],
            "message": f"Your selected articles mix {a.label} with {b.label}.",
            "sources": source_breakdown,
            "evidence": evidence,
            "options": [
                f"Focus primarily on {a.label}",
                f"Focus primarily on {b.label}",
                f"Structure as two clear sections: {a.label} first, then {b.label}",
            ],
        }

    # 5. Clear intent and coherent source set -> proceed automatically
    return {
        "status": "ready_to_synthesize",
        "usable_count": len(usable),
        "detected_axes": [r.axis for r in present_axes],
    }