"""One PDF that hangs while its text is read must cost only that PDF, not the rest of the batch."""
import queue

from app.services import batch_text
from app.services.batch_text import _drive_rounds


def _ok(label: str) -> dict:
    return {"ok": True, "pages": 1, "text": label, "text_status": "readable", "reason": ""}


class _ScriptedRound:
    """Stands in for a worker process: replays results, then hangs (raises Empty) or finishes."""

    def __init__(self, events, log, positions, ready=True):
        # A real worker says "ready" once it has started; only then does the per-file clock begin.
        self._events = ([("ready", None, None)] if ready else []) + list(events)
        self.stopped = False
        log.append(list(positions))

    def get(self, timeout):
        if not self._events:
            raise queue.Empty
        event = self._events.pop(0)
        if event == "hang":
            raise queue.Empty
        return event

    def stop(self):
        self.stopped = True


def _make_rounds(scripts):
    log: list[list[int]] = []
    rounds: list[_ScriptedRound] = []
    pending = list(scripts)

    def make_round(positions):
        created = _ScriptedRound(pending.pop(0)(positions), log, positions)
        rounds.append(created)
        return created

    return make_round, log, rounds


def test_a_hung_file_is_the_only_one_lost():
    def first(positions):  # reads files 0 and 1, then hangs on file 2
        return [("item", 0, _ok("a")), ("item", 1, _ok("b")), "hang"]

    def second(positions):  # the restarted worker is given only the files after the stuck one: 3 and 4
        assert positions == [3, 4]
        return [("item", 0, _ok("d")), ("item", 1, _ok("e")), ("done", None, None)]

    make_round, log, rounds = _make_rounds([first, second])
    ticks = []
    results = _drive_rounds(5, make_round, on_tick=lambda: ticks.append(1), timeout=1)

    assert [r["text"] for r in results] == ["a", "b", "", "d", "e"]
    assert results[2]["text_status"] == "unreadable" and "too long" in results[2]["reason"]
    assert [r["text_status"] for r in results if r is not results[2]] == ["readable"] * 4
    assert log == [[0, 1, 2, 3, 4], [3, 4]]
    assert all(r.stopped for r in rounds)  # every worker is stopped, none left running
    assert len(ticks) == 4


def test_several_hung_files_each_cost_one_restart():
    def first(positions):
        return ["hang"]  # file 0 hangs at once

    def second(positions):
        assert positions == [1, 2, 3]
        return [("item", 0, _ok("b")), "hang"]  # file 2 hangs

    def third(positions):
        assert positions == [3]
        return [("item", 0, _ok("d")), ("done", None, None)]

    make_round, _log, _rounds = _make_rounds([first, second, third])
    results = _drive_rounds(4, make_round, on_tick=None, timeout=1)
    assert [r["text_status"] for r in results] == ["unreadable", "readable", "unreadable", "readable"]


def test_a_clean_run_needs_one_worker():
    def only(positions):
        return [("item", i, _ok(str(i))) for i in range(len(positions))] + [("done", None, None)]

    make_round, log, _rounds = _make_rounds([only])
    results = _drive_rounds(3, make_round, on_tick=None, timeout=1)
    assert [r["text"] for r in results] == ["0", "1", "2"] and len(log) == 1


def test_a_worker_that_stops_without_finishing_does_not_loop_forever():
    def only(positions):
        return [("item", 0, _ok("a")), ("done", None, None)]  # says it is done after one of three

    make_round, log, _rounds = _make_rounds([only])
    results = _drive_rounds(3, make_round, on_tick=None, timeout=1)
    assert results[0]["text"] == "a" and [r["text_status"] for r in results[1:]] == ["unreadable", "unreadable"]
    assert len(log) == 1


def test_a_worker_that_never_starts_fails_once_instead_of_being_restarted_forever():
    made = []

    def make_round(positions):
        made.append(positions)
        return _ScriptedRound(["hang"], [], positions, ready=False)  # says nothing at all

    results = _drive_rounds(50, make_round, on_tick=None, timeout=1, startup_timeout=1)
    assert len(made) == 1
    assert all(r["text_status"] == "unreadable" and "did not start" in r["reason"] for r in results)


def test_the_first_message_is_given_the_longer_start_up_time():
    waits = []

    class Round:
        def __init__(self):
            self.events = [("ready", None, None), ("item", 0, _ok("a")), ("done", None, None)]

        def get(self, timeout):
            waits.append(timeout)
            return self.events.pop(0)

        def stop(self):
            pass

    _drive_rounds(1, lambda positions: Round(), on_tick=None, timeout=10, startup_timeout=60)
    assert waits == [60, 10, 10]


def test_the_number_of_restarts_is_bounded():
    made = []

    def make_round(positions):
        made.append(positions)
        return _ScriptedRound(["hang"], [], positions)

    results = _drive_rounds(500, make_round, on_tick=None, timeout=1, max_rounds=5)
    assert len(made) == 5
    assert all(r["text_status"] == "unreadable" for r in results)


def test_real_pdfs_are_read_end_to_end():
    """The real worker process: a readable PDF, an empty PDF and a file that is not a PDF."""
    import io

    from reportlab.pdfgen import canvas

    buffer = io.BytesIO()
    page = canvas.Canvas(buffer)
    page.drawString(72, 720, "Jean Claude Niyonzima")
    page.save()
    blank = io.BytesIO()
    empty = canvas.Canvas(blank)
    empty.showPage()
    empty.save()

    results = batch_text.extract_pdf_batch([buffer.getvalue(), blank.getvalue(), b"not a pdf at all"])
    assert results[0]["text_status"] == "readable" and "Niyonzima" in results[0]["text"]
    assert results[1]["text_status"] == "no_text"
    assert results[2]["text_status"] == "unreadable"
