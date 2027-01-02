"""Which connection pool the server uses: none on serverless hosting, a small pool on an always-on server."""
from sqlalchemy.pool import NullPool

from app.core.database import engine_options

PG = "postgresql+psycopg2://u:p@db.example:5432/postgres"


def test_serverless_production_opens_a_connection_per_request():
    pool, connect = engine_options(PG, production=True, always_on=False)
    assert pool == {"poolclass": NullPool}
    assert connect["connect_timeout"] == 15


def test_always_on_production_keeps_a_small_pool():
    # Render: VERCEL=1 marks production, RENDER=true marks an always-running server.
    pool, _ = engine_options(PG, production=True, always_on=True)
    assert "poolclass" not in pool
    assert pool["pool_size"] + pool["max_overflow"] < 15  # Supabase session pooler: 15 clients per project
    assert pool["pool_recycle"] and pool["pool_timeout"]


def test_local_development_keeps_a_small_pool_and_sqlite_needs_none():
    assert "pool_size" in engine_options(PG, production=False, always_on=False)[0]
    assert engine_options("sqlite:///x.db", production=True, always_on=False) == ({}, {"check_same_thread": False})
