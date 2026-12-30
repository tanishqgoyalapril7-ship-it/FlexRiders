"""Cities: the admin panel's city switcher.

Riders, brands and campaigns each carry a city_id. The admin web app sends the selected city in the X-City-Id header
("" = all cities, a number = that city, "none" = records with no city yet). A middleware puts it in a context
variable; admin list endpoints call `scope()` / `apply()` to filter, and new records created while a city is selected
default to that city. Records created elsewhere (the rider app, the brand app) get their city from their own text
(a rider's city or working area, a brand's address, a campaign's area or its brand) when it names a known city.
"""
from __future__ import annotations

import re
from contextvars import ContextVar

from sqlalchemy import event
from sqlalchemy.orm import Session

from app.models.all_models import Brand, City, Rider, RiderWorkingArea
from app.models.campaign_models import Campaign

LIVE, COMING_SOON = "LIVE", "COMING_SOON"
STATUSES = (LIVE, COMING_SOON)
NO_CITY = "none"

# Other spellings people type for a city (lower case, letters and spaces only).
ALIASES = {
    "gurugram": ("gurgaon", "gurgoan", "gurugram", "gurgram", "gurugaon", "ggn"),
    "bengaluru": ("bangalore", "bengaluru", "banglore", "bangaluru", "blr"),
    "hyderabad": ("hyderabad", "hyd", "secunderabad", "hydrabad"),
    "mohali": ("mohali", "sas nagar", "sahibzada ajit singh nagar"),
    "chandigarh": ("chandigarh", "chd"),
    "rewari": ("rewari",),
    "delhi": ("delhi", "new delhi"),
    "mumbai": ("mumbai", "bombay"),
    "kolkata": ("kolkata", "calcutta"),
    "chennai": ("chennai", "madras"),
    "pune": ("pune", "poona"),
}

_selected: ContextVar[str | None] = ContextVar("admin_city", default=None)


def set_request_city(raw: str | None):
    """Called by the middleware with the X-City-Id header (None when absent)."""
    value = (raw or "").strip().lower()
    if value != NO_CITY and not value.isdigit():
        value = ""
    return _selected.set(value or None)


def reset_request_city(token):
    _selected.reset(token)


def scope():
    """None = all cities; an int = one city; NO_CITY = records without a city."""
    value = _selected.get()
    if value is None:
        return None
    return NO_CITY if value == NO_CITY else int(value)


def apply(query, column):
    """Filter a query on a city_id column by the admin's selected city."""
    s = scope()
    if s is None:
        return query
    return query.filter(column.is_(None)) if s == NO_CITY else query.filter(column == s)


def matches(city_id) -> bool:
    """Whether an already loaded record belongs to the selected city."""
    s = scope()
    if s is None:
        return True
    return city_id is None if s == NO_CITY else city_id == s


# --- Finding a city in free text ------------------------------------------------------------------------------------

def _norm(text: str | None) -> str:
    return " " + re.sub(r"[^a-z]+", " ", (text or "").lower()).strip() + " "


def _names(city: City) -> tuple[str, ...]:
    own = _norm(city.name).strip()
    return tuple({own, *ALIASES.get(own, ())})


def match_city(db: Session, *texts) -> int | None:
    """The id of the known city named in any of the texts (first text wins), e.g. "Sector 54, Gurgaon" → Gurugram."""
    cities = db.query(City).all()
    if not cities:
        return None
    for text in texts:
        hay = _norm(text)
        if not hay.strip():
            continue
        for city in cities:
            if any(f" {name} " in hay for name in _names(city)):
                return city.id
    return None


def _selected_city_id(db: Session) -> int | None:
    s = scope()
    if isinstance(s, int) and db.get(City, s):
        return s
    return None


@event.listens_for(Session, "before_flush")
def _assign_cities(db: Session, _ctx, _instances):
    """Give new riders, brands and campaigns a city: the admin's selected city, else the one their own text names."""
    with db.no_autoflush:
        for obj in list(db.new):
            if isinstance(obj, (Rider, Brand, Campaign)) and obj.city_id is None:
                city_id = _selected_city_id(db)
                if city_id is None:
                    if isinstance(obj, Rider):
                        city_id = match_city(db, obj.primary_city, obj.primary_area)
                    elif isinstance(obj, Brand):
                        city_id = match_city(db, obj.address)
                    else:
                        brand = obj.brand or (db.get(Brand, obj.brand_id) if obj.brand_id else None)
                        city_id = (brand.city_id if brand else None) or match_city(db, obj.location_area, obj.locations_data)
                obj.city_id = city_id
            elif isinstance(obj, RiderWorkingArea):
                # A rider without a city takes it from the first working area they pick ("Sector 54, Gurugram").
                rider = obj.rider or (db.get(Rider, obj.rider_id) if obj.rider_id else None)
                if rider is not None and rider.city_id is None:
                    rider.city_id = match_city(db, obj.label)


# --- Admin list of cities -------------------------------------------------------------------------------------------

def city_dict(city: City, counts: dict | None = None) -> dict:
    c = counts or {}
    return {
        "id": city.id,
        "name": city.name,
        "state": city.state,
        "status": city.status,
        "riders": c.get("riders", 0),
        "brands": c.get("brands", 0),
        "campaigns": c.get("campaigns", 0),
    }


def list_cities(db: Session) -> dict:
    from sqlalchemy import func

    def per_city(model, extra=None):
        q = db.query(model.city_id, func.count(model.id))
        if extra is not None:
            q = q.filter(extra)
        return dict(q.group_by(model.city_id).all())

    riders = per_city(Rider, Rider.archived_at.is_(None))
    brands = per_city(Brand)
    campaigns = per_city(Campaign)
    rows = [
        city_dict(c, {"riders": riders.get(c.id, 0), "brands": brands.get(c.id, 0), "campaigns": campaigns.get(c.id, 0)})
        for c in db.query(City).order_by(City.status.desc(), City.name).all()  # LIVE before COMING_SOON
    ]
    return {
        "cities": rows,
        "no_city": {"riders": riders.get(None, 0), "brands": brands.get(None, 0), "campaigns": campaigns.get(None, 0)},
    }


def name_of(db: Session, city_id) -> str | None:
    city = db.get(City, city_id) if city_id else None
    return city.name if city else None


def apply_payments(db: Session, query):
    """Payments in the selected city: a campaign payment by its campaign's city, any other payment by its rider's city."""
    from sqlalchemy import and_, or_

    from app.models.all_models import Payment

    s = scope()
    if s is None:
        return query
    campaign_ids = apply(db.query(Campaign.id), Campaign.city_id)
    rider_ids = apply(db.query(Rider.id), Rider.city_id)
    return query.filter(
        or_(
            and_(Payment.campaign_id.isnot(None), Payment.campaign_id.in_(campaign_ids)),
            and_(Payment.campaign_id.is_(None), Payment.rider_id.in_(rider_ids)),
        )
    )


def campaign_ids_query(db: Session):
    """Ids of campaigns in the selected city (a subquery), or None for all cities."""
    return None if scope() is None else apply(db.query(Campaign.id), Campaign.city_id)


def city_condition(column):
    """The selected-city condition for a city_id column, for use inside .filter() (always true for all cities)."""
    from sqlalchemy import true

    s = scope()
    if s is None:
        return true()
    return column.is_(None) if s == NO_CITY else column == s
