"""Campaign Features & Tracking Configuration: what each campaign collects from riders and shows its brand.

Every campaign has its own configuration (CampaignFeatureConfig, one row per campaign); there is no global
switch. A campaign without a row behaves exactly as campaigns did before configurations existed, so every
default below is today's behaviour.

Admins always see everything for every campaign. The "brand_*" switches decide what that campaign's brand
sees in the Brand Portal; a rider's mobile number, payment details and documents are never shown to brands.
The other switches change what riders are asked for and what the server accepts: they are enforced here
and in campaign_service / route_service, not only hidden in the apps.
"""
import json
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.campaign_models import Campaign, CampaignFeatureConfig, PhotoSlot

# (key, label, description, default). Defaults are the behaviour before configurations existed.
GROUPS = [
    {
        "key": "rider_info",
        "label": "Rider information",
        "description": "What the brand sees about each rider in the Brand Portal. Admins always see everything. "
        "Mobile numbers, payment details and documents are never shown to brands.",
        "features": [
            ("brand_rider_name", "Rider name", "The rider's name on rider lists, photos and routes.", True),
            ("brand_rider_id", "Rider ID", "The FlexRiders rider ID (for example FR-00012).", True),
            ("brand_vehicle_type", "Vehicle type", "Bike, auto, cycle and so on.", False),
            ("brand_vehicle_number", "Vehicle registration number", "The number plate of the rider's vehicle.", False),
        ],
    },
    {
        "key": "photo_proof",
        "label": "Photo & proof tracking",
        "description": "How riders prove they ran the campaign each day. Choose the photo slots below.",
        "features": [
            ("camera_only", "Camera-only photo capture", "Riders must take each photo with the camera; gallery uploads are blocked.", True),
            ("admin_approval", "Admin photo approval",
             "An admin approves or rejects every photo. When off, photos count as approved as soon as they're uploaded.", True),
            ("photo_location", "Photo location (GPS)",
             "The app records where each photo was taken. Riders are asked for location permission when they take the photo.", False),
            ("brand_photos", "Brand sees approved photos", "Approved proof photos appear in the Brand Portal.", True),
            ("brand_photo_time", "Brand sees photo time", "The time each photo was taken, shown with the photo.", True),
            ("brand_photo_location", "Brand sees photo location",
             "Where each photo was taken, shown with the photo. Needs Photo location on.", False),
        ],
    },
    {
        "key": "location",
        "label": "Location & movement tracking",
        "description": "Route recording between Start Route and End Route on campaign days only. Riders see what is "
        "collected and must allow location access; nothing is recorded outside a route.",
        "features": [
            ("route_tracking", "Route tracking (GPS)", "Riders get Start Route / End Route and their route is recorded.", True),
            ("background_tracking", "Keep recording with the screen off",
             "The route keeps recording in the background when the rider allows it (Android and iOS ask the rider). "
             "When off, it records only while the app is open.", True),
            ("brand_routes", "Brand sees routes", "Each rider's route line on the Brand Portal map.", True),
            ("brand_route_stats", "Brand sees distance & time", "Distance covered, start and end time and time on the route.", True),
        ],
    },
    {
        "key": "performance",
        "label": "Campaign performance",
        "description": "Performance figures the brand sees in the Brand Portal. Admins always see the full reports.",
        "features": [
            ("brand_rider_activity", "Rider activity status", "Each rider's status, approved days and approved photos.", True),
            ("brand_daily_report", "Daily campaign report", "Approved photos per day.", True),
        ],
    },
]

CATALOG: Dict[str, Dict] = {
    key: {"group": g["key"], "label": label, "description": desc, "default": default}
    for g in GROUPS
    for key, label, desc, default in g["features"]
}
# Switches that stop collecting data riders are already sending: the admin confirms before turning them off.
TRACKING_KEYS = ("route_tracking", "background_tracking", "photo_location")
# Switches that only make sense with another one on.
REQUIRES = {"brand_photo_location": "photo_location", "brand_photo_time": "brand_photos",
            "background_tracking": "route_tracking", "brand_routes": "route_tracking", "brand_route_stats": "route_tracking"}

# Brand packages: which "brand_*" switches each one turns on (all others off). Admin-only labels; a package
# is worked out from the switches, never stored, so it can't disagree with what the brand actually sees.
# Some brand views need data collected first: "needs" switches are turned on with the package, "off" ones off
# (Basic is photos only, so it switches route tracking off; Standard and Premium switch it back on).
PACKAGES = [
    {"key": "BASIC", "label": "Basic",
     "description": "Rider name & ID, approved photos and the daily photo report. Photos only: no route tracking.",
     "brand": ("brand_rider_name", "brand_rider_id", "brand_photos", "brand_daily_report"), "needs": (),
     "off": ("route_tracking", "background_tracking")},
    {"key": "STANDARD", "label": "Standard",
     "description": "Basic + photo time and location, vehicle type & number, and each rider's activity.",
     "brand": ("brand_rider_name", "brand_rider_id", "brand_photos", "brand_daily_report", "brand_photo_time",
               "brand_vehicle_type", "brand_vehicle_number", "brand_photo_location", "brand_rider_activity"),
     "needs": ("photo_location", "route_tracking", "background_tracking"), "off": ()},
    {"key": "PREMIUM", "label": "Premium", "description": "Standard + each rider's route map, distance and time on the road.",
     "brand": ("brand_rider_name", "brand_rider_id", "brand_photos", "brand_daily_report", "brand_photo_time",
               "brand_vehicle_type", "brand_vehicle_number", "brand_photo_location", "brand_rider_activity",
               "brand_routes", "brand_route_stats"),
     "needs": ("photo_location", "route_tracking", "background_tracking"), "off": ()},
]
PACKAGE_LABELS = {p["key"]: p["label"] for p in PACKAGES}

