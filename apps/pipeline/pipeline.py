"""
Pipeline orchestration. Called by worker.py via RQ.

Sequences the five stages and reports progress to RQ job meta.
Job-scoped: only the docs produced by this job contribute to the article.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from db import connect
from dotenv import load_dotenv

load_dotenv()


def utcnow() -> str:
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def sha16(s: str) -> str:
    return hashlib.sha256(s.encode('utf-8')).hexdigest()[:16]


def _set_progress(stage: str, pct: int) -> None:
    """Update RQ job meta so the API can report progress."""
    from rq import get_current_job
    job = get_current_job()
    if job:
        job.meta['stage'] = stage
        job.meta['progress'] = pct
        job.save_meta()


def run_topic_job(urls: list[str],
                  search_query: str | None = None,
                  user_id: str = 'anonymous',
                  session_id: str | None = None,
                  surface: str = 'api',
                  intent: str = 'deep_dive',
                  cred_id: str | None = None) -> dict:
    from rq import get_current_job
    rq_job = get_current_job()
    job_id = rq_job.id if rq_job else 'standalone'

    run_id = sha16(f"job-{job_id}-{utcnow()}")
    job_dir = Path(f'jobs/{job_id}')
    extracted_dir = job_dir / 'extracted'
    blocks_dir = job_dir / 'blocks'
    job_dir.mkdir(parents=True, exist_ok=True)
    paused = False

    try:
        from credentials import get_credentials
        credentials = get_credentials(cred_id) if cred_id else None
        if cred_id and credentials is None:
            raise RuntimeError("Session credentials expired—please re-enter your API keys.")
        if credentials is None:
            credentials = {
                "together_api_key": os.getenv("TOGETHER_API_KEY"),
                "jev_api_key": os.getenv("TYPESAFE_API_KEY"),
            }
        together_api_key = credentials.get("together_api_key")
        jev_api_key = credentials.get("jev_api_key")

        _set_progress('crawl', 5)
        from dom_extract import run_sync as crawl
        crawl_result = crawl(
            urls=urls, out_dir=str(extracted_dir),
            run_id=run_id, verbose=False,
        )
        if not crawl_result or crawl_result.get('ok', 0) == 0:
            raise RuntimeError(
                f"Crawl produced 0 usable documents from {len(urls)} URLs"
            )

        _set_progress('parse', 35)
        from ast_ingest_v2 import run as parse
        parse(input_dir=extracted_dir, output_dir=blocks_dir)

        doc_ids = sorted(p.stem for p in blocks_dir.glob('*.json'))
        if not doc_ids:
            raise RuntimeError("parsing produced 0 block files")

        _set_progress('load', 45)
        from ingest import run as load
        load(blocks_dir=blocks_dir, run_id=run_id)

        _set_progress('manifest', 55)
        from doc_manifest import run as manifest
        manifest(
            run_dir=job_dir,
            topic=search_query or 'the topic',
            verbose=False,
            jev_api_key=jev_api_key,
        )

        # --- STAGE 1 EVAL (Temporary Mock for Testing) ---
        # NOTE: In production, your stage1_eval script runs here and updates manifests.json.
        manifests_path = job_dir / 'manifests.json'
        with open(manifests_path, 'r', encoding='utf-8') as f:
            manifests = json.load(f)

        for item in manifests:
            capabilities = item.get('capabilities', {})
            if capabilities.get('has_executable_code', 0) > 0.5:
                item['decision'] = 'KEEP_CORE'
                item['conceptual_leap_score'] = 1.0
            else:
                item['decision'] = 'KEEP_CORE'
                item['conceptual_leap_score'] = 3.0

        with open(manifests_path, 'w', encoding='utf-8') as f:
            json.dump(manifests, f, indent=2)

        # --- STAGE 5: THE AGENT GATE ---
        _set_progress('agent', 65)
        from check_user_intent import check_user_intent

        print("  [pipeline] Running Pre-Flight Intent Gate...")
        gatekeeper = check_user_intent(manifests, search_query or 'the topic')

        if gatekeeper["status"] == "needs_sources":
            print(f"  [pipeline] GATEKEEPER HALTED: {gatekeeper['message']}")
            return {
                "status": "needs_sources",
                "message": gatekeeper["message"],
            }

        if gatekeeper["status"] == "needs_input":
            print("  [pipeline] GATEKEEPER PAUSED:")
            print(f"  [pipeline] Message: {gatekeeper['message']}")
            with open(job_dir / 'pause_state.json', 'w', encoding='utf-8') as f:
                json.dump({
                    "gatekeeper": gatekeeper,
                    "search_query": search_query,
                    "run_id": run_id,
                    "intent": intent,
                    "cred_id": cred_id,
                }, f)

            paused = True
            return {
                "status": "needs_input",
                "message": gatekeeper['message'],
                "options": gatekeeper['options'],
                "sources": gatekeeper.get('sources', []),
                "evidence": gatekeeper.get('evidence', []),
            }

        print(
            "  [pipeline] GATEKEEPER APPROVED. "
            f"Axes: {gatekeeper.get('detected_axes', [])}"
        )
        return _execute_synthesis(
            job_dir,
            search_query,
            run_id,
            intent,
            together_api_key=together_api_key,
            jev_api_key=jev_api_key,
        )
    finally:
        if not paused:
            try:
                if cred_id:
                    from credentials import delete_credentials
                    delete_credentials(cred_id)
            finally:
                shutil.rmtree(job_dir, ignore_errors=True)


def resume_topic_job(source_job_id: str, user_choice: str) -> dict:
    """Resume a paused topic job using the user's selected intent."""
    job_dir = Path(f'jobs/{source_job_id}')
    pause_state_path = job_dir / 'pause_state.json'
    with open(pause_state_path, 'r', encoding='utf-8') as f:
        state = json.load(f)

    search_query = state.get("search_query")
    run_id = state["run_id"]
    cred_id = state.get("cred_id")

    print(
        f"  [pipeline] RESUMING job {source_job_id} "
        f"with choice: '{user_choice}'"
    )

    intent_map = {
        "Focus on core foundational concepts first": "beginner_guide",
        "Focus on the advanced technical depth": "deep_dive",
        "Build a progressive guide: fundamentals first, then advanced": "research_overview",
        "Focus primarily on Code, Implementation & Worked Examples": "deep_dive",
        "Focus primarily on Core Theory & Formal Frameworks": "research_overview",
        "Proceed anyway with the conceptual/available material": "deep_dive",
        "Keep the advanced depth as-is": "deep_dive",
    }
    VALID_INTENTS = {"beginner_guide", "research_overview", "deep_dive", "briefing", "comparison"}
    mapped_intent = user_choice if user_choice in VALID_INTENTS else intent_map.get(user_choice, "deep_dive")
    print(f"  [pipeline] Mapped '{user_choice}' -> '{mapped_intent}'")

    try:
        from credentials import get_credentials
        credentials = get_credentials(cred_id)
        if credentials is None:
            return {
                "status": "failed",
                "error": "Session credentials expired—please re-enter your API keys.",
            }
        return _execute_synthesis(
            job_dir,
            search_query,
            run_id,
            mapped_intent,
            together_api_key=credentials["together_api_key"],
            jev_api_key=credentials["jev_api_key"],
        )
    finally:
        try:
            if cred_id:
                from credentials import delete_credentials
                delete_credentials(cred_id)
        finally:
            shutil.rmtree(job_dir, ignore_errors=True)


