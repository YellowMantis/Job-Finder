"""Tests for saving a data file (saving.py): all or nothing, and patient with a
file that is briefly open elsewhere ("Access is denied" on Windows)."""

import json
import os

import pytest

import saving


@pytest.fixture
def quick(monkeypatch):
    """No real waiting between tries."""
    monkeypatch.setattr(saving.time, "sleep", lambda seconds: None)


def refuse_first(monkeypatch, refusals):
    """Make the final step fail with "Access is denied" this many times."""
    real_replace = os.replace
    calls = {"count": 0}

    def replace(source, target):
        calls["count"] += 1
        if calls["count"] <= refusals:
            raise PermissionError(5, "Access is denied")
        real_replace(source, target)
    monkeypatch.setattr(saving.os, "replace", replace)
    return calls


def test_a_file_is_saved_whole(tmp_path):
    path = tmp_path / "jobs.json"
    saving.save_json(path, {"a": "תל אביב"})
    assert json.loads(path.read_text(encoding="utf-8")) == {"a": "תל אביב"}
    assert not (tmp_path / "jobs.json.saving").exists()


def test_a_file_briefly_open_elsewhere_is_saved_on_a_later_try(tmp_path, monkeypatch, quick):
    path = tmp_path / "postings.json"
    path.write_text("{}", encoding="utf-8")
    calls = refuse_first(monkeypatch, refusals=3)
    saving.save_json(path, {"new": 1})
    assert calls["count"] == 4
    assert json.loads(path.read_text(encoding="utf-8")) == {"new": 1}


def test_a_file_that_stays_locked_still_reports_the_problem(tmp_path, monkeypatch, quick):
    path = tmp_path / "postings.json"
    path.write_text('{"old": 1}', encoding="utf-8")
    refuse_first(monkeypatch, refusals=saving.TRIES)
    with pytest.raises(PermissionError):
        saving.save_json(path, {"new": 1})
    assert json.loads(path.read_text(encoding="utf-8")) == {"old": 1}  # the old file is whole
