"""Rider IDs are handed out one at a time on PostgreSQL, so simultaneous sign-ups can't get the same SR number."""
from types import SimpleNamespace

from app.services import rider_service


class _FakeQuery:
    def __init__(self, last):
        self.last = last

    def order_by(self, *_):
        return self

    def first(self):
        return self.last


class _FakeSession:
    def __init__(self, dialect, last):
        self.dialect, self.last, self.executed = dialect, last, []

    def get_bind(self):
        return SimpleNamespace(dialect=SimpleNamespace(name=self.dialect))

    def execute(self, statement, params=None):
        self.executed.append((str(statement), params))

    def query(self, *_):
        # The lock must already be held when the last rider is read.
        self.read_after_lock = bool(self.executed)
        return _FakeQuery(self.last)


def test_postgres_takes_the_lock_before_reading_the_last_id():
    db = _FakeSession("postgresql", SimpleNamespace(rider_id="SR-000258", id=258))
    assert rider_service.generate_next_rider_id(db) == "SR-000259"
    assert db.executed == [("SELECT pg_advisory_xact_lock(:key)", {"key": rider_service.RIDER_ID_LOCK})]
    assert db.read_after_lock


def test_sqlite_needs_no_lock():
    db = _FakeSession("sqlite", None)
    assert rider_service.generate_next_rider_id(db) == "SR-000001"
    assert db.executed == []
