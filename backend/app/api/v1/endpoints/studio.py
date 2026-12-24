"""Brand Studio (admin only), three tools:
- Photo mockups: real photos of a rider / auto with print areas (4 corner points each) where a brand's
  artwork is placed in perspective (jacket back, chest, rear flex).
- 360° spins: 24-36 real photos taken around a rider or an auto, played as a drag-to-spin view.
- 3D: GLB models of a rider and a vehicle, with the brand on the T-shirt and on the rear flex. The model files live in a PRIVATE storage folder; only an authenticated admin
gets a short-lived link to them (riders, brands and the public get 401/403, even with the exact URL).

Settings (which file is current, logo and flex placement) are one small JSON file in the same private folder,
so no database table is needed.
"""
import json
import re
import uuid
from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.api.deps import get_current_admin
from app.core.database import get_db
from app.models.all_models import User
from app.services import storage_service as storage
from app.services.audit_service import log_admin_action
from sqlalchemy.orm import Session

router = APIRouter()

KINDS = ("rider", "vehicle", "bike")  # rider = the person; bike = the motorbike the person sits on
SPIN_KINDS = ("rider", "vehicle")
CONFIG_PATH = f"{storage.STUDIO_FOLDER}/studio.json"
PATH_RE = re.compile(rf"^/uploads/{storage.STUDIO_FOLDER}/(rider|vehicle|bike)-[0-9a-f]{{32}}\.glb$")
PHOTO_FOLDER = "studio-photos"
PHOTO_RE = re.compile(rf"^/uploads/{PHOTO_FOLDER}/[0-9a-f]{{32}}\.jpg$")
MAX_PHOTO_BYTES = 8 * 1024 * 1024
MAX_SCENES = 40
MAX_FRAMES = 72


def _kind(kind: str) -> str:
    if kind not in KINDS:
        raise HTTPException(status_code=404, detail="Unknown model.")
    return kind


def _read_config() -> dict:
    try:
        raw = storage.read(storage.PREFIX + CONFIG_PATH)
    except storage.StorageError:
        raw = None
    try:
        data = json.loads(raw) if raw else {}
    except ValueError:
        data = {}
    config = {k: data.get(k) for k in KINDS}
    config["scenes"] = data.get("scenes") or []
    config["spins"] = {k: (data.get("spins") or {}).get(k) or [] for k in SPIN_KINDS}
    return config


def _write_config(config: dict) -> None:
    try:
        storage.put(CONFIG_PATH, json.dumps(config).encode(), "application/json")
    except storage.StorageError as e:
        raise HTTPException(status_code=503, detail=str(e))


def _model_view(kind: str, entry: Optional[dict]) -> Optional[dict]:
    if not entry or not entry.get("path"):
        return None
    if storage.remote():
        url = storage.signed_url(entry["path"][len(storage.PREFIX):], expires_in=600)
        if not url:
            return None
        auth = False
    else:
        url, auth = f"/api/v1/admin/studio/{kind}/file", True  # Local development: served by the API (admin token)
    return {
        "url": url, "needs_auth": auth, "filename": entry.get("filename"), "size": entry.get("size"),
        "uploaded_at": entry.get("uploaded_at"), "uploaded_by": entry.get("uploaded_by"), "placement": entry.get("placement") or {},
    }


def _check(size: int, filename: str) -> None:
    if not filename.lower().endswith(".glb"):
        raise HTTPException(status_code=400, detail="Upload a .glb file (binary glTF). Convert FBX/OBJ to GLB first.")
    if size <= 0 or size > storage.MAX_GLB_BYTES:
        raise HTTPException(status_code=400, detail="The model must be 50 MB or smaller. Compress it (e.g. Draco) and try again.")


