from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from together import (
    AuthenticationError,
    BadRequestError,
    NotFoundError,
    PermissionDeniedError,
)

import triage
import usage_telemetry


def make_tab(
    tab_id: int,
    title: str,
    url: str | None = None,
    source_type: str = "web_article",
    active: bool = False,
) -> dict[str, Any]:
    url = url or f"https://research.example.org/{tab_id}"
    return {
        "tab_id": tab_id,
        "window_id": tab_id % 3,
        "url": url,
        "normalized_url": url,
        "title": title,
        "source_type": source_type,
        "pinned": False,
        "active": active,
    }


class FakeTogetherClient:
    def __init__(self, respond: Any):
        self.respond = respond
        self.calls: list[dict[str, Any]] = []
        self.chat = SimpleNamespace(
            completions=SimpleNamespace(create=self.create),
        )

    def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        payload = json.loads(kwargs["messages"][1]["content"].split("\n\n", 1)[1])
        content = self.respond(payload["tabs"], len(self.calls))
        return SimpleNamespace(
            choices=[
                SimpleNamespace(message=SimpleNamespace(content=json.dumps(content)))
            ],
            usage=SimpleNamespace(prompt_tokens=23, completion_tokens=17),
        )


def test_batches_more_than_sixty_tabs_and_merges_normalized_clusters(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tabs = [make_tab(index, f"Topic Systems {index}") for index in range(61)]
    calls: list[dict[str, Any]] = []
    monkeypatch.setattr(triage, "record_usage_event", lambda **event: calls.append(event))

    def respond(batch: list[dict[str, Any]], call_number: int) -> dict[str, Any]:
        return {
            "tab_intents": [
                {"tab_id": tab["tab_id"], "intent": "research"} for tab in batch
            ],
            "clusters": [
                {
                    "label": (
                        "Machine Learning Systems"
                        if call_number == 1
                        else "machine-learning systems"
                    ),
                    "summary": "Metadata about machine learning systems.",
                    "tab_ids": [tab["tab_id"] for tab in batch],
                }
            ],
        }

    client = FakeTogetherClient(respond)
    result = triage.triage_tabs(tabs, client=client)

    assert len(client.calls) == 2
    assert all(call["reasoning_effort"] == "low" for call in client.calls)
    assert [len(json.loads(call["messages"][1]["content"].split("\n\n", 1)[1])["tabs"])
            for call in client.calls] == [60, 1]
    assert result["stats"]["batch_count"] == 2
    assert len(result["clusters"]) == 1
    assert len(result["clusters"][0]["tab_ids"]) == 61
    assert result["clusters"][0]["source_type_counts"] == {"web_article": 61}
    assert calls[0]["stage"] == "triage"
    assert calls[0]["status"] == "success"
    assert calls[0]["input_tokens"] == 46
    assert calls[0]["output_tokens"] == 34


def test_exact_and_semantic_duplicates_are_returned_without_depth_scores(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tabs = [
        make_tab(1, "Python async tutorial", "https://example.org/async?utm_source=x"),
        make_tab(2, "Python async tutorial video", "https://youtube.com/watch?v=async"),
        make_tab(3, "Python async tutorial", "https://example.org/async", active=True),
        make_tab(4, "Cooking pasta", source_type="web_article"),
        make_tab(5, "Dashboard", source_type="app_utility"),
        make_tab(6, "Python async tutorial walkthrough", "https://video.example.org/async"),
    ]
    tabs[0]["normalized_url"] = "https://example.org/async"
    tabs[2]["normalized_url"] = "https://example.org/async"
    monkeypatch.setattr(triage, "record_usage_event", lambda **_event: None)

    def respond(batch: list[dict[str, Any]], _call: int) -> dict[str, Any]:
        return {
            "tab_intents": [
                {
                    "tab_id": tab["tab_id"],
                    "intent": (
                        "personal_entertainment"
                        if tab["tab_id"] == 4
                        else "app_utility"
                        if tab["tab_id"] == 5
                        else "research"
                    ),
                }
                for tab in batch
            ],
            "clusters": [
                {
                    "label": "Python async",
                    "summary": "Python async resources.",
                    "tab_ids": [1, 2, 3, 6],
                }
            ],
            "duplicate_groups": [
                {
                    "kind": "semantic",
                    "canonical_tab_id": 2,
                    "tab_ids": [2, 6],
                    "reason": "Same narrow Python async tutorial.",
                }
            ],
            "L1": 4,
            "conceptual_leap_score": 0.9,
        }

    result = triage.triage_tabs(tabs, client=FakeTogetherClient(respond))
    kinds = {group["kind"] for group in result["duplicate_groups"]}

    assert kinds == {"exact", "semantic"}
    exact_group = next(
        group for group in result["duplicate_groups"] if group["kind"] == "exact"
    )
    semantic_group = next(
        group for group in result["duplicate_groups"] if group["kind"] == "semantic"
    )
    assert exact_group["canonical_tab_id"] == 3
    assert set(exact_group["tab_ids"]) == {1, 3}
    assert semantic_group["canonical_tab_id"] == 2
    assert set(semantic_group["tab_ids"]) == {2, 6}
    assert result["entertainment_tab_ids"] == [4]
    assert result["utility_tab_ids"] == [5]
    assert result["tab_intents"][0]["source_type"] == "web_article"
    assert "L1" not in result
    assert "conceptual_leap_score" not in result
    assert all(
        "L1" not in cluster and "conceptual_leap_score" not in cluster
        for cluster in result["clusters"]
    )


def test_missing_model_cluster_leaves_research_tab_unclustered(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(triage, "record_usage_event", lambda **_event: None)
    client = FakeTogetherClient(
        lambda _batch, _call: {
            "tab_intents": [{"tab_id": 1, "intent": "reference_docs"}],
            "clusters": [],
        }
    )

    result = triage.triage_tabs([make_tab(1, "API docs")], client=client)

    assert result["unclustered_tab_ids"] == [1]
    assert result["tab_intents"] == [
        {
            "tab_id": 1,
            "intent": "reference_docs",
            "source_type": "web_article",
        }
    ]


def test_retry_count_and_tokens_include_invalid_model_attempt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    usage_events: list[dict[str, Any]] = []
    monkeypatch.setattr(
        triage,
        "record_usage_event",
        lambda **event: usage_events.append(event),
    )

    class RetryClient:
        def __init__(self) -> None:
            self.attempt = 0
            self.chat = SimpleNamespace(
                completions=SimpleNamespace(create=self.create),
            )

        def create(self, **_kwargs: Any) -> Any:
            self.attempt += 1
            content = (
                "not json"
                if self.attempt == 1
                else json.dumps(
                    {
                        "tab_intents": [
                            {"tab_id": 1, "intent": "research"}
                        ],
                        "clusters": [],
                    }
                )
            )
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content=content),
                    )
                ],
                usage=SimpleNamespace(prompt_tokens=5, completion_tokens=3),
            )

    result = triage.triage_tabs(
        [make_tab(1, "Research")],
        client=RetryClient(),
    )

    assert result["stats"]["classified_count"] == 1
    assert usage_events[0]["retry_count"] == 1
    assert usage_events[0]["input_tokens"] == 10
    assert usage_events[0]["output_tokens"] == 6