TRACKING_INTERVALS = (15, 30, 60, 120, 300)  # Seconds between route fixes the app asks for
DEFAULT_TRACKING_INTERVAL = 15  # What the app used before this was configurable


class FeatureError(ValueError):
    pass


def _row(campaign: Optional[Campaign]) -> Optional[CampaignFeatureConfig]:
    return campaign.feature_config if campaign is not None else None


def flags(campaign: Optional[Campaign]) -> Dict[str, bool]:
    """Every switch for this campaign: stored values over the defaults, with dependencies applied."""
    values = {key: spec["default"] for key, spec in CATALOG.items()}
    row = _row(campaign)
    if row is not None and row.features:
        try:
            stored = json.loads(row.features)
        except (ValueError, TypeError):
            stored = {}
        for key, value in stored.items():
            if key in values and isinstance(value, bool):
                values[key] = value
    for key, needs in REQUIRES.items():
        if not values[needs]:
            values[key] = False
    return values


def enabled(campaign: Optional[Campaign], key: str) -> bool:
    return flags(campaign)[key]


def photo_slots(campaign: Optional[Campaign]) -> tuple:
    """The campaign's photo slots in time order (the original three when it has no configuration)."""
    row = _row(campaign)
    if row is not None and row.photo_slots:
        try:
            chosen = set(json.loads(row.photo_slots))
            slots = tuple(s for s in PhotoSlot.ALL if s in chosen)
            if slots:
                return slots
        except (ValueError, TypeError):
            pass
    return PhotoSlot.LEGACY


def tracking_interval(campaign: Optional[Campaign]) -> int:
    row = _row(campaign)
    if row is not None and row.tracking_interval_sec in TRACKING_INTERVALS:
        return row.tracking_interval_sec
    return DEFAULT_TRACKING_INTERVAL


def rider_view(campaign: Campaign) -> Dict:
    """What the rider app needs to show only this campaign's features."""
    f = flags(campaign)
    return {
        "photo_slots": list(photo_slots(campaign)),
        "camera_only": f["camera_only"],
        "admin_approval": f["admin_approval"],
        "photo_location": f["photo_location"],
        "route_tracking": f["route_tracking"],
        "background_tracking": f["background_tracking"],
        "tracking_interval_sec": tracking_interval(campaign),
        # So the app tells riders truthfully who sees their route and photo locations.
        "brand_sees_route": f["brand_routes"],
        "brand_sees_photo_location": f["brand_photo_location"],
    }


def brand_view(campaign: Campaign) -> Dict[str, bool]:
    """The brand-facing switches, so the Brand Portal can hide sections this campaign doesn't share."""
    return {key: value for key, value in flags(campaign).items() if key.startswith("brand_")}


def package_of(values: Dict[str, bool]) -> str:
    """BASIC / STANDARD / PREMIUM when the brand switches match one exactly, DEFAULT for the standard set
    every campaign had before packages, otherwise CUSTOM."""
    shown = {k for k, v in values.items() if k.startswith("brand_") and v}
    for pkg in PACKAGES:
        if shown == set(pkg["brand"]):
            return pkg["key"]
    defaults = {k for k, spec in CATALOG.items() if k.startswith("brand_") and spec["default"]}
    return "DEFAULT" if shown == defaults else "CUSTOM"


def package_label(key: str) -> str:
    return PACKAGE_LABELS.get(key) or {"DEFAULT": "Default", "CUSTOM": "Custom"}.get(key, key)