def _set_model(kind: str, path: str, filename: str, size: int, admin: User, db: Session) -> dict:
    config = _read_config()
    old = config.get(kind) or {}
    config[kind] = {
        "path": path, "filename": filename[:120], "size": size, "uploaded_at": datetime.utcnow().isoformat() + "Z",
        "uploaded_by": admin.email or admin.phone, "placement": {},  # A new model starts from automatic placement
    }
    _write_config(config)
    if old.get("path") and old["path"] != path:
        storage.delete(old["path"])
    log_admin_action(db, admin, "STUDIO_MODEL_SET", "STUDIO", kind, f"{filename} ({round(size / 1048576, 1)} MB)")
    return _model_view(kind, config[kind])


class UploadRequest(BaseModel):
    filename: str = Field(..., max_length=200)
    size: int


class ConfirmRequest(UploadRequest):
    path: str = Field(..., max_length=300)


class Placement(BaseModel):
    """Where the brand goes on the model (fractions of the model's size; set with the sliders)."""
    facing: Optional[str] = Field(None, pattern="^(front|back)$")  # Which way the model's face/front points
    back_height: Optional[float] = Field(None, ge=0, le=1)
    back_size: Optional[float] = Field(None, ge=0.02, le=1)
    chest_height: Optional[float] = Field(None, ge=0, le=1)
    chest_size: Optional[float] = Field(None, ge=0.01, le=1)
    chest_side: Optional[float] = Field(None, ge=-0.5, le=0.5)
    flex_height: Optional[float] = Field(None, ge=0, le=1)
    flex_width: Optional[float] = Field(None, ge=0.05, le=1.2)
    flex_aspect: Optional[float] = Field(None, ge=0.2, le=3)
    flex_inset: Optional[float] = Field(None, ge=-0.5, le=0.5)
    scale: Optional[float] = Field(None, ge=0.01, le=100)
    rotate_y: Optional[float] = Field(None, ge=-360, le=360)
    # Which prints are shown
    back_logo: Optional[bool] = None
    tint_top: Optional[bool] = None
    chest_left: Optional[bool] = None
    chest_right: Optional[bool] = None
    flex_back: Optional[bool] = None
    flex_left: Optional[bool] = None
    flex_right: Optional[bool] = None
    # Side flexes on the auto's canopy (fractions of the vehicle's size)
    side_length: Optional[float] = Field(None, ge=0.05, le=0.9)
    side_height: Optional[float] = Field(None, ge=0.05, le=0.8)
    side_z: Optional[float] = Field(None, ge=0, le=1)
    side_y: Optional[float] = Field(None, ge=0, le=1)
    # Riding pose of the person on the bike (metres / degrees)
    seat_forward: Optional[float] = Field(None, ge=-1, le=1)
    seat_lift: Optional[float] = Field(None, ge=-0.5, le=0.5)
    grip_forward: Optional[float] = Field(None, ge=-1, le=1.5)
    grip_height: Optional[float] = Field(None, ge=0.3, le=2)
    grip_width: Optional[float] = Field(None, ge=0.1, le=1)
    peg_forward: Optional[float] = Field(None, ge=-1, le=1)
    peg_height: Optional[float] = Field(None, ge=0, le=1)
    lean: Optional[float] = Field(None, ge=-30, le=60)


def _photo_urls(paths: List[str]) -> dict:
    """Short-lived links to private photos (hosted), or the admin-only API route (local development)."""
    if not paths:
        return {}
    if storage.remote():
        signed = storage.signed_urls([p[len(storage.PREFIX):] for p in paths], expires_in=1800)
        return {p: signed.get(p[len(storage.PREFIX):]) for p in paths}
    return {p: f"/api/v1/admin/studio/photo?path={p}" for p in paths}


@router.get("")
def studio(admin: User = Depends(get_current_admin)):
    config = _read_config()
    paths = [s["photo"] for s in config["scenes"]] + [f for k in SPIN_KINDS for f in config["spins"][k]]
    urls = _photo_urls(paths)
    return {
        **{kind: _model_view(kind, config.get(kind)) for kind in KINDS},
        "photos_need_auth": not storage.remote(),
        "scenes": [{**s, "photo_url": urls.get(s["photo"])} for s in config["scenes"]],
        "spins": {k: [urls.get(f) for f in config["spins"][k]] for k in SPIN_KINDS},
    }


