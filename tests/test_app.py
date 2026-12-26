"""Automated verification tests for My AI Chatbot backend and API."""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from starlette.testclient import TestClient

from backend.database import ChatDatabase, make_title_from_text
from backend.server import create_app


def run_unit_and_api_tests() -> None:
    # Title helper check
    assert make_title_from_text("Explain **Python** loops\nwith examples") == "Explain Python loops with examples"
    assert make_title_from_text("   ") == "New Chat"

    with tempfile.TemporaryDirectory() as tmpdir:
        db = ChatDatabase(Path(tmpdir) / "test_chatbot.db")
        app = create_app(db=db)
        client = TestClient(app)

        # 1. Serve frontend files
        r = client.get("/")
        assert r.status_code == 200 and "My AI Chatbot" in r.text
        for asset in ("/static/styles.css", "/static/markdown.js", "/static/app.js"):
            ra = client.get(asset)
            assert ra.status_code == 200 and len(ra.text) > 1000, f"Asset missing: {asset}"

        # 2. Health & Settings (verify no secret leakage)
        assert client.get("/api/health").json()["status"] == "ok"
        settings_resp = client.get("/api/settings").json()
        assert "api_key" not in settings_resp["env"], "Raw API key must never be returned!"
        assert "api_key_configured" in settings_resp["env"]

        upd = client.put(
            "/api/settings",
            json={
                "profile_name": "Arun Kumar",
                "profile_role": "AI Student",
                "theme": "dark",
                "language_mode": "tanglish",
                "temperature": 0.45,
                "max_tokens": 1024,
            },
        ).json()["settings"]
        assert upd["profile_name"] == "Arun Kumar"
        assert upd["theme"] == "dark"
        assert upd["language_mode"] == "tanglish"
        assert upd["temperature"] == "0.45"

        # 3. Conversation CRUD + Message Persistence + Search + Clear + Export
        c1 = client.post("/api/conversations", json={"title": "Python Basics"}).json()["conversation"]
        cid = c1["id"]
        db.add_message(cid, "user", "Explain Python for loop in Tanglish")
        db.add_message(cid, "assistant", "Python la `for` loop use panni list iterate pannalam.", model="qwen2.5:3b", provider="ollama")

        c2 = client.post("/api/conversations", json={"title": "Math Help"}).json()["conversation"]
        db.add_message(c2["id"], "user", "Solve 2x + 4 = 10")

        # Search by message content (not just title!)
        search_res = client.get("/api/conversations?q=Tanglish").json()["conversations"]
        assert len(search_res) == 1 and search_res[0]["id"] == cid

        # Rename
        renamed = client.patch(f"/api/conversations/{cid}", json={"title": "Python Tanglish Guide"}).json()["conversation"]
        assert renamed["title"] == "Python Tanglish Guide"

        # Exports (md, txt, json)
        exp_md = client.get(f"/api/conversations/{cid}/export?format=md")
        assert exp_md.status_code == 200 and "# Python Tanglish Guide" in exp_md.text
        exp_txt = client.get(f"/api/conversations/{cid}/export?format=txt")
        assert exp_txt.status_code == 200 and "Explain Python for loop" in exp_txt.text
        exp_json = client.get(f"/api/conversations/{cid}/export?format=json")
        assert exp_json.status_code == 200 and len(json.loads(exp_json.text)["messages"]) == 2

        # Validation error on empty message
        bad = client.post("/api/chat", json={"message": "   "})
        assert bad.status_code == 400

        # Error handling when cloud API key is missing
        err_stream = client.post("/api/chat", json={"message": "Hello", "provider": "openai", "model": "gpt-4o-mini"})
        assert err_stream.status_code == 200
        assert "No API key is configured" in err_stream.text

        # Clear conversation messages
        cleared = client.post(f"/api/conversations/{cid}/clear").json()["conversation"]
        assert cleared["messages"] == []
        assert cleared["title"] == "New Chat"

        # Delete single & delete all
        assert client.delete(f"/api/conversations/{cid}").status_code == 200
        assert client.get(f"/api/conversations/{cid}").status_code == 404
        del_all = client.delete("/api/conversations").json()
        assert del_all["deleted"] is True and del_all["count"] >= 1
        assert client.get("/api/conversations").json()["conversations"] == []

    print("ALL UNIT & API TESTS PASSED!")


if __name__ == "__main__":
    run_unit_and_api_tests()
