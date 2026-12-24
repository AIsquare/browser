# Research Deck Engineering Instructions

## Product Objective
Convert Research Deck into a Manifest V3 Chrome Extension (Side Panel).
Target release candidate: December 31, 2026.

## Existing Architecture (Preserve)
- apps/web: React + TypeScript + Express (server.ts is the external API gateway)
- apps/pipeline: Python FastAPI internal research backend
- Redis + RQ: asynchronous job execution
- PostgreSQL: persistent research data
- Existing podcast generation (standard on-demand playback for v1; defer live Q&A)

## Architectural Boundaries
1. API Gateway: Expose all extension-facing endpoints through apps/web/server.ts and proxy to FastAPI internally. Do not expose FastAPI directly to the extension.
2. Two-Stage Intelligence:
   - Stage A (New Browser Intelligence): Metadata-only inventory, deterministic source types, exact URL deduplication, and preliminary topic clustering. Do NOT attempt final learner-depth evaluation from metadata alone.
   - Stage B (Existing Research Engine): Run document understanding, theme-fit, conceptual-leap, pairwise comparisons, deterministic graph pruning, clarification gate, and article synthesis/verification on extracted content. Remove any temporary mocked Stage-1 production path in pipeline.py so the real evaluation runs.
3. Extraction Adapter: Place a source-extraction adapter BEFORE ast_ingest_v2.py to normalize browser-extracted or backend-extracted content into uniform Markdown. Keep ingest.py focused on loading normalized blocks.
4. YouTube Transcripts: Return explicit honest states (available | unavailable | restricted | failed). Never assume transcripts are guaranteed.
5. No Payments / No Fake Pricing Yet: Keep provider API keys strictly on the backend (remove BYOK UI/flows). Log real consumption to usage_events (provider, model, input_tokens, output_tokens, tts_chars, audio_duration_sec, retry_count, duration_ms, cache_hit, job_id, stage, status). Do NOT build wallet deductions, credit ledgers, or placeholder pricing yet.

## Manifest V3 & Permission Rules
6. Required permissions only: sidePanel, tabs, storage.
7. Optional permissions (requested only on explicit user action): scripting, bookmarks.
8. Host permissions: restrict standing host_permissions to the Research Deck backend domain only. Declare optional_host_permissions for web origins and request ONLY the specific origins of the selected collection at extraction time.
9. Service workers terminate when idle: NEVER store session state in module-level variables or run long timers/WebSockets in background.ts. Persist extension state in chrome.storage.local and job state in PostgreSQL/Redis.
10. Strict CSP / No remote code: bundle all JS/CSS locally via Vite; no CDN scripts, eval(), or inline scripts.
11. Future auth note: do not use externally_connectable as an auth mechanism; reserve chrome.identity.launchWebAuthFlow() for future OAuth.

## Engineering Rules
12. Do not break existing apps/web or apps/pipeline functionality.
13. Never trigger paid LLM or TTS generation without explicit user approval.
14. Preserve Chrome bookmark folders (optional permission on Save & Close Tabs) + persistent source snapshots before closing any tab.
15. Make backend jobs and writes idempotent where appropriate; preserve source provenance and citations.
16. Add automated tests for every new service and critical workflow, and run tests before completing any task.