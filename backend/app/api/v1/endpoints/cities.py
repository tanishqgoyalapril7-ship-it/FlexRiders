"""Cities for the admin city switcher: list, add, rename, mark Live / Coming soon, remove an unused one, and move a
rider, brand or campaign to another city."""
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_admin
from app.core.database import get_db
from app.models.all_models import Brand, City, Rider, User
from app.models.campaign_models import Campaign
from app.services import city_service as cs
from app.services.audit_service import log_admin_action

admin_router = APIRouter()


class CityIn(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    state: Optional[str] = Field(None, max_length=80)
    status: Literal["LIVE", "COMING_SOON"] = "LIVE"


class CityPatch(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=80)
    state: Optional[str] = Field(None, max_length=80)
    status: Optional[Literal["LIVE", "COMING_SOON"]] = None


class AssignIn(BaseModel):
    kind: Literal["rider", "brand", "campaign"]
    id: int
    city_id: Optional[int] = None  # None = no city


MODELS = {"rider": Rider, "brand": Brand, "campaign": Campaign}


def _clean(name: str) -> str:
    return " ".join(name.split()).strip()


def _taken(db: Session, name: str, except_id=None) -> bool:
    q = db.query(City).filter(func.lower(City.name) == name.lower())
    if except_id:
        q = q.filter(City.id != except_id)
    return db.query(q.exists()).scalar()


@admin_router.get("")
def list_cities(db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    return cs.list_cities(db)


@admin_router.post("")
def add_city(data: CityIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    name = _clean(data.name)
    if _taken(db, name):
        raise HTTPException(400, f"{name} is already in the list.")
    city = City(name=name, state=_clean(data.state or "") or None, status=data.status)
    db.add(city)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="CITY_ADDED", target_type="CITY", target_id=str(city.id),
                     details=f"City {city.name} added ({'Live' if city.status == cs.LIVE else 'Coming soon'})")
    return cs.city_dict(city)


@admin_router.put("/assign")
def assign_city(data: AssignIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    obj = db.get(MODELS[data.kind], data.id)
    if obj is None:
        raise HTTPException(404, f"That {data.kind} was not found.")
    if data.city_id is not None and db.get(City, data.city_id) is None:
        raise HTTPException(400, "That city was not found.")
    before = cs.name_of(db, obj.city_id) or "No city"
    obj.city_id = data.city_id
    db.commit()
    after = cs.name_of(db, obj.city_id) or "No city"
    label = getattr(obj, "full_name", None) or getattr(obj, "name", None) or f"#{obj.id}"
    log_admin_action(db=db, admin_user=admin, action="CITY_CHANGED", target_type=data.kind.upper(), target_id=str(obj.id),
                     details=f"{data.kind.title()} {label}: city {before} → {after}")
    return {"kind": data.kind, "id": obj.id, "city_id": obj.city_id, "city": cs.name_of(db, obj.city_id)}


@admin_router.put("/{city_id}")
def update_city(city_id: int, data: CityPatch, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    city = db.get(City, city_id)
    if city is None:
        raise HTTPException(404, "City not found.")
    changes = []
    if data.name is not None and _clean(data.name) != city.name:
        name = _clean(data.name)
        if _taken(db, name, city.id):
            raise HTTPException(400, f"{name} is already in the list.")
        changes.append(f"renamed {city.name} → {name}")
        city.name = name
    if data.state is not None and (_clean(data.state) or None) != city.state:
        city.state = _clean(data.state) or None
        changes.append(f"state {city.state or '—'}")
    if data.status is not None and data.status != city.status:
        city.status = data.status
        changes.append("now Live" if data.status == cs.LIVE else "now Coming soon")
    db.commit()
    if changes:
        log_admin_action(db=db, admin_user=admin, action="CITY_UPDATED", target_type="CITY", target_id=str(city.id),
                         details=f"City {city.name}: " + ", ".join(changes))
    return cs.city_dict(city)


@admin_router.delete("/{city_id}")
def delete_city(city_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    city = db.get(City, city_id)
    if city is None:
        raise HTTPException(404, "City not found.")
    used = {k: db.query(m).filter(m.city_id == city.id).count() for k, m in (("riders", Rider), ("brands", Brand), ("campaigns", Campaign))}
    if any(used.values()):
        parts = ", ".join(f"{n} {k}" for k, n in used.items() if n)
        raise HTTPException(400, f"{city.name} still has {parts}. Move them to another city first, or mark it Coming soon.")
    name = city.name
    db.delete(city)
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="CITY_REMOVED", target_type="CITY", target_id=str(city_id), details=f"City {name} removed")
    return {"ok": True}
