from fastapi.testclient import TestClient

from app.main import app


def test_healthz_is_unauthenticated_and_ok_after_startup(monkeypatch):
    monkeypatch.setenv("SCHEDULAML_API_KEY", "secret")
    with TestClient(app) as client:
        assert client.get("/healthz").json() == {"status": "ok"}
        assert client.get("/health").status_code == 401
        assert client.get("/health", headers={"X-SchedulaML-Key": "secret"}).status_code == 200
