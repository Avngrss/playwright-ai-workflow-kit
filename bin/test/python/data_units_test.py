"""What puts the stand back, where a slip leaves data behind or turns a test red: the undo ledger's lines and limits, the
sweep replaying a journal, the cleanup's time limits — reported, never raised."""

import contextlib
import json
import os
import time

import pytest

from src.fixtures.data import answer_problem, run_undos
from src.setup import undo_journal
from src.setup.undo_journal import JOURNAL, UndoRequest, open_undo, replay_undos
from src.setup.undo_ledger import MAX_AGE_MS, UNDO_MAX_ATTEMPTS, give_up_after, read_ledger, stale_unsent

HOUR_MS = 60 * 60_000


def test_the_ledger_keeps_open_undos_with_their_failed_sweeps_and_skips_a_half_written_line():
    lines = [
        {"open": {"id": "a", "method": "DELETE"}},
        {"open": {"id": "b", "method": "PUT"}},
        {"open": {"id": "c", "method": "DELETE"}},
        {"attempt": "a"},
        {"attempt": "a"},
        {"done": "b"},
        {"gaveUp": "c"},
    ]
    text = "\n".join(json.dumps(line) for line in lines) + '\n{"open": {"id": "d"'
    assert read_ledger(text) == [{"entry": {"id": "a", "method": "DELETE"}, "attempts": 2}]


def test_an_undo_is_given_up_at_the_third_failure_or_past_a_day_and_an_old_put_is_never_sent():
    now = 100 * HOUR_MS
    assert not give_up_after(UNDO_MAX_ATTEMPTS - 1, now - HOUR_MS, now)
    assert give_up_after(UNDO_MAX_ATTEMPTS, now - HOUR_MS, now)
    assert give_up_after(1, now - MAX_AGE_MS - 1, now)
    assert stale_unsent({"method": "PATCH", "at": now - MAX_AGE_MS - 1}, now)
    assert not stale_unsent({"method": "DELETE", "at": now - MAX_AGE_MS - 1}, now), "a DELETE puts nothing back from the past"


@pytest.fixture
def journal(monkeypatch, home_map):
    """A journal written by a run long gone; undos sent to a fake stand that answers what `answers` says."""
    home_map("", SHOP_API_URL="https://api.shop.test")
    answers: dict[str, int] = {}
    sent: list[str] = []

    def send(entry, _launch, _timeout):
        sent.append(entry["label"])
        return answers[entry["label"]]

    @contextlib.contextmanager
    def no_browser():
        yield None

    monkeypatch.setattr(undo_journal, "send_undo", send)
    monkeypatch.setattr(undo_journal, "playwright", no_browser)
    monkeypatch.setenv("AQA_RUN_ID", "gone-run")
    yield answers, sent
    for file in JOURNAL.glob("*.jsonl"):
        file.unlink()


def _age(hours: float) -> None:
    """Every undo of the journal written `hours` ago, by a process that is gone."""
    for file in JOURNAL.glob("*.jsonl"):
        records = [json.loads(line) for line in file.read_text(encoding="utf-8").splitlines()]
        for record in records:
            if "open" in record:
                record["open"]["at"] -= int(hours * HOUR_MS)
        file.write_text("".join(json.dumps(record) + "\n" for record in records), encoding="utf-8")
        file.rename(file.with_name(f"gone-run.{2_000_000_000}.jsonl"))


def test_the_sweep_puts_back_what_answers_and_retries_the_rest_up_to_three_sweeps(journal):
    answers, sent = journal
    open_undo(UndoRequest("DELETE", "addresses/1", "address AQA 1"), "shop", "none", "spec › test")
    time.sleep(0.01)
    open_undo(UndoRequest("DELETE", "addresses/2", "address AQA 2"), "shop", "none", "spec › test")
    _age(1)
    answers.update({"address AQA 1": 204, "address AQA 2": 500})
    replay_undos()
    assert sent == ["address AQA 2", "address AQA 1"], "newest first"
    replay_undos()
    replay_undos()
    assert sent.count("address AQA 2") == UNDO_MAX_ATTEMPTS and sent.count("address AQA 1") == 1
    replay_undos()
    assert sent.count("address AQA 2") == UNDO_MAX_ATTEMPTS, "given up: never sent again"
    assert not list(JOURNAL.glob("*.jsonl")), "a file of closed undos is removed"


def test_a_put_older_than_a_day_is_given_up_unsent_and_a_young_undo_is_kept(journal):
    answers, sent = journal
    open_undo(UndoRequest("PUT", "profiles/7", "profile AQA 7", {"name": "before"}), "shop", "none", "spec › test")
    _age(25)
    replay_undos()
    assert sent == [], "its body would undo later changes"
    open_undo(UndoRequest("DELETE", "notes/3", "note AQA 3"), "shop", "none", "spec › test")
    answers["note AQA 3"] = 204
    replay_undos()
    assert sent == [], "younger than 30 minutes: a parallel run may still need it"
    replay_undos(own_run=os.environ["AQA_RUN_ID"])
    assert sent == ["note AQA 3"], "the run that is ending puts back its own, whatever their age"


def test_a_secret_is_kept_by_its_env_name_in_the_journal(journal, monkeypatch):
    monkeypatch.setenv("SHOP_API_TOKEN", "s3cr3t-value")
    undo_journal.env.cache_clear()
    open_undo(UndoRequest("PUT", "keys/1", "key AQA 1", {"token": "s3cr3t-value"}), "shop", "none", "spec › test")
    text = "".join(file.read_text(encoding="utf-8") for file in JOURNAL.glob("*.jsonl"))
    assert "s3cr3t-value" not in text and "${SHOP_API_TOKEN}" in text


class Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def test_the_cleanup_reports_what_failed_or_ran_late_and_never_raises():
    clock = Clock()
    ran: list[str] = []

    def answered(status, took=0.0, name=""):
        def step(_limit):
            ran.append(name)
            clock.now += took
            return status

        return step

    def broken(_limit):
        raise RuntimeError("connect ECONNREFUSED")

    problems = run_undos([answered(204, name="first"), answered(404, name="gone"), broken, answered(500, name="refused"), answered(204, 12, "slow")], clock)
    assert ran == ["slow", "refused", "gone", "first"], "newest first; the broken one in its turn"
    assert problems == ["an undo took over 10 s", "an undo answered 500", "connect ECONNREFUSED"]


def test_all_of_a_tests_undos_share_40_seconds_and_what_is_left_is_reported_unrun():
    clock = Clock()

    def slow(_limit):
        clock.now += 39.5
        return 204

    problems = run_undos([lambda _limit: pytest.fail("never run"), slow], clock)
    assert problems == ["an undo took over 10 s", "no time left for an undo"]
    assert answer_problem(type("Answer", (), {"status": 409})()) == "an undo answered 409"
    assert answer_problem(time) is None, "an add step's own result says nothing"