def admin_view(campaign: Optional[Campaign]) -> Dict:
    """The full configuration for the admin's Feature Configuration tab. Without a campaign: the defaults,
    for the Create Campaign form."""
    from app.services import campaign_service as svc

    f = flags(campaign)
    row = _row(campaign)
    groups = [
        {
            "key": g["key"], "label": g["label"], "description": g["description"],
            "features": [
                {"key": key, "label": label, "description": desc, "enabled": f[key], "default": default,
                 "requires": REQUIRES.get(key), "tracking": key in TRACKING_KEYS}
                for key, label, desc, default in g["features"]
            ],
        }
        for g in GROUPS
    ]
    slots = photo_slots(campaign)
    windows = svc.slot_windows(campaign)
    return {
        "campaign_id": campaign.id if campaign is not None else None,
        "configured": row is not None,
        "updated_at": row.updated_at.isoformat() + "Z" if row is not None and row.updated_at else None,
        "groups": groups,
        "photo_slots": [
            {"slot": s, "label": PhotoSlot.LABELS[s], "enabled": s in slots,
             "start": windows[s][0] if s in windows else None, "end": windows[s][1] if s in windows else None}
            for s in PhotoSlot.ALL
        ],
        "default_windows": {s: list(w) for s, w in PhotoSlot.FOUR_SLOT_WINDOWS.items()},
        "tracking_interval_sec": tracking_interval(campaign),
        "tracking_intervals": list(TRACKING_INTERVALS),
        "enabled_count": sum(1 for v in f.values() if v) + len(slots),
        "total_count": len(CATALOG) + len(PhotoSlot.ALL),
        "summary": summary(campaign),
        "package": package_of(f),
        "packages": [
            {"key": p["key"], "label": p["label"], "description": p["description"],
             "brand": list(p["brand"]), "needs": list(p["needs"]), "off": list(p["off"])}
            for p in PACKAGES
        ],
    }


def _short(label: str) -> str:
    """"Brand sees approved photos" → "Approved photos" for the one-line summary."""
    return label[len("Brand sees "):].capitalize() if label.startswith("Brand sees ") else label


def summary(campaign: Optional[Campaign]) -> Dict:
    """Short status lines for the campaign dashboard."""
    f = flags(campaign)
    slots = photo_slots(campaign)
    return {
        "package": package_label(package_of(f)),
        "photo_proof": f"{len(slots)} photo{'s' if len(slots) != 1 else ''} a day ({', '.join(PhotoSlot.LABELS[s] for s in slots)})"
        + ("" if f["admin_approval"] else ", auto-approved"),
        "photo_location": "On" if f["photo_location"] else "Off",
        "route_tracking": ("On" + (", background allowed" if f["background_tracking"] else ", app open only")
                           + f", every {tracking_interval(campaign)} s") if f["route_tracking"] else "Off",
        "brand_view": [_short(CATALOG[k]["label"]) for k, v in f.items() if k.startswith("brand_") and v],
    }


def save(db: Session, campaign: Campaign, admin, features: Dict[str, bool], slots: List[str],
         windows: Optional[Dict[str, List[str]]], tracking_interval_sec: Optional[int]) -> CampaignFeatureConfig:
    """Validates and stores this campaign's configuration (only this campaign is changed) and logs the change."""
    from app.services import campaign_service as svc
    from app.services.audit_service import log_admin_action

    unknown = sorted(set(features or {}) - set(CATALOG))
    if unknown:
        raise FeatureError(f"Unknown feature: {', '.join(unknown)}.")
    if any(not isinstance(v, bool) for v in (features or {}).values()):
        raise FeatureError("Each feature must be switched on or off.")
    chosen = [s for s in PhotoSlot.ALL if s in {str(x).upper() for x in (slots or [])}]
    if len(chosen) != len(set(slots or [])):
        raise FeatureError("Choose photo slots from Morning, Afternoon, Evening and Night.")
    if not chosen:
        raise FeatureError("Choose at least one photo slot: riders need at least one photo a day for a day to count.")
    if tracking_interval_sec is not None and tracking_interval_sec not in TRACKING_INTERVALS:
        raise FeatureError("Choose a location update frequency from the list.")
    stored_windows = svc.validate_slot_windows(windows, tuple(chosen)) if windows is not None else campaign.photo_slot_windows

    old_flags, old_slots = flags(campaign), photo_slots(campaign)
    row = campaign.feature_config
    if row is None:
        row = CampaignFeatureConfig(campaign_id=campaign.id)
        db.add(row)
        campaign.feature_config = row
    merged = dict(old_flags)
    merged.update(features or {})
    row.features = json.dumps(merged, sort_keys=True)
    row.photo_slots = json.dumps(chosen)
    row.tracking_interval_sec = tracking_interval_sec or tracking_interval(campaign)
    row.updated_by_id = admin.id if admin else None
    campaign.photo_slot_windows = stored_windows
    db.flush()

    new_flags = flags(campaign)
    changes = [f"{CATALOG[k]['label']}: {'on' if new_flags[k] else 'off'}" for k in CATALOG if new_flags[k] != old_flags[k]]
    if tuple(chosen) != old_slots:
        changes.append("Photo slots: " + ", ".join(PhotoSlot.LABELS[s] for s in chosen))
    db.commit()
    db.refresh(row)
    if admin is not None:
        log_admin_action(db, admin, "CAMPAIGN_FEATURES_UPDATED", "campaign", campaign.id,
                         "; ".join(changes) or "Saved without changes")
    return row


def reset(db: Session, campaign: Campaign, admin) -> None:
    """Back to the defaults (the behaviour before configurations existed) for this campaign only. The
    campaign's own slot times are kept; Afternoon is dropped with the configuration."""
    from app.services.audit_service import log_admin_action

    if campaign.feature_config is not None:
        db.delete(campaign.feature_config)
        campaign.feature_config = None
    db.commit()
    if admin is not None:
        log_admin_action(db, admin, "CAMPAIGN_FEATURES_RESET", "campaign", campaign.id, "Reset to the default features")
