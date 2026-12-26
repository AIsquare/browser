from __future__ import annotations

from fastapi.testclient import TestClient

import api


def test_triage_endpoint_does_not_require_byok_headers(monkeypatch) -> None:
    monkeypatch.setattr(
        api,
        "triage_tabs",
        lambda tabs: {
            "triage_id": "test-triage",
            "clusters": [],
            "tab_intents": [
                {
                    "tab_id": tabs[0].tab_id,
                    "intent": "research",
                    "source_type": tabs[0].source_type,
                }
            ],
            "entertainment_tab_ids": [],
            "utility_tab_ids": [],
            "duplicate_groups": [],
            "unclustered_tab_ids": [tabs[0].tab_id],
            "stats": {"tab_count": 1},
        },
    )
    client = TestClient(api.app)

    response = client.post(
        "/triage",
        json={
            "tabs": [
                {
                    "tab_id": 13,
                    "window_id": 1,
                    "url": "https://example.org/a",
                    "normalized_url": "https://example.org/a",
                    "title": "Research",
                    "source_type": "web_article",
                    "pinned": False,
                    "active": True,
                }
            ]
        },
    )

    assert response.status_code == 200
    assert response.json()["triage_id"] == "test-triage"
