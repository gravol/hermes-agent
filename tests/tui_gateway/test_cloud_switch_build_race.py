"""Explicit provider switches must not race an in-flight default-agent build."""
import contextlib
from types import SimpleNamespace
from tui_gateway import methods_config_set as m


def test_explicit_cloud_pick_waits_for_inflight_local_build(monkeypatch):
    session = {"agent": None, "agent_error": None, "agent_build_started": True}
    calls = []
    agent = SimpleNamespace(model="local", provider="custom")

    def wait(s, rid):
        calls.append("wait")
        s["agent"] = agent

    def apply(sid, s, value, **kw):
        calls.append("switch")
        assert s["agent"] is agent, "pick would be overwritten by the default build"
        return {"value": "gpt-5.6-terra", "warning": ""}

    monkeypatch.setattr(m, "_cfgset_await_agent", wait)
    monkeypatch.setattr(m, "_session_profile_runtime_scope", lambda s: contextlib.nullcontext(), raising=False)
    monkeypatch.setattr(m, "_apply_model_switch", apply, raising=False)
    monkeypatch.setattr(m, "_ok", lambda rid, x: {"result": x}, raising=False)
    monkeypatch.setattr(m, "_err", lambda rid, code, msg: {"error": {"code": code, "message": msg}}, raising=False)
    r = m._set_model(1, {"session_id": "sid"}, "model", "gpt-5.6-terra --provider openai-codex", session)
    assert "error" not in r, r
    assert calls == ["wait", "switch"]


def test_explicit_pick_on_truly_lazy_session_does_not_build_default(monkeypatch):
    session = {"agent": None, "agent_error": None}
    monkeypatch.setattr(m, "_cfgset_await_agent", lambda *a: (_ for _ in ()).throw(AssertionError("unneeded default build")))
    monkeypatch.setattr(m, "_session_profile_runtime_scope", lambda s: contextlib.nullcontext(), raising=False)
    monkeypatch.setattr(m, "_apply_model_switch", lambda *a, **kw: {"value": "gpt-5.6-terra", "warning": ""}, raising=False)
    monkeypatch.setattr(m, "_ok", lambda rid, x: {"result": x}, raising=False)
    monkeypatch.setattr(m, "_err", lambda rid, code, msg: {"error": {"code": code, "message": msg}}, raising=False)
    assert "error" not in m._set_model(1, {"session_id": "sid"}, "model", "gpt-5.6-terra --provider openai-codex", session)
