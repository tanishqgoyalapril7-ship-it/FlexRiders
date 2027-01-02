import os

from sqlalchemy import create_engine, inspect
from sqlalchemy.pool import NullPool
from sqlalchemy.orm import declarative_base, sessionmaker
from app.core.config import settings

database_url = settings.DATABASE_URL
# Supabase/Heroku hand out "postgres://" URLs, which SQLAlchemy 2 no longer accepts.
if database_url.startswith("postgres://"):
    database_url = database_url.replace("postgres://", "postgresql://", 1)
# Name the driver we install (psycopg2): newer SQLAlchemy versions default "postgresql://" to psycopg 3.
if database_url.startswith("postgresql://"):
    database_url = database_url.replace("postgresql://", "postgresql+psycopg2://", 1)

def engine_options(url: str, production: bool, always_on: bool):
    """(pool_args, connect_args) for create_engine.

    production: VERCEL=1 (the name is historical: it means "production"). always_on: an always-running
    server (Render sets RENDER=true). Only real serverless hosting skips the pool: on an always-running
    server a fresh database connection per request costs ~0.3-0.6 s of TCP/TLS/login before the first query."""
    if url.startswith("sqlite"):
        return {}, {"check_same_thread": False}
    if production and not always_on:
        # Serverless: many short-lived instances. Don't hold idle connections; use Supabase's transaction
        # pooler (port 6543) in DATABASE_URL so each request borrows a pooled connection.
        return {"poolclass": NullPool}, {"connect_timeout": 15}
    # Supabase's session pooler allows 15 clients per project. Use up to 13 and leave 2 for the cron jobs,
    # scripts and psql. 8 (5+3) was too few on Render free's 0.15 CPU: on 2 Jan 2027 requests held
    # connections long enough that a third of them timed out waiting, where per-request connections
    # (up to 15) had served the same traffic without errors.
    # A request waits at most 10s for a free connection, so slow periods fail fast instead of piling up.
    return {"pool_size": 10, "max_overflow": 3, "pool_recycle": 300, "pool_timeout": 10}, {"connect_timeout": 15}


pool_args, connect_args = engine_options(database_url, bool(settings.VERCEL), bool(os.environ.get("RENDER")))

engine = create_engine(
    database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
    **pool_args,
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def lock_down_public_api():
    """On Supabase, every table in the public schema is exposed through its REST API
    (readable with the publishable key). Enabling RLS with no policies blocks that API,
    while this backend keeps full access as the table owner."""
    if engine.dialect.name != "postgresql":
        return
    with engine.begin() as conn:
        # Only tables still missing RLS: ALTER TABLE takes a lock, so running it on every table at
        # every (re)start is slow and can time out against a busy database.
        unprotected = {
            name
            for (name,) in conn.exec_driver_sql(
                "select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace "
                "where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity"
            )
        }
        for table in Base.metadata.sorted_tables:
            if table.name in unprotected:
                conn.exec_driver_sql(f'ALTER TABLE "{table.name}" ENABLE ROW LEVEL SECURITY')


def ensure_indexes():
    """create_all() skips indexes on tables that already exist; create any that are missing."""
    for table in Base.metadata.sorted_tables:
        for index in table.indexes:
            index.create(bind=engine, checkfirst=True)


def add_missing_columns():
    """create_all() creates new tables but never alters existing ones, so add any columns
    introduced after a table was first created. Only ever adds nullable columns."""
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not inspector.has_table(table.name):
                continue
            existing = {c["name"] for c in inspector.get_columns(table.name)}
            for column in table.columns:
                if column.name in existing:
                    continue
                ddl = f'ALTER TABLE "{table.name}" ADD COLUMN "{column.name}" {column.type.compile(dialect=engine.dialect)}'
                for fk in column.foreign_keys:
                    ddl += f' REFERENCES "{fk.column.table.name}" ("{fk.column.name}")'
                conn.exec_driver_sql(ddl)
