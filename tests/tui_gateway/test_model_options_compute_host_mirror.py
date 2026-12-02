"""model.options on a compute-host session: no server-side agent, but the child's
_metadata_mirror carries the live (pinned) model — the picker header must show it,
not the disk-config default (Hermex QA 2026-12-02: chip said deepseek-flash, sheet
header said unsloth, so every switch looked like it had failed)."""
from tui_gateway import methods_complete_helpers as h


class _Ctx:
    current_provider = "custom:default-provider"
    current_model = "default-model"
    current_base_url = ""

    def __init__(self):
        self.overrides = {}

    def with_overrides(self, **kw):
        self.overrides.update({k: v for k, v in kw.items() if v})
        return self


def test_compute_host_mirror_feeds_picker_context(monkeypatch):
    ctx = _Ctx()
    monkeypatch.setattr("hermes_cli.inventory.load_picker_context", lambda: ctx)
    session = {"_metadata_mirror": {"model": "deepseek-flash", "provider": "custom:deepseek"}}
    # agent=None is exactly the compute-host server-side shape.
    h._model_picker_context(None, session)
    assert ctx.overrides["current_model"] == "deepseek-flash"
    assert ctx.overrides["current_provider"] == "custom:deepseek"


def test_no_session_falls_back_to_config(monkeypatch):
    ctx = _Ctx()
    monkeypatch.setattr("hermes_cli.inventory.load_picker_context", lambda: ctx)
    # _resolve_model is a server global rebound by bind_module; stub the bare-module gap.
    monkeypatch.setattr(h, "_resolve_model", lambda: "", raising=False)
    h._model_picker_context(None, None)
    assert "current_model" not in ctx.overrides  # empty model never clobbers config
