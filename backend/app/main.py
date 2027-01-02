import hmac
import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from app.core.config import settings
from app.core.database import Base, SessionLocal, engine, lock_down_public_api, add_missing_columns, ensure_indexes
from app.api.v1.api import api_router
from app.services import city_service, slot_reminder_service, storage_service, whatsapp_api_service
from app.services.campaign_service import backfill_live_dates

_migrate = settings.RUN_STARTUP_MIGRATIONS.lower()
if _migrate == "true" or (_migrate != "false" and not settings.VERCEL):
    # Create new tables/columns/indexes and keep the public REST API locked (see core/database.py).
    Base.metadata.create_all(bind=engine)
    add_missing_columns()
    ensure_indexes()
    lock_down_public_api()
    backfill_live_dates()

app = FastAPI(
    title=settings.PROJECT_NAME,
    # The interactive API docs and schema are for development only: hosted, they would publish a map of
    # every endpoint.
    openapi_url=None if settings.VERCEL else f"{settings.API_V1_STR}/openapi.json",
    docs_url=None if settings.VERCEL else "/docs",
    redoc_url=None if settings.VERCEL else "/redoc",
    description="Production REST API for FlexRiders Rider Management & Payment Tracking Platform",
    version="1.0.0",
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def origin_guard(request, call_next):
    """With ORIGIN_SECRET set, only requests that came through the Cloudflare Worker (which adds the secret
    header and sets X-Forwarded-For from Cloudflare) are served. Direct calls to the hosting address could
    otherwise fake X-Forwarded-For and dodge the per-address login and SMS limits. /health stays open."""
    secret = settings.ORIGIN_SECRET
    if secret and request.url.path != "/health":
        if not hmac.compare_digest(request.headers.get("x-origin-secret", "").encode(), secret.encode()):
            return JSONResponse({"detail": "Please use https://flexriders.in"}, status_code=403)
    return await call_next(request)


@app.middleware("http")
async def admin_city(request, call_next):
    """The admin panel's selected city (X-City-Id) for this request: filters admin lists, defaults new records."""
    token = city_service.set_request_city(request.headers.get("x-city-id"))
    try:
        return await call_next(request)
    finally:
        city_service.reset_request_city(token)


@app.middleware("http")
async def security_headers(request, call_next):
    """Browser hardening on every API response: no MIME sniffing, never framed, no referrer leaks."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


# Include API v1 Router
app.include_router(api_router, prefix=settings.API_V1_STR)

# Uploaded campaign banners and daily proof photos: local folder, or the private Supabase bucket via a
# short-lived signed link (the stored "/uploads/..." paths are the same either way).
@app.get("/uploads/selfies/{path:path}", include_in_schema=False)
@app.get("/uploads/rider-documents/{path:path}", include_in_schema=False)
def private_upload(path: str):
    """Driver selfies and identity/vehicle documents are never public (registered before the /uploads
    handlers so it always wins); they're served only through authenticated endpoints."""
    raise HTTPException(status_code=404, detail="File not found")


if storage_service.remote():

    @app.get("/uploads/{path:path}", include_in_schema=False)
    def uploaded_file(path: str):
        if storage_service.is_private(path):
            raise HTTPException(status_code=404, detail="File not found")
        url = storage_service.signed_url(path)
        if not url:
            raise HTTPException(status_code=404, detail="File not found")
        return RedirectResponse(url, status_code=302)

elif os.path.isdir(settings.UPLOAD_DIR):
    app.mount("/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")


@app.on_event("startup")
def start_slot_reminders():
    # Photo slot open / closing-soon notifications (and campaigns going live on their start date).
    slot_reminder_service.start_background_loop(SessionLocal)
    # Official WhatsApp Business API sends queued from the dashboard (only when the API is connected).
    whatsapp_api_service.start_background_loop(SessionLocal)


@app.get("/", include_in_schema=False)
def root_redirect():
    return RedirectResponse(url="/docs")


@app.get("/health", tags=["Health"])
async def health_check():
    # async: answered on the event loop, so Render's 5-second health check still gets a reply when every
    # worker thread is busy waiting on the database (a sync handler queued behind them and got the server restarted).
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": "1.0.0",
    }