def _execute_synthesis(job_dir: Path,
                       search_query: str | None,
                       run_id: str,
                       intent: str,
                       together_api_key: str | None = None,
                       jev_api_key: str | None = None) -> dict:
    blocks_dir = job_dir / 'blocks'
    doc_ids = sorted(p.stem for p in blocks_dir.glob('*.json'))
    if not doc_ids:
        raise RuntimeError("parsing produced 0 block files")

    _set_progress('outline', 70)
    from outline import run as outline
    outline(
        run_id=run_id,
        doc_ids=doc_ids,
        verbose=False,
        jev_api_key=jev_api_key,
    )

    _set_progress('select_sources', 75)
    from select_sources import run as select
    select(
        run_dir=job_dir,
        topic=search_query or 'the topic',
        intent=intent,
        verbose=False,
        together_api_key=together_api_key,
    )

    _set_progress('select_atoms', 80)
    from select_atoms import run as pick
    pick(run_dir=job_dir, verbose=False)

    _set_progress('synthesize', 85)
    from synthesize import run as synth
    result = synth(
        topic=search_query,
        doc_ids=doc_ids,
        run_id=run_id,
        run_dir=job_dir,
        verbose=False,
        together_api_key=together_api_key,
    )

    if not result or result.get('chars', 0) == 0:
        raise RuntimeError("Synthesis failed to produce an article.")

    _set_progress('verify', 90)
    from verify import evaluate_article
    from refine import fix_article

    with open(job_dir / 'manifests.json', 'r', encoding='utf-8') as f:
        manifests = json.load(f)
    with open(job_dir / 'selected_atoms.json', 'r', encoding='utf-8') as f:
        selected_plan = json.load(f)

    atoms_by_source: dict[str, list[str]] = {}
    for section in selected_plan.get('sections', []):
        for atom in section.get('atoms', []):
            url = atom.get('source_url')
            if url:
                atoms_by_source.setdefault(url, []).append(atom['text'])

    def calculate_penalty(issue_list: list[dict]) -> tuple[int, int, int]:
        counts = Counter(issue.get("severity", "unknown") for issue in issue_list)
        if counts["unknown"]:
            raise ValueError("Issues with unknown severity")
        return counts["critical"], counts["major"], counts["minor"]

    print("  [pipeline] Evaluating Draft 1...")
    eval_1 = evaluate_article(
        result.get('markdown', ''),
        manifests,
        atoms_by_source,
        jev_api_key=jev_api_key,
    )

    if eval_1["evaluation_status"] != "complete":
        print("  [pipeline] Draft 1 evaluation failed (JEV timeout). Flagging for review.")
        result['status'] = "needs_review"
    else:
        draft_1_issues = eval_1["issues"]
        score_1 = calculate_penalty(draft_1_issues)

        if score_1 == (0, 0, 0):
            print("  [pipeline] Draft 1 passed all evaluations.")
            result['status'] = "completed"
        else:
            print(f"  [pipeline] Draft 1 penalty: {score_1}. Retrying...")
            for issue in draft_1_issues:
                print(f"    - [{issue['severity'].upper()}] {issue['detail']}")

            draft_2 = fix_article(
                result['markdown'],
                draft_1_issues,
                atoms_by_source,
                together_api_key=together_api_key,
            )

            print("  [pipeline] Evaluating Draft 2...")
            eval_2 = evaluate_article(
                draft_2,
                manifests,
                atoms_by_source,
                jev_api_key=jev_api_key,
            )

            if eval_2["evaluation_status"] != "complete":
                print("  [pipeline] Draft 2 evaluation failed. Preferring Draft 1.")
                result['status'] = "needs_review"
            else:
                score_2 = calculate_penalty(eval_2["issues"])

                if score_2 < score_1:
                    print(f"  [pipeline] Draft 2 wins! (Penalty: {score_2} vs {score_1})")
                    result['markdown'] = draft_2
                    result['status'] = (
                        "completed" if score_2 == (0, 0, 0) else "needs_review"
                    )
                else:
                    print("  [pipeline] Draft 2 failed to improve. Keeping Draft 1.")
                    result['status'] = "needs_review"

    conn = connect()
    try:
        conn.execute(
            "UPDATE articles SET markdown = %s WHERE article_id = %s",
            (result['markdown'], result['article_id']),
        )
        conn.commit()
    finally:
        conn.close()

    _set_progress('done', 100)
    return result or {}