@pytest.mark.parametrize(
    ("error_type", "status_code"),
    [
        (AuthenticationError, 401),
        (NotFoundError, 404),
        (BadRequestError, 400),
        (PermissionDeniedError, 403),
    ],
)
def test_together_client_errors_fail_fast_without_retries(
    monkeypatch: pytest.MonkeyPatch,
    error_type: type[Exception],
    status_code: int,
) -> None:
    usage_events: list[dict[str, Any]] = []
    monkeypatch.setattr(
        triage,
        "record_usage_event",
        lambda **event: usage_events.append(event),
    )

    class ClientErrorClient:
        def __init__(self) -> None:
            self.calls = 0
            self.chat = SimpleNamespace(
                completions=SimpleNamespace(create=self.create),
            )

        def create(self, **_kwargs: Any) -> Any:
            self.calls += 1
            request = httpx.Request(
                "POST",
                "https://api.together.xyz/v1/chat/completions",
            )
            response = httpx.Response(status_code, request=request)
            raise error_type(
                "invalid test credential",
                response=response,
                body=None,
            )

    client = ClientErrorClient()
    with pytest.raises(triage.TriageBatchError):
        triage.triage_tabs([make_tab(1, "Research")], client=client)

    assert client.calls == 1
    assert usage_events[0]["retry_count"] == 0
    assert usage_events[0]["status"] == "failed"


def test_response_content_does_not_fall_back_to_reasoning_content() -> None:
    response = SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(
                    content=None,
                    reasoning_content='{"clusters": []}',
                )
            )
        ]
    )

    with pytest.raises(RuntimeError, match="did not contain JSON content"):
        triage._response_content(response)


def test_record_usage_event_creates_schema_and_inserts_best_effort(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    class FakeConnection:
        def __init__(self) -> None:
            self.executions: list[tuple[str, tuple[Any, ...] | None]] = []
            self.committed = False
            self.closed = False

        def execute(self, query: str, params: tuple[Any, ...] | None = None) -> None:
            self.executions.append((query, params))

        def commit(self) -> None:
            self.committed = True

        def rollback(self) -> None:
            raise AssertionError("successful event should not roll back")

        def close(self) -> None:
            self.closed = True

    connection = FakeConnection()
    monkeypatch.setattr(usage_telemetry, "connect", lambda: connection)

    usage_telemetry.record_usage_event(
        stage="triage",
        provider="together",
        model="fast-test",
        status="success",
        input_tokens=11,
        output_tokens=7,
        metadata={"tab_count": 1},
    )

    assert "CREATE TABLE IF NOT EXISTS usage_events" in connection.executions[0][0]
    assert "INSERT INTO usage_events" in connection.executions[1][0]
    assert connection.executions[1][1][4] == "fast-test"
    assert json.loads(connection.executions[1][1][-1]) == {"tab_count": 1}
    assert connection.committed
    assert connection.closed


def test_record_usage_event_does_not_raise_when_database_is_unavailable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        usage_telemetry,
        "connect",
        lambda: (_ for _ in ()).throw(RuntimeError("database temporarily offline")),
    )

    usage_telemetry.record_usage_event(
        stage="triage",
        provider="together",
        model="fast-test",
        status="failed",
    )