# --------------------------------------------------------------------------- photos (mockups and spins)

class PhotoUploadRequest(BaseModel):
    size: int


@router.post("/photos/upload-url")
def photo_upload_url(data: PhotoUploadRequest, admin: User = Depends(get_current_admin)):
    """A one-time link the browser uploads one (already resized) JPEG to, straight to private storage."""
    if data.size <= 0 or data.size > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=400, detail="Each photo must be 8 MB or smaller.")
    if not storage.remote():
        return {"mode": "API", "upload_url": None, "path": None}
    path = f"{PHOTO_FOLDER}/{uuid.uuid4().hex}.jpg"
    try:
        return {"mode": "DIRECT", "upload_url": storage.signed_upload_url(path), "path": storage.PREFIX + path}
    except storage.StorageError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/photos/file")
async def photo_upload_file(photo: UploadFile = File(...), admin: User = Depends(get_current_admin)):
    """Local development upload (hosted uploads go straight to storage via /photos/upload-url)."""
    if storage.remote():
        raise HTTPException(status_code=400, detail="Upload with the direct upload link (/photos/upload-url).")
    content = await photo.read(MAX_PHOTO_BYTES + 1)
    if len(content) > MAX_PHOTO_BYTES or content[:3] != b"\xff\xd8\xff":
        raise HTTPException(status_code=400, detail="Upload a JPEG photo of 8 MB or smaller.")
    return {"path": storage.put(f"{PHOTO_FOLDER}/{uuid.uuid4().hex}.jpg", content, "image/jpeg")}


@router.get("/photo")
def photo_file(path: str, admin: User = Depends(get_current_admin)):
    """Local development only: a studio photo's bytes, admins only."""
    if storage.remote() or not PHOTO_RE.match(path):
        raise HTTPException(status_code=404, detail="Photo not found.")
    content = storage.read(path)
    if content is None:
        raise HTTPException(status_code=404, detail="Photo not found.")
    return Response(content=content, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=600"})


def _drop_unused(old: List[str], new: List[str]) -> None:
    for path in set(old) - set(new):
        storage.delete(path)


class PrintArea(BaseModel):
    type: str = Field(..., pattern="^(back|chest|flex)$")
    quad: List[List[float]] = Field(..., min_length=4, max_length=4)  # 4 corners (x, y), 0-1 of the photo


class Scene(BaseModel):
    id: str = Field(..., pattern="^[a-z0-9]{6,32}$")
    title: str = Field(..., min_length=1, max_length=60)
    kind: str = Field(..., pattern="^(rider|vehicle)$")
    photo: str = Field(..., max_length=200)
    width: int = Field(..., ge=100, le=10000)
    height: int = Field(..., ge=100, le=10000)
    areas: List[PrintArea] = Field(default_factory=list, max_length=4)


class ScenesIn(BaseModel):
    scenes: List[Scene] = Field(default_factory=list, max_length=MAX_SCENES)


@router.put("/scenes")
def save_scenes(data: ScenesIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Saves every mockup scene (photo + print areas). Photos no longer used are deleted."""
    for scene in data.scenes:
        if not PHOTO_RE.match(scene.photo):
            raise HTTPException(status_code=400, detail="A scene's photo wasn't uploaded properly. Please add it again.")
        for area in scene.areas:
            if any(len(pt) != 2 or not all(-0.5 <= v <= 1.5 for v in pt) for pt in area.quad):
                raise HTTPException(status_code=422, detail="A print area's corners are outside the photo.")
    config = _read_config()
    old = [s["photo"] for s in config["scenes"]]
    config["scenes"] = [s.model_dump() for s in data.scenes]
    _write_config(config)
    _drop_unused(old, [s.photo for s in data.scenes])
    log_admin_action(db, admin, "STUDIO_SCENES_SAVED", "STUDIO", "scenes", f"{len(data.scenes)} mockup scene(s)")
    return {"scenes": len(data.scenes)}


class SpinIn(BaseModel):
    frames: List[str] = Field(default_factory=list, max_length=MAX_FRAMES)


@router.put("/spins/{kind}")
def save_spin(kind: str, data: SpinIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Saves a 360° spin: the photos in order around the subject. An empty list removes it."""
    _kind(kind)
    if any(not PHOTO_RE.match(f) for f in data.frames):
        raise HTTPException(status_code=400, detail="A photo wasn't uploaded properly. Please add the spin again.")
    config = _read_config()
    old = config["spins"][kind]
    config["spins"][kind] = data.frames
    _write_config(config)
    _drop_unused(old, data.frames)
    log_admin_action(db, admin, "STUDIO_SPIN_SAVED", "STUDIO", kind, f"{len(data.frames)} photo(s)")
    return {"frames": len(data.frames)}


@router.post("/{kind}/upload-url")
def studio_upload_url(kind: str, data: UploadRequest, admin: User = Depends(get_current_admin)):
    """Step 1: a one-time link the admin's browser uploads the GLB to (straight to private storage)."""
    _kind(kind)
    _check(data.size, data.filename)
    if not storage.remote():
        return {"mode": "API", "upload_url": None, "path": None}
    path = f"{storage.STUDIO_FOLDER}/{kind}-{uuid.uuid4().hex}.glb"
    try:
        return {"mode": "DIRECT", "upload_url": storage.signed_upload_url(path), "path": storage.PREFIX + path}
    except storage.StorageError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/{kind}/confirm")
def studio_confirm(kind: str, data: ConfirmRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Step 2: after the browser upload, the file becomes the current model."""
    _kind(kind)
    _check(data.size, data.filename)
    match = PATH_RE.match(data.path.strip())
    if not match or match.group(1) != kind or not storage.exists(data.path.strip()):
        raise HTTPException(status_code=400, detail="The uploaded model wasn't found. Please upload it again.")
    return _set_model(kind, data.path.strip(), data.filename, data.size, admin, db)


@router.post("/{kind}/file")
async def studio_upload_file(kind: str, model: UploadFile = File(...), db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Upload through the API (local development; hosted uploads go straight to storage via /upload-url)."""
    _kind(kind)
    if storage.remote():
        raise HTTPException(status_code=400, detail="Upload with the direct upload link (/upload-url).")
    content = await model.read(storage.MAX_GLB_BYTES + 1)
    _check(len(content), model.filename or "")
    if content[:4] != b"glTF":
        raise HTTPException(status_code=400, detail="This isn't a valid .glb file.")
    path = storage.put(f"{storage.STUDIO_FOLDER}/{kind}-{uuid.uuid4().hex}.glb", content, storage.GLB_TYPE)
    return _set_model(kind, path, model.filename or f"{kind}.glb", len(content), admin, db)


@router.get("/{kind}/file")
def studio_file(kind: str, admin: User = Depends(get_current_admin)):
    """Local development only: the model's bytes, admins only (hosted, admins get a signed link instead)."""
    _kind(kind)
    entry = _read_config().get(kind)
    if storage.remote() or not entry:
        raise HTTPException(status_code=404, detail="No model.")
    content = storage.read(entry["path"])
    if content is None:
        raise HTTPException(status_code=404, detail="The model file is missing.")
    return Response(content=content, media_type=storage.GLB_TYPE, headers={"Cache-Control": "private, no-store"})


@router.put("/{kind}/placement")
def studio_placement(kind: str, data: Placement, admin: User = Depends(get_current_admin)):
    _kind(kind)
    config = _read_config()
    if not config.get(kind):
        raise HTTPException(status_code=404, detail="Upload a model first.")
    config[kind]["placement"] = {k: v for k, v in data.model_dump().items() if v is not None}
    _write_config(config)
    return _model_view(kind, config[kind])


@router.delete("/{kind}")
def studio_remove(kind: str, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    _kind(kind)
    config = _read_config()
    entry = config.get(kind)
    if entry:
        config[kind] = None
        _write_config(config)
        storage.delete(entry.get("path"))
        log_admin_action(db, admin, "STUDIO_MODEL_REMOVED", "STUDIO", kind, entry.get("filename"))
    return {kind: None}
