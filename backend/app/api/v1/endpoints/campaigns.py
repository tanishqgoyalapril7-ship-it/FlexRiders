import csv
import hashlib
import io
import logging
import json
import re
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from pydantic import BaseModel

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from sqlalchemy import func, or_
from sqlalchemy.orm import Session, aliased, selectinload

from app.api.deps import get_current_admin, get_current_rider
from app.services import city_service as cs
from app.core.config import settings
from app.core.database import get_db
from app.models.all_models import Brand, Rider, User
from app.models.campaign_models import (
    ActivityChangeLog,
    AdjustmentStatus,
    ApplicationStatus,
    BrandPaymentKind,
    BrandPaymentMode,
    BrandPaymentRecord,
    BrandPaymentRecordStatus,
    CampaignExtension,
    CampaignFulfillmentSnapshot,
    FinancialAdjustment,
    KitStatus,
    RiderBrandKit,
    AssignmentStatus,
    Campaign,
    CampaignActivityPhoto,
    CampaignPickupLocation,
    CampaignApplication,
    CampaignAssignment,
    CampaignDailyActivity,
    CampaignPayout,
    CampaignStatus,
    CampaignVisibility,
    CampaignCategory,
    KitReturnStatus,
    LocationPurpose,
    PhotoSlot,
    PhotoStatus,
    RequestLabels,
    VehicleCategory,
)
from app.schemas.campaign_schemas import (
    AdjustmentResolve,
    AdminAddRiderRequest,
    ApproveApplicationRequest,
    BrandKitUpdate,
    PickupLocationCreate,
    RequestKitUpdate,
    RoutePointsUpload,
    PickupLocationUpdate,
    BrandPaymentCancel,
    BrandPaymentCreate,
    CampaignCreate,
    CampaignReviewRequest,
    GeoActionRequest,
    CampaignVideoConfirm,
    CampaignVideoLink,
    CampaignVideoUploadRequest,
    CampaignUpdate,
    ExcuseRequest,
    ExtensionCreate,
    JoinCampaignRequest,
    ReasonRequest,
    ReplacementSlotsRequest,
    RiderKitUpdate,
    ShareCampaignRequest,
    TermsAcceptRequest,
    TermsPublishRequest,
)
from app.services import fulfillment_service as fs
from app.services import geo_service as geo
from app.services import data_admin_service as das
from app.services import kit_service as ks
from app.services import route_service as routes
from app.services import storage_service as storage
from app.services import terms_service as terms
from app.services import campaign_service as svc
from app.services.audit_service import log_admin_action
from app.services.standard_terms import STANDARD_TERMS
from app.schemas.all_schemas import normalize_vehicle_category

visibility_log = logging.getLogger("app.campaigns.visibility")
logger = logging.getLogger("app.campaigns")
if not visibility_log.handlers:  # Uvicorn doesn't configure app loggers; print these to the server console
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s:     [visibility] %(message)s"))
    visibility_log.addHandler(_handler)
    visibility_log.setLevel(logging.INFO)
    visibility_log.propagate = False

# Admin routes, mounted at /campaigns
router = APIRouter()
# Rider routes, mounted at /riders/me/campaigns
rider_router = APIRouter()
# Public (no login) routes, mounted at /public/campaigns
public_router = APIRouter()

ALLOWED_IMAGE_TYPES = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic"}
MAX_UPLOAD_BYTES = 8 * 1024 * 1024


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _run(action):
    """Runs a service call, turning business-rule violations into 400 responses."""
    try:
        return action()
    except svc.CampaignError as e:
        raise HTTPException(status_code=400, detail=str(e))


async def _read_image(upload: UploadFile) -> (bytes, str):
    extension = ALLOWED_IMAGE_TYPES.get(upload.content_type or "")
    if not extension:
        raise HTTPException(status_code=400, detail="Please upload a JPG, PNG, WEBP or HEIC image.")
    content = await upload.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Image must be 8 MB or smaller.")
    # The declared type is only the client's claim: the bytes must really be that kind of image.
    if not _looks_like(content, extension):
        raise HTTPException(status_code=400, detail="This file isn't a valid image. Please take or choose a JPG, PNG, WEBP or HEIC photo.")
    return content, extension


def _looks_like(content: bytes, extension: str) -> bool:
    if extension == ".jpg":
        return content[:3] == b"\xff\xd8\xff"
    if extension == ".png":
        return content[:8] == b"\x89PNG\r\n\x1a\n"
    if extension == ".webp":
        return content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if extension == ".heic":
        return content[4:8] == b"ftyp" and content[8:12] in (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1", b"heim", b"heis")
    return False


async def _save_image(upload: UploadFile, folder: str) -> str:
    content, extension = await _read_image(upload)
    return _store_image(content, extension, folder)


def _store_image(content: bytes, extension: str, folder: str) -> str:
    content_type = next((t for t, ext in ALLOWED_IMAGE_TYPES.items() if ext == extension), "application/octet-stream")
    try:
        return storage.save(content, extension, folder, content_type)
    except storage.StorageError as e:
        raise HTTPException(status_code=503, detail=str(e))


def _require_active_brand(db: Session, brand_id: int) -> Brand:
    brand = db.query(Brand).filter(Brand.id == brand_id).first()
    if not brand:
        raise HTTPException(status_code=400, detail="Selected brand does not exist. Create the brand first.")
    if not brand.is_active:
        raise HTTPException(status_code=400, detail=f"{brand.name} is inactive. Activate it before creating campaigns for it.")
    return brand


def _get_campaign(db: Session, campaign_id: int) -> Campaign:
    campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found")
    return svc.sync_campaign_status(db, campaign)


def _rider_brief(rider: Rider) -> dict:
    return {
        "id": rider.id,
        "rider_id": rider.rider_id,
        "full_name": rider.full_name,
        "mobile_number": rider.mobile_number,
        "status": rider.status,
        "upi_id": rider.upi_id,
        "vehicle_category": rider.vehicle_category,
        "vehicle_category_label": VehicleCategory.LABELS.get(rider.vehicle_category) if rider.vehicle_category else None,
        "vehicle_number": rider.vehicle_number,
        # Reviewers check the plate in each photo against this number.
        "plate_in_photos": rider.vehicle_category in VehicleCategory.PLATE_IN_PHOTOS,
    }


def _campaign_dict(db: Session, campaign: Campaign, with_stats: bool = True) -> dict:
    data = {
        "id": campaign.id,
        "code": svc.campaign_code(campaign.id),
        "name": campaign.name,
        "brand_id": campaign.brand_id,
        "brand_name": campaign.brand.name if campaign.brand else None,
        "description": campaign.description,
        "rules": [line.strip() for line in (campaign.rules or "").splitlines() if line.strip()],
        "rules_text": campaign.rules or "",
        "image_url": campaign.image_url,
        "start_date": campaign.start_date.isoformat(),
        "end_date": campaign.end_date.isoformat(),
        "total_slots": campaign.total_slots,
        "daily_rate": campaign.daily_rate,
        "contract_days": fs.contract_days(campaign),
        "contracted_rider_days": fs.contracted_rider_days(campaign),
        "commitment_locked": campaign.contracted_rider_days is not None,
        "brand_contract_value": campaign.brand_contract_value or 0.0,
        "brand_payment_due_date": campaign.brand_payment_due_date.isoformat() if campaign.brand_payment_due_date else None,
        "video": _video_brief(campaign),
        "allow_payout_beyond_contract": bool(campaign.allow_payout_beyond_contract),
        "continue_after_fulfillment": bool(campaign.continue_after_fulfillment),
        "extra_replacement_slots": campaign.extra_replacement_slots or 0,
        "effective_end_date": fs.effective_end_date(campaign).isoformat(),
        "extensions": [_extension_dict(e) for e in campaign.extensions],
        "brand_kit": _kit_dict(db, campaign),
        "status": campaign.status,
        "lifecycle": svc.lifecycle(campaign),
        "live_at": campaign.live_at,
        "location_area": campaign.location_area,
        "city_id": campaign.city_id,
        "eligible_vehicle_categories": svc.eligible_categories(campaign),
        "eligible_vehicle_label": _vehicle_label(campaign),
        "campaign_category": campaign.campaign_category or CampaignCategory.STANDARD,
        "campaign_category_label": CampaignCategory.LABELS.get(campaign.campaign_category or CampaignCategory.STANDARD),
        "public_image_approved": bool(campaign.public_image_approved),
        "terms_version": (lambda t: t.version if t else None)(terms.current_terms(db, campaign.id)),
        "photo_slot_windows": {slot: list(w) for slot, w in svc.slot_windows(campaign).items()},
        "public_share_enabled": bool(campaign.public_share_enabled),
        "public_slug": campaign.public_slug,
        "visibility": campaign.visibility,
        "published_at": campaign.published_at,
        "completed_at": campaign.completed_at,
        "cancelled_at": campaign.cancelled_at,
        "created_at": campaign.created_at,
        "updated_at": campaign.updated_at,
        "brand_status": svc.brand_status(campaign),
        "submitted_at": campaign.submitted_at,
        "approved_at": campaign.approved_at,
        "approved_by": campaign.approved_by.email if campaign.approved_by else None,
        "admin_feedback": campaign.admin_feedback,
        "requested_by_brand": svc._created_by_brand(campaign),
        # What the brand asked for in its request (admin view only; riders never get these).
        "campaign_type": campaign.campaign_type,
        "campaign_objective": campaign.campaign_objective,
        "estimated_budget": campaign.estimated_budget,
        "expected_rider_rate": campaign.expected_rider_rate,
        "instructions": campaign.instructions,
        "daily_start_time": campaign.daily_start_time,
        "daily_end_time": campaign.daily_end_time,
        "geo": _geo_dict(db, campaign),
    }
    if with_stats:
        data["stats"] = svc.campaign_stats(db, campaign)
    return data


def _geo_dict(db: Session, campaign: Campaign) -> dict:
    """Target, radii and what the expansion engine is doing (same values for admin, brand and riders)."""
    reserved = svc.slots_reserved(db, campaign.id)
    remaining = max(svc.slot_capacity(campaign) - reserved, 0)  # = svc.remaining_slots(), without counting twice
    state = geo.expansion_state(campaign, remaining, accepting=campaign.status == CampaignStatus.OPEN)
    return {
        "targeted": geo.is_targeted(campaign),
        "target_lat": campaign.target_lat,
        "target_lng": campaign.target_lng,
        "target_label": campaign.location_area,
        "initial_radius_km": campaign.initial_radius_km,
        "current_radius_km": geo.current_radius(campaign),
        "max_radius_km": campaign.max_radius_km,
        "expansion_step_km": campaign.expansion_step_km,
        "expansion_interval_min": campaign.expansion_interval_min,
        "expansion_paused": bool(campaign.expansion_paused),
        "expansion_mode": state["mode"],
        "expansion_label": state["label"],
        "next_expansion_at": state["next_expansion_at"],
        "required_riders": svc.slot_capacity(campaign),
        "filled_riders": reserved,
    }


def _video_brief(campaign: Campaign) -> Optional[dict]:
    """What kind of campaign video is set (the playable address comes from the /video endpoints)."""
    if campaign.video_path:
        return {"kind": "UPLOAD", "link": None}
    if campaign.video_url:
        return {"kind": "LINK", "link": campaign.video_url}
    return None


def _video_playback(campaign: Campaign) -> dict:
    """The address to play the campaign video: the link itself, or a short-lived signed link to the upload."""
    if campaign.video_path:
        if storage.remote():
            url = storage.signed_url(campaign.video_path[len(storage.PREFIX):], 3600)
        else:
            url = campaign.video_path  # Local development: served by /uploads
        return {"kind": "UPLOAD", "url": url, "expires_in": 3600 if storage.remote() else None}
    if campaign.video_url:
        return {"kind": "LINK", "url": campaign.video_url, "expires_in": None}
    return {"kind": None, "url": None, "expires_in": None}


def _vehicle_label(campaign: Campaign) -> str:
    allowed = svc.eligible_categories(campaign)
    if not allowed or set(allowed) == set(VehicleCategory.ALL):
        return "All vehicles"
    return ", ".join(VehicleCategory.LABELS[c] for c in allowed)


def _campaign_fields(payload, only_set: bool = False) -> dict:
    """Payload → column values (vehicle categories and slot times are stored as text)."""
    data = payload.model_dump(exclude={"visibility", "publish_standard_terms"})
    if only_set:  # Edits change only the fields the client sent (a partial update never resets the others)
        for field in list(data):
            if field not in payload.model_fields_set:
                data.pop(field)
    if "eligible_vehicle_categories" in data:
        data["eligible_vehicle_categories"] = ",".join(data["eligible_vehicle_categories"] or []) or None
    if "photo_slot_windows" in data:
        data["photo_slot_windows"] = _run(lambda: svc.validate_slot_windows(data["photo_slot_windows"]))
    if "location_area" in data:
        data["location_area"] = (data["location_area"] or "").strip() or None
    if "public_image_approved" in data:
        data["public_image_approved"] = bool(data["public_image_approved"])
    return data


def _extension_dict(e: CampaignExtension) -> dict:
    return {
        "id": e.id,
        "start_date": e.start_date.isoformat(),
        "end_date": e.end_date.isoformat(),
        "days": fs.days_between(e.start_date, e.end_date),
        "reason": e.reason,
        "rider_day_target": e.rider_day_target,
        "approved_by": e.approved_by.email if e.approved_by else None,
        "approved_at": e.approved_at,
    }


def _location_dict(location: Optional[CampaignPickupLocation]) -> Optional[dict]:
    if not location:
        return None
    return {
        "id": location.id,
        "name": location.name,
        "address": location.address,
        "map_url": location.map_url,
        "available_from": location.available_from.isoformat() if location.available_from else None,
        "available_to": location.available_to.isoformat() if location.available_to else None,
        "available_days": location.available_days,
        "start_time": location.start_time,
        "end_time": location.end_time,
        "contact_name": location.contact_name,
        "contact_phone": location.contact_phone,
        "instructions": location.instructions,
        "is_active": location.is_active,
        "purpose": ks.purpose_of(location),
    }


def _kit_dict(db: Session, campaign: Campaign, active_only: bool = False) -> Optional[dict]:
    kit = campaign.brand_kit
    if not kit:
        return None
    return {
        "tshirt_required": kit.tshirt_required,
        "kit_type": ks.kit_type(campaign),
        "kit_name": ks.kit_name(campaign),
        "size_options": ks.sizes_of(kit),
        "instructions": kit.instructions,
        "locations": [_location_dict(l) for l in ks.locations(db, campaign, active_only=active_only)],
        "return_required": ks.return_required(campaign),
        "return_required_setting": kit.return_required is not False,
        "return_incentive": ks.return_incentive(campaign),
        "return_instructions": kit.return_instructions,
        "return_locations": [
            _location_dict(l) for l in ks.locations(db, campaign, active_only=active_only, purpose=LocationPurpose.RETURN)
        ],
    }


def _rider_kit_dict(kit: Optional[RiderBrandKit]) -> Optional[dict]:
    if not kit:
        return None
    status = KitStatus.READY_FOR_PICKUP if kit.status == KitStatus.PICKUP_SCHEDULED else KitStatus.PENDING if kit.status == KitStatus.NOT_COLLECTED else kit.status
    return {
        "id": kit.id,
        "assignment_id": kit.assignment_id,
        "rider": _rider_brief(kit.rider),
        "tshirt_size": kit.tshirt_size,
        "status": status,
        "status_label": KitStatus.LABELS.get(status, status),
        "pickup_location": _location_dict(kit.pickup_location),
        "pickup_date": kit.pickup_date.isoformat() if kit.pickup_date else None,
        "collected_date": kit.collected_date.isoformat() if kit.collected_date else None,
        "issued_by": kit.issued_by.email if kit.issued_by else None,
        **_return_dict(kit),
    }


def _return_dict(kit: RiderBrandKit) -> dict:
    status = ks.return_status(kit.campaign, kit)
    payment = kit.return_payment
    return {
        "return_status": status,
        "return_status_label": KitReturnStatus.LABELS[status],
        "returned_at": kit.returned_at,
        "returned_by": kit.returned_by.email if kit.returned_by else None,
        "return_incentive_amount": payment.amount if payment else None,
        "return_incentive_status": payment.status if payment else None,
    }


def _rider_request_dict(a: Optional[CampaignApplication]) -> Optional[dict]:
    if not a:
        return None
    kit_status = ks.request_kit_status(a)
    return {
        "id": a.id,
        "status": a.status,
        "status_label": {"REQUESTED": "Waiting for Admin Approval"}.get(a.status, RequestLabels.CAMPAIGN.get(a.status, a.status)),
        "requested_at": a.requested_at,
        "rejection_reason": a.rejection_reason,
        "tshirt_size": a.tshirt_size,
        "kit_status": kit_status,
        "kit_status_label": KitStatus.LABELS.get(kit_status, kit_status),
        "pickup_location": _location_dict(a.pickup_location) if a.pickup_location_id else None,
    }


def _accepting(db: Session, campaign: Campaign) -> bool:
    return not svc.target_reached(db, campaign)


def _assignment_row(assignment: CampaignAssignment, accepting: bool = True) -> dict:
    progress = svc.rider_progress(assignment, accepting=accepting)
    replaced = None
    if assignment.replacement_for_assignment_id:
        original = next((a for a in assignment.campaign.assignments if a.id == assignment.replacement_for_assignment_id), None)
        replaced = original.rider.full_name if original else None
    return {
        "replacement_for": replaced,
        "assignment_id": assignment.id,
        "rider": _rider_brief(assignment.rider),
        "status": assignment.status,
        "joined_at": assignment.assigned_at,
        "ended_at": assignment.ended_at,
        "removal_reason": assignment.removal_reason,
        "payout_id": assignment.payout.id if assignment.payout else None,
        **{k: v for k, v in progress.items() if k != "days"},
    }


def _photo_dict(photo: CampaignActivityPhoto) -> dict:
    activity = photo.activity
    counts = svc.photo_counts(activity)
    return {
        "id": photo.id,
        "activity_id": activity.id,
        "assignment_id": activity.assignment_id,
        "rider": _rider_brief(activity.rider),
        "date": activity.activity_date.isoformat(),
        "photo_url": photo.photo_url,
        "status": photo.status,
        "photo_status": photo.status,
        "rejection_reason": photo.rejection_reason,
        "slot": photo.slot,
        "slot_label": PhotoSlot.LABELS.get(photo.slot) if photo.slot else None,
        "uploaded_at": photo.uploaded_at,
        "reviewed_at": photo.reviewed_at,
        # Where and when the phone took it (campaigns with Photo location on; null otherwise).
        "location": {"lat": photo.latitude, "lng": photo.longitude, "accuracy_m": photo.location_accuracy_m}
        if photo.latitude is not None and photo.longitude is not None else None,
        "captured_at": photo.captured_at.isoformat() + "Z" if photo.captured_at else None,
        "day_status": activity.status,
        "day_valid": counts["valid"],
        "day_pending": counts["pending"],
        "photos_required": counts["required"],
    }


def _activity_dict(activity: CampaignDailyActivity) -> dict:
    counts = svc.photo_counts(activity)
    return {
        "photos_required": counts["required"],
        "photos_valid": counts["valid"],
        "photos_pending": counts["pending"],
        "photos_rejected": counts["rejected"],
        "photos": [_photo_dict(p) for p in activity.photos],
        "id": activity.id,
        "assignment_id": activity.assignment_id,
        "rider": _rider_brief(activity.rider),
        "date": activity.activity_date.isoformat(),
        "status": activity.status,
        "photo_url": activity.photo_url,
        "photo_status": activity.photo_status,
        "rejection_reason": activity.rejection_reason,
        "earned_amount": activity.earned_amount,
        "submitted_at": activity.submitted_at,
        "approved_at": activity.approved_at,
    }


def _payout_dict(payout: CampaignPayout) -> dict:
    return {
        "id": payout.id,
        "assignment_id": payout.assignment_id,
        "rider": _rider_brief(payout.rider),
        "assignment_status": payout.assignment.status,
        "eligible_days": payout.eligible_days,
        "daily_rate": payout.daily_rate,
        "total_amount": payout.total_amount,
        "paid_amount": payout.paid_amount,
        "pending_amount": round(payout.total_amount - payout.paid_amount, 2),
        "status": payout.status,
        "approved_at": payout.approved_at,
        "paid_at": payout.paid_at,
        "payment_id": payout.payment_id,
    }


# ---------------------------------------------------------------------------
# Admin: campaigns
# ---------------------------------------------------------------------------

@router.get("")
def list_campaigns(
    search: Optional[str] = None,
    status: Optional[str] = None,
    brand_id: Optional[int] = None,
    start_from: Optional[date] = None,
    end_to: Optional[date] = None,
    category: Optional[str] = None,
    vehicle: Optional[str] = None,  # Campaigns this vehicle type can join (restricted to it, or open to all)
    scope: str = "campaigns",  # campaigns: admin-created + approved; requests: brand requests awaiting a decision
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    if vehicle and vehicle != "ALL":
        try:
            vehicle = normalize_vehicle_category(vehicle)
        except ValueError as e:
            raise HTTPException(status_code=400, detail=str(e))
    creator = aliased(User)
    query = db.query(Campaign).join(Brand, Campaign.brand_id == Brand.id).outerjoin(creator, Campaign.created_by_id == creator.id)
    query = cs.apply(query, Campaign.city_id)  # The admin's selected city
    # A brand's campaign stays in Campaign Requests until approved, then the same row joins the Campaigns list.
    if scope == "requests":
        query = query.filter(svc.brand_request_filter(creator), Campaign.status.in_(svc.REQUEST_STATUSES + (CampaignStatus.REJECTED,)))
    else:
        query = query.filter(~svc.brand_request_filter(creator))
    category = (category or "").strip().upper().replace(" ", "_")
    if category and category != "ALL":
        if category == CampaignCategory.STANDARD:
            query = query.filter(or_(Campaign.campaign_category.is_(None), Campaign.campaign_category == category))
        else:
            query = query.filter(Campaign.campaign_category == category)
    if search:
        term = f"%{search.strip()}%"
        query = query.filter(or_(Campaign.name.ilike(term), Brand.name.ilike(term)))
    if brand_id:
        query = query.filter(Campaign.brand_id == brand_id)
    if start_from:
        query = query.filter(Campaign.start_date >= start_from)
    if end_to:
        query = query.filter(Campaign.end_date <= end_to)
    campaigns = [svc.sync_campaign_status(db, c) for c in query.options(*svc.LIST_LOAD).order_by(Campaign.start_date.desc(), Campaign.id.desc()).all()]
    if status and status != "ALL":
        campaigns = [c for c in campaigns if c.status == status]
    if vehicle and vehicle != "ALL":
        # Same rule as joining: an empty eligibility list means every vehicle type may join.
        campaigns = [c for c in campaigns if not svc.eligible_categories(c) or vehicle in svc.eligible_categories(c)]
    return [_campaign_dict(db, c) for c in campaigns]


@router.get("/join-requests")
def all_join_requests(
    status: Optional[str] = "REQUESTED",
    campaign_id: Optional[int] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Join requests across all campaigns (default: pending admin approval)."""
    query = db.query(CampaignApplication)
    in_city = cs.campaign_ids_query(db)  # The admin's selected city
    if in_city is not None:
        query = query.filter(CampaignApplication.campaign_id.in_(in_city))
    if status and status != "ALL":
        query = query.filter(CampaignApplication.status == status)
    if campaign_id:
        query = query.filter(CampaignApplication.campaign_id == campaign_id)
    return [_application_dict(db, a) for a in query.order_by(CampaignApplication.requested_at.desc()).limit(500).all()]


@router.get("/realtime")
def campaigns_realtime(admin: User = Depends(get_current_admin)):
    """The admin dashboard's campaign signal channel (requests, slots, status, routes, photos)."""
    from app.services.realtime_service import admin_campaign_config

    return admin_campaign_config()


@router.get("/photo-queue")
def photo_queue(
    status: str = "PENDING",
    campaign_id: Optional[int] = None,
    limit: int = Query(60, ge=1, le=200),
    before_id: Optional[int] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Proof photos across all campaigns for the Photo Verification page, newest first, paged by id."""
    query = db.query(CampaignActivityPhoto)
    in_city = cs.campaign_ids_query(db)  # The admin's selected city
    if in_city is not None:
        query = query.filter(CampaignActivityPhoto.campaign_id.in_(in_city))
    if status and status != "ALL":
        query = query.filter(CampaignActivityPhoto.status == status)
    if campaign_id:
        query = query.filter(CampaignActivityPhoto.campaign_id == campaign_id)
    if before_id:
        query = query.filter(CampaignActivityPhoto.id < before_id)
    photos = query.order_by(CampaignActivityPhoto.id.desc()).limit(limit).all()
    names = dict(db.query(Campaign.id, Campaign.name).filter(Campaign.id.in_({p.campaign_id for p in photos})).all()) if photos else {}
    pending = db.query(func.count(CampaignActivityPhoto.id)).filter(CampaignActivityPhoto.status == PhotoStatus.PENDING)
    total = (pending if in_city is None else pending.filter(CampaignActivityPhoto.campaign_id.in_(in_city))).scalar()
    return {
        "pending_total": total,
        "photos": [
            {**_photo_dict(p), "campaign_id": p.campaign_id, "campaign_code": svc.campaign_code(p.campaign_id), "campaign_name": names.get(p.campaign_id)}
            for p in photos
        ],
        "next_before_id": photos[-1].id if len(photos) == limit else None,
    }


@router.get("/standard-terms")
def standard_terms(admin: User = Depends(get_current_admin)):
    """FlexRiders' standard campaign terms, for previewing before they're published on a campaign."""
    return {"body": STANDARD_TERMS}


@router.get("/summary")
def campaign_summary(db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Campaign figures for the admin dashboard overview card."""
    everything = [svc.sync_campaign_status(db, c) for c in cs.apply(db.query(Campaign), Campaign.city_id).all()]
    brand_requests = sum(1 for c in everything if svc.is_brand_request(c) and c.status == CampaignStatus.PENDING_APPROVAL)
    campaigns = [c for c in everything if not svc.is_brand_request(c)]  # Requests aren't campaigns until approved
    counts = {}
    for c in campaigns:
        counts[c.status] = counts.get(c.status, 0) + 1
    assigned = (
        db.query(func.count(CampaignAssignment.id))
        .filter(CampaignAssignment.status.in_(AssignmentStatus.CURRENT))
        .scalar()
    )
    generated, paid = db.query(
        func.coalesce(func.sum(CampaignPayout.total_amount), 0.0),
        func.coalesce(func.sum(CampaignPayout.paid_amount), 0.0),
    ).one()
    requests = (
        db.query(func.count(CampaignApplication.id))
        .filter(CampaignApplication.status == ApplicationStatus.REQUESTED)
        .scalar()
    )
    return {
        "total_campaigns": len(campaigns),
        "active_campaigns": counts.get(CampaignStatus.ACTIVE, 0),
        "open_campaigns": counts.get(CampaignStatus.OPEN, 0),
        "full_campaigns": counts.get(CampaignStatus.FULL, 0),
        "draft_campaigns": counts.get(CampaignStatus.DRAFT, 0),
        "total_assigned_riders": assigned,
        "pending_requests": requests,
        "brand_requests": brand_requests,
        "total_campaign_payout": round(float(generated), 2),
        "total_campaign_paid": round(float(paid), 2),
    }


@router.post("")
def create_campaign(
    payload: CampaignCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    _require_active_brand(db, payload.brand_id)
    campaign = Campaign(
        **_campaign_fields(payload),
        status=CampaignStatus.DRAFT,
        visibility=CampaignVisibility.DRAFT,
        created_by_id=admin.id,
        approved_at=datetime.utcnow(),
        approved_by_id=admin.id,
    )
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_CREATED", target_type="CAMPAIGN", target_id=str(campaign.id), details=f"{campaign.name} created")
    if payload.publish_standard_terms:
        # Before publishing, so riders never see the campaign without its terms.
        terms.publish(db, campaign, STANDARD_TERMS, None, admin)
    if payload.visibility == CampaignVisibility.PUBLIC:
        _run(lambda: svc.publish_campaign(db, campaign, admin))
    return _campaign_dict(db, campaign)


@router.get("/feature-catalog")
def campaign_feature_catalog(admin: User = Depends(get_current_admin)):
    """Every feature with its default, for choosing features while creating a campaign."""
    from app.services import feature_service

    return feature_service.admin_view(None)


@router.get("/{campaign_id}")
def get_campaign(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    return _campaign_dict(db, _get_campaign(db, campaign_id))


@router.put("/{campaign_id}")
def update_campaign(
    campaign_id: int,
    payload: CampaignUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    campaign = _get_campaign(db, campaign_id)
    if campaign.status in CampaignStatus.CLOSED:
        raise HTTPException(status_code=400, detail="Completed or cancelled campaigns cannot be edited.")
    if campaign.contracted_rider_days is not None and (
        (payload.total_slots is not None and payload.total_slots != campaign.total_slots)
        or (payload.start_date is not None and payload.start_date != campaign.start_date)
        or (payload.end_date is not None and payload.end_date != campaign.end_date)
    ):
        raise HTTPException(
            status_code=400,
            detail="Required riders and contract dates are locked once a campaign is published. "
            "Use replacement slots or an extension instead.",
        )
    if payload.total_slots is not None and payload.total_slots < svc.slots_reserved(db, campaign.id) - (campaign.extra_replacement_slots or 0):
        raise HTTPException(status_code=400, detail="Total slots cannot be lower than the riders already approved or waiting for approval.")
    if payload.brand_id is not None and payload.brand_id != campaign.brand_id:
        _require_active_brand(db, payload.brand_id)
    new_start = payload.start_date if payload.start_date is not None else campaign.start_date
    new_end = payload.end_date if payload.end_date is not None else campaign.end_date
    if new_end < new_start:
        raise HTTPException(status_code=400, detail="End date must be on or after the start date")
    before = {"eligible vehicles": _vehicle_label(campaign), "category": campaign.campaign_category or CampaignCategory.STANDARD,
              "public banner": bool(campaign.public_image_approved), "target": campaign.location_area,
              "initial radius": campaign.initial_radius_km, "max radius": campaign.max_radius_km,
              "expansion": (campaign.expansion_step_km, campaign.expansion_interval_min)}
    old_capacity = svc.slot_capacity(campaign)

    for field, value in _campaign_fields(payload, only_set=True).items():
        setattr(campaign, field, value)
    _normalise_geo(campaign)
    db.commit()

    fs.recalculate_campaign_payouts(db, campaign)  # payout-beyond-contract may have changed
    svc.sync_campaign_status(db, campaign)
    after = {"eligible vehicles": _vehicle_label(campaign), "category": campaign.campaign_category or CampaignCategory.STANDARD,
             "public banner": bool(campaign.public_image_approved), "target": campaign.location_area,
             "initial radius": campaign.initial_radius_km, "max radius": campaign.max_radius_km,
             "expansion": (campaign.expansion_step_km, campaign.expansion_interval_min)}
    changes = "; ".join(f"{k}: {before[k]} → {after[k]}" for k in before if before[k] != after[k])
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_UPDATED", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"{campaign.name} updated" + (f" ({changes})" if changes else ""))
    from app.services.realtime_service import broadcast_campaign_update
    broadcast_campaign_update(campaign, "campaign_updated")
    if svc.slot_capacity(campaign) > old_capacity:
        svc.notify_slots_available(db, campaign)  # Admin raised capacity
    return _campaign_dict(db, campaign)


def _normalise_geo(campaign: Campaign) -> None:
    """Keeps the expansion state consistent after the target or radii were edited."""
    if not geo.is_targeted(campaign):
        campaign.current_radius_km = None
        campaign.radius_updated_at = None
        return
    if campaign.max_radius_km is not None and campaign.max_radius_km < campaign.initial_radius_km:
        raise HTTPException(status_code=400, detail="Maximum radius can't be smaller than the initial radius.")
    if campaign.current_radius_km is not None:
        low = float(campaign.initial_radius_km)
        high = float(campaign.max_radius_km or max(low, campaign.current_radius_km))
        campaign.current_radius_km = min(max(float(campaign.current_radius_km), low), high)
    if campaign.status in CampaignStatus.PUBLISHED and campaign.radius_updated_at is None:
        geo.start_expansion_clock(campaign)


@router.post("/{campaign_id}/image")
async def upload_campaign_image(
    campaign_id: int,
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    campaign = _get_campaign(db, campaign_id)
    campaign.image_url = await _save_image(image, "campaigns")
    db.commit()
    return _campaign_dict(db, campaign)


def _replace_video(db: Session, campaign: Campaign, *, url: Optional[str] = None, path: Optional[str] = None) -> None:
    """Sets the one campaign video (link or upload); a previously uploaded file is removed from storage."""
    old_path = campaign.video_path
    campaign.video_url, campaign.video_path = url, path
    db.commit()
    if old_path and old_path != path:
        try:
            storage.delete(old_path)
        except Exception:  # Best effort: an orphaned file is harmless (private, random name)
            logger.warning("Could not remove the old campaign video for campaign %s", campaign.id)


@router.get("/{campaign_id}/video")
def campaign_video(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    return _video_playback(_get_campaign(db, campaign_id))


@router.put("/{campaign_id}/video/link")
def set_campaign_video_link(campaign_id: int, payload: CampaignVideoLink, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    _replace_video(db, campaign, url=payload.video_url)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_VIDEO_SET", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Video link set for {campaign.name}")
    return _campaign_dict(db, campaign)


def _check_video(content_type: str, size: int) -> None:
    if content_type not in storage.VIDEO_TYPES:
        raise HTTPException(status_code=400, detail="Please upload an MP4, WEBM or MOV video.")
    if size > storage.MAX_VIDEO_BYTES:
        raise HTTPException(status_code=400, detail="The video must be 50 MB or smaller. For a longer video, add a YouTube or Google Drive link instead.")


@router.post("/{campaign_id}/video/upload-url")
def campaign_video_upload_url(
    campaign_id: int, payload: CampaignVideoUploadRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Step 1 of an upload: a one-time link the admin's browser sends the file to (straight to private storage)."""
    _get_campaign(db, campaign_id)
    _check_video(payload.content_type, payload.size)
    if not storage.remote():
        return {"mode": "API", "upload_url": None, "path": None}  # Local development: POST the file to /video/file
    path = storage.new_video_path(payload.content_type)
    try:
        return {"mode": "DIRECT", "upload_url": storage.signed_upload_url(path), "path": storage.PREFIX + path}
    except storage.StorageError as e:
        raise HTTPException(status_code=503, detail=str(e))


@router.post("/{campaign_id}/video/confirm")
def confirm_campaign_video(campaign_id: int, payload: CampaignVideoConfirm, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Step 2: after the browser upload finishes, the file is linked to the campaign."""
    campaign = _get_campaign(db, campaign_id)
    path = payload.path.strip()
    if not re.fullmatch(r"/uploads/campaign-videos/[0-9a-f]{32}\.(mp4|webm|mov)", path) or not storage.exists(path):
        raise HTTPException(status_code=400, detail="The uploaded video wasn't found. Please upload it again.")
    _replace_video(db, campaign, path=path)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_VIDEO_SET", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Video uploaded for {campaign.name}")
    return _campaign_dict(db, campaign)


@router.post("/{campaign_id}/video/file")
async def upload_campaign_video_file(
    campaign_id: int, video: UploadFile = File(...), db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Upload through the API (local development; hosted uploads go straight to storage via /video/upload-url)."""
    campaign = _get_campaign(db, campaign_id)
    content = await video.read(storage.MAX_VIDEO_BYTES + 1)
    _check_video(video.content_type or "", len(content))
    if storage.remote():
        raise HTTPException(status_code=400, detail="Upload the video with the direct upload link (/video/upload-url).")
    path = storage.save(content, storage.VIDEO_TYPES[video.content_type], storage.VIDEO_FOLDER, video.content_type)
    _replace_video(db, campaign, path=path)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_VIDEO_SET", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Video uploaded for {campaign.name}")
    return _campaign_dict(db, campaign)


@router.delete("/{campaign_id}/video")
def remove_campaign_video(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    _replace_video(db, campaign)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_VIDEO_REMOVED", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Video removed from {campaign.name}")
    return _campaign_dict(db, campaign)


_STATUS_ACTIONS = {
    "publish": svc.publish_campaign,
    "unpublish": svc.unpublish_campaign,
    "pause": svc.pause_campaign,
    "resume": svc.resume_campaign,
    "complete": svc.complete_campaign,
    "cancel": svc.cancel_campaign,
    "go-live": svc.go_live,
}


def _status_action_route(action: str):
    def change_campaign_status(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
        campaign = _get_campaign(db, campaign_id)
        _run(lambda: _STATUS_ACTIONS[action](db, campaign, admin))
        return _campaign_dict(db, campaign)

    change_campaign_status.__name__ = f"{action.replace('-', '_')}_campaign"
    return change_campaign_status


# Explicit routes (not /{campaign_id}/{action}) so they never shadow other POST routes.
for _action in _STATUS_ACTIONS:
    router.add_api_route(f"/{{campaign_id}}/{_action}", _status_action_route(_action), methods=["POST"])


def _slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")[:60] or "campaign"


def _share_dict(campaign: Campaign) -> dict:
    base = settings.PUBLIC_CAMPAIGN_BASE_URL
    return {
        "enabled": bool(campaign.public_share_enabled),
        "slug": campaign.public_slug,
        # Empty when no base URL is configured: the dashboard builds it from its own address.
        "url": f"{base.rstrip('/')}/{campaign.public_slug}" if base and campaign.public_slug else None,
    }


@router.get("/{campaign_id}/terms")
def campaign_terms(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Every Terms & Conditions version with its acceptance count, plus the standard text to preview."""
    return {**terms.admin_overview(db, _get_campaign(db, campaign_id)), "standard_body": STANDARD_TERMS}


@router.post("/{campaign_id}/terms")
def publish_campaign_terms(
    campaign_id: int, payload: TermsPublishRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Publishes the next version of the campaign's terms. The text is exactly what the admin entered;
    older versions and every acceptance are kept."""
    campaign = _get_campaign(db, campaign_id)
    try:
        terms.publish(db, campaign, payload.body, payload.change_note, admin)
    except terms.TermsError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return {**terms.admin_overview(db, campaign), "standard_body": STANDARD_TERMS}


@router.post("/{campaign_id}/share")
def share_campaign(
    campaign_id: int, payload: ShareCampaignRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Turns the public brand page (/campaign/<slug>) on or off. The slug is created once and kept."""
    campaign = _get_campaign(db, campaign_id)
    if payload.enabled and campaign.status == CampaignStatus.DRAFT:
        raise HTTPException(status_code=400, detail="Publish the campaign before sharing its public page.")
    if payload.enabled and not campaign.public_slug:
        base = _slugify(f"{campaign.name} {campaign.location_area or ''}")
        slug, n = base, 1
        while db.query(Campaign.id).filter(Campaign.public_slug == slug).first():
            n += 1
            slug = f"{base}-{n}"
        campaign.public_slug = slug
    campaign.public_share_enabled = payload.enabled
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_SHARE_" + ("ENABLED" if payload.enabled else "DISABLED"),
                     target_type="CAMPAIGN", target_id=str(campaign.id), details=f"Public page for {campaign.name} {'enabled' if payload.enabled else 'disabled'} ({campaign.public_slug})")
    return _share_dict(campaign)


@router.post("/{campaign_id}/review")
def review_campaign_request(
    campaign_id: int, payload: CampaignReviewRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Approve, reject or send back a brand's campaign request. Approval keeps the same campaign (ID and
    brand) as an approved draft; it goes live for riders only when an admin publishes it."""
    campaign = _get_campaign(db, campaign_id)
    _run(lambda: svc.review_brand_request(db, campaign, admin, payload.action, payload.note))
    return _campaign_dict(db, campaign)


@router.post("/{campaign_id}/geo")
def campaign_geo_action(
    campaign_id: int, payload: GeoActionRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Expand now, pause/resume automatic expansion, or set the current radius."""
    campaign = _get_campaign(db, campaign_id)
    _run(lambda: svc.set_radius(db, campaign, admin, payload.action, payload.radius_km))
    return _geo_dict(db, campaign)


@router.get("/{campaign_id}/matching")
def campaign_matching(
    campaign_id: int, limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Riders this campaign currently reaches, in priority order, with why (admins only; riders never see
    their tier)."""
    campaign = _get_campaign(db, campaign_id)
    if not geo.is_targeted(campaign):
        return {"geo": _geo_dict(db, campaign), "riders": []}
    rows = []
    for rider, match in geo.riders_in_reach(db, campaign, limit=limit):
        can_join, reason = svc.join_eligibility(db, campaign, rider)
        rows.append({
            "rider": {"id": rider.id, "rider_id": rider.rider_id, "full_name": rider.full_name, "status": rider.status,
                      "vehicle_category": rider.vehicle_category},
            "tier": match["tier"],
            "tier_label": geo.TIER_LABELS[match["tier"]],
            "distance_km": match["distance_km"],
            "location_at": rider.last_located_at,
            "working_area": match["working_area"],
            "working_area_distance_km": match["working_area_distance_km"],
            "can_join": can_join and not svc.rider_visibility(campaign),
            "reason": svc.rider_visibility(campaign) or reason,
        })
    return {"geo": _geo_dict(db, campaign), "riders": rows}


GUEST_UPCOMING_MAX = 20  # Guest list: upcoming campaigns (joinable after sign-up), soonest first
GUEST_RUNNING_MAX = 20  # ...then campaigns running now, newest first


@public_router.get("")
def open_campaigns_for_guests(db: Session = Depends(get_db)):
    """Guest mode in the rider app: published campaigns with public fields only (no rates, no exact location,
    no riders). Upcoming ones (riders can join) come first, then the ones running now, so guests always see
    real activity; "running" says which is which. A brand's name and image appear only once an admin
    approved public use."""
    # Finished campaigns are left out in the query itself, so old ones can never crowd current ones out.
    base = db.query(Campaign).filter(
        Campaign.visibility == CampaignVisibility.PUBLIC,
        Campaign.status.notin_([CampaignStatus.DRAFT, CampaignStatus.COMPLETED, CampaignStatus.CANCELLED]),
    )
    today = svc.today_ist()
    soon = base.filter(Campaign.start_date >= today).order_by(Campaign.start_date.asc(), Campaign.id.desc()).limit(GUEST_UPCOMING_MAX * 2).all()
    started = base.filter(Campaign.start_date <= today).order_by(Campaign.start_date.desc(), Campaign.id.desc()).limit(GUEST_RUNNING_MAX * 3).all()
    upcoming, running, seen = [], [], set()
    for c in soon + started:
        if c.id in seen:
            continue
        seen.add(c.id)
        hidden = svc.rider_visibility(c)
        if hidden and not hidden.startswith("Started"):
            continue  # paused, completed, cancelled or ended
        bucket = running if hidden else upcoming
        public_brand = bool(c.brand and c.brand.public_assets_approved)
        bucket.append({
            "id": c.id,
            "name": c.name,
            "brand": c.brand.name if public_brand else None,
            "logo_url": c.brand.logo if public_brand else None,
            "image_url": c.image_url if c.public_image_approved else None,
            "location_area": c.location_area,
            "start_date": c.start_date.isoformat(),
            "end_date": fs.effective_end_date(c).isoformat(),
            "status_label": svc.lifecycle(c)["label"],
            "eligible_vehicles": _vehicle_label(c),
            "riders": {"joined": svc.slots_used(db, c.id), "required": c.total_slots},
            "running": bool(hidden),
        })
    return {"campaigns": upcoming[:GUEST_UPCOMING_MAX] + running[:GUEST_RUNNING_MAX]}


@public_router.get("/{slug}")
def public_campaign(slug: str, db: Session = Depends(get_db)):
    """The brand-facing campaign page. Only fields meant for the public: no riders, admins, payouts,
    rates or analytics."""
    campaign = db.query(Campaign).filter(Campaign.public_slug == slug, Campaign.public_share_enabled == True).first()  # noqa: E712
    if not campaign or campaign.status == CampaignStatus.DRAFT:
        raise HTTPException(status_code=404, detail="This campaign page isn't available.")
    svc.sync_campaign_status(db, campaign)
    kit = campaign.brand_kit
    lifecycle = svc.lifecycle(campaign)
    windows = svc.slot_windows(campaign)
    return {
        "slug": campaign.public_slug,
        "campaign_id": campaign.id,
        "code": svc.campaign_code(campaign.id),
        "riders": {"joined": svc.slots_used(db, campaign.id), "required": campaign.total_slots},
        # Campaign-level area only: the target and radius, never rider positions or routes.
        "area": {"lat": campaign.target_lat, "lng": campaign.target_lng, "radius_km": geo.current_radius(campaign)}
        if geo.is_targeted(campaign) else None,
        "approved_photos": _public_photos(db, campaign, limit=12),
        "name": campaign.name,
        # Third-party logos and banners appear only once an admin confirms FlexRiders may use them publicly.
        "brand": {
            "name": campaign.brand.name if campaign.brand else None,
            "logo_url": campaign.brand.logo if campaign.brand and campaign.brand.public_assets_approved else None,
        },
        "description": campaign.description,
        "image_url": campaign.image_url if campaign.public_image_approved else None,
        "category": CampaignCategory.LABELS.get(campaign.campaign_category or CampaignCategory.STANDARD),
        "terms": terms.terms_dict(terms.current_terms(db, campaign.id)),
        "location_area": campaign.location_area,
        "start_date": campaign.start_date.isoformat(),
        "end_date": fs.effective_end_date(campaign).isoformat(),
        "status": lifecycle["key"],
        "status_label": lifecycle["label"],
        "accepting_riders": lifecycle["key"] == "OPEN",
        "eligible_vehicles": _vehicle_label(campaign),
        "requirements": [line.strip() for line in (campaign.rules or "").splitlines() if line.strip()],
        "photo_slots": [
            {"slot": slot, "label": PhotoSlot.LABELS[slot], "start": w[0], "end": w[1]} for slot, w in windows.items()
        ],
        "tshirt": {
            "required": ks.kit_required(campaign),
            "kit_type": ks.kit_type(campaign),
            "kit_name": ks.kit_name(campaign),
            "sizes": ks.sizes_of(kit) if ks.kit_required(campaign) else [],
            "return_required": ks.return_required(campaign),
            # Where riders collect the kit (names and areas only; contacts stay in the rider app).
            "pickup_points": [
                {"name": l.name, "address": l.address} for l in ks.locations(db, campaign, active_only=True)
            ] if ks.kit_required(campaign) else [],
        },
        "app_link": f"superriders://campaign/{campaign.id}",
    }


def _public_photos(db: Session, campaign: Campaign, limit: int = 12, before_id: Optional[int] = None) -> dict:
    """Approved proof photos only (never pending or rejected), without rider identity. None when the
    campaign doesn't share photos with its brand (its "Brand sees approved photos" switch)."""
    from app.services import feature_service

    if not feature_service.enabled(campaign, "brand_photos"):
        return {"total": 0, "items": [], "next_before_id": None}
    query = db.query(CampaignActivityPhoto).filter(
        CampaignActivityPhoto.campaign_id == campaign.id, CampaignActivityPhoto.status == PhotoStatus.APPROVED
    )
    total = query.count()
    if before_id:
        query = query.filter(CampaignActivityPhoto.id < before_id)
    photos = query.order_by(CampaignActivityPhoto.id.desc()).limit(limit).all()
    return {
        "total": total,
        "items": [
            {"id": p.id, "photo_url": p.photo_url, "date": p.activity.activity_date.isoformat(),
             "slot_label": PhotoSlot.LABELS.get(p.slot) if p.slot else None}
            for p in photos
        ],
        "next_before_id": photos[-1].id if len(photos) == limit else None,
    }


@public_router.get("/{slug}/photos")
def public_campaign_photos(
    slug: str, before_id: Optional[int] = None, limit: int = Query(24, ge=1, le=60), db: Session = Depends(get_db)
):
    campaign = db.query(Campaign).filter(Campaign.public_slug == slug, Campaign.public_share_enabled == True).first()  # noqa: E712
    if not campaign or campaign.status == CampaignStatus.DRAFT:
        raise HTTPException(status_code=404, detail="This campaign page isn't available.")
    return _public_photos(db, campaign, limit=limit, before_id=before_id)


@router.get("/{campaign_id}/rider-visibility")
def campaign_rider_visibility(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Can riders see this campaign, and which riders can join it (with the reason for those who can't)."""
    campaign = _get_campaign(db, campaign_id)
    hidden_reason = svc.rider_visibility(campaign)
    riders = db.query(Rider).filter(Rider.archived_at.is_(None)).order_by(Rider.id).all()
    rows = []
    for rider in riders:
        can_join, reason = svc.join_eligibility(db, campaign, rider)
        rows.append({"rider": _rider_brief(rider), "can_join": can_join and not hidden_reason, "reason": hidden_reason or reason})
    return {
        "visible_to_riders": hidden_reason is None,
        "hidden_reason": hidden_reason,
        "status": campaign.status,
        "visibility": campaign.visibility,
        "remaining_slots": max(svc.slot_capacity(campaign) - svc.slots_used(db, campaign.id), 0),
        "riders_who_can_join": sum(1 for r in rows if r["can_join"]),
        "riders": rows,
    }


@router.get("/{campaign_id}/route-dates")
def campaign_route_dates(
    campaign_id: int, assignment_id: Optional[int] = None, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    """Dates that have a recorded route (for one rider, or any rider in the campaign)."""
    return routes.route_dates(db, _get_campaign(db, campaign_id), assignment_id)


@router.get("/{campaign_id}/routes")
def campaign_routes(
    campaign_id: int,
    day: date = Query(..., alias="date"),
    assignment_id: Optional[int] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Route lines for one day: one rider (assignment_id) or all riders, with first/last fix and distance."""
    campaign = _get_campaign(db, campaign_id)
    return {
        "campaign": {"id": campaign.id, "name": campaign.name},
        "date": day.isoformat(),
        "routes": routes.routes_for_day(db, campaign, day, assignment_id),
    }


@router.get("/{campaign_id}/delete-impact")
def campaign_delete_impact(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    return das.campaign_impact(db, _get_campaign(db, campaign_id))


@router.delete("/{campaign_id}")
def delete_campaign(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Permanent delete, only for draft/cancelled campaigns without riders, activity or money records."""
    campaign = _get_campaign(db, campaign_id)
    try:
        das.hard_delete_campaign(db, campaign, admin)
    except das.DataAdminError as e:
        raise HTTPException(status_code=409, detail=str(e))
    return {"success": True, "message": "Campaign permanently deleted"}


@router.post("/{campaign_id}/riders")
def add_rider_to_campaign(
    campaign_id: int, payload: AdminAddRiderRequest, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    campaign = _get_campaign(db, campaign_id)
    rider = db.query(Rider).filter(Rider.id == payload.rider_id).first()
    if not rider:
        raise HTTPException(status_code=404, detail="Rider not found")
    assignment = _run(
        lambda: svc.admin_add_rider(
            db, campaign, rider, admin, payload.tshirt_size, payload.replacement_for_assignment_id, payload.pickup_location_id,
            payload.kit_collected,
        )
    )
    return _assignment_row(assignment, _accepting(db, campaign))


# ---------------------------------------------------------------------------
# Admin: join requests
# ---------------------------------------------------------------------------

def _approve_blocker(db: Session, a: CampaignApplication) -> Optional[str]:
    """Why an admin can't approve this request yet (None when they can). Mirrors approve_application."""
    if a.status != ApplicationStatus.REQUESTED:
        return None
    campaign, rider = a.campaign, a.rider
    if ks.kit_required(campaign) and ks.request_kit_status(a) != KitStatus.COLLECTED:
        return f"Waiting for {ks.kit_name(campaign, True)} collection"
    if not terms.has_accepted_current(db, campaign.id, a.rider_id):
        return "Waiting for the rider to accept the current terms"
    vehicle = svc.vehicle_block_reason(campaign, rider)
    if vehicle:
        return vehicle
    if campaign.status not in CampaignStatus.PUBLISHED:
        return f"Campaign is {campaign.status.lower()}"
    busy = svc.current_assignment(db, a.rider_id)
    if busy:
        return f"Rider is already in {busy.campaign.name}"
    if rider.archived_at or rider.status not in svc.ELIGIBLE_RIDER_STATUSES:
        return f"Rider is {rider.status.lower()}"
    if svc.slots_used(db, campaign.id) >= svc.slot_capacity(campaign):
        return "Campaign is full"
    return None


def _application_dict(db: Session, a: CampaignApplication) -> dict:
    kit_status = ks.request_kit_status(a)
    blocker = _approve_blocker(db, a)
    return {
        "id": a.id,
        "rider": _rider_brief(a.rider),
        "campaign": {"id": a.campaign.id, "name": a.campaign.name, "status": a.campaign.status},
        "status": a.status,
        "status_label": RequestLabels.CAMPAIGN.get(a.status, a.status),
        "requested_at": a.requested_at,
        "approved_at": a.approved_at,
        "rejected_at": a.rejected_at,
        "rejection_reason": a.rejection_reason,
        "reviewed_by": a.reviewed_by.email if a.reviewed_by_id and a.reviewed_by else None,
        "tshirt_required": ks.kit_required(a.campaign),
        "kit_type": ks.kit_type(a.campaign),
        "kit_name": ks.kit_name(a.campaign),
        "tshirt_size": a.tshirt_size,
        "size_options": ks.sizes_of(a.campaign.brand_kit),
        "pickup_location": a.pickup_location.name if a.pickup_location_id and a.pickup_location else None,
        "kit_status": kit_status,
        "kit_status_label": KitStatus.LABELS.get(kit_status, kit_status),
        "kit_collected_at": a.kit_collected_at,
        "kit_collected_by": a.kit_collected_by.email if a.kit_collected_by_id and a.kit_collected_by else None,
        "terms_accepted_version": terms.accepted_version(db, a.campaign_id, a.rider_id),
        "can_approve": a.status == ApplicationStatus.REQUESTED and blocker is None,
        "approve_blocked_reason": blocker,
        # Kept for older screens
        "rider_busy_in_campaign": (lambda busy: busy.campaign.name if busy and busy.campaign_id != a.campaign_id else None)(svc.current_assignment(db, a.rider_id)),
    }


@router.get("/{campaign_id}/applications")
def list_applications(
    campaign_id: int,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    _get_campaign(db, campaign_id)
    query = db.query(CampaignApplication).filter(CampaignApplication.campaign_id == campaign_id)
    if status and status != "ALL":
        query = query.filter(CampaignApplication.status == status)
    return [_application_dict(db, a) for a in query.order_by(CampaignApplication.requested_at.desc()).all()]


def _get_application(db: Session, campaign_id: int, application_id: int) -> CampaignApplication:
    application = (
        db.query(CampaignApplication)
        .filter(CampaignApplication.id == application_id, CampaignApplication.campaign_id == campaign_id)
        .first()
    )
    if not application:
        raise HTTPException(status_code=404, detail="Request not found")
    return application


@router.post("/{campaign_id}/applications/{application_id}/approve")
def approve_application(
    campaign_id: int,
    application_id: int,
    payload: Optional[ApproveApplicationRequest] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    application = _get_application(db, campaign_id, application_id)
    replacement_for = payload.replacement_for_assignment_id if payload else None
    _run(lambda: svc.approve_application(db, application, admin, replacement_for))
    return _campaign_dict(db, _get_campaign(db, campaign_id))


@router.post("/{campaign_id}/applications/{application_id}/kit")
def set_application_kit(
    campaign_id: int,
    application_id: int,
    payload: RequestKitUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Mark the requester's T-shirt as collected (or back to pending collection)."""
    application = _get_application(db, campaign_id, application_id)
    _run(lambda: svc.mark_request_kit(db, application, admin, payload.collected, payload.tshirt_size))
    return _application_dict(db, application)


@router.post("/{campaign_id}/applications/{application_id}/reject")
def reject_application(
    campaign_id: int,
    application_id: int,
    payload: ReasonRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    application = _get_application(db, campaign_id, application_id)
    _run(lambda: svc.reject_application(db, application, admin, payload.reason))
    return {"success": True}


# ---------------------------------------------------------------------------
# Admin: riders, activity, photos, payouts
# ---------------------------------------------------------------------------

def _get_assignment(db: Session, campaign_id: int, assignment_id: int) -> CampaignAssignment:
    assignment = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.id == assignment_id, CampaignAssignment.campaign_id == campaign_id)
        .first()
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="Campaign rider not found")
    return assignment


@router.get("/{campaign_id}/riders")
def list_campaign_riders(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    accepting = _accepting(db, campaign)
    assignments = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.campaign_id == campaign_id)
        # Each row reads the rider, their days with photos and their payout: load those in a few
        # batched queries instead of several per rider (every query is a round trip to the database).
        .options(
            selectinload(CampaignAssignment.rider),
            selectinload(CampaignAssignment.activities).selectinload(CampaignDailyActivity.photos),
            selectinload(CampaignAssignment.payout),
        )
        .order_by(CampaignAssignment.assigned_at.desc())
        .all()
    )
    return [_assignment_row(a, accepting) for a in assignments]


@router.get("/{campaign_id}/riders/{assignment_id}/activity")
def rider_activity(campaign_id: int, assignment_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    assignment = _get_assignment(db, campaign_id, assignment_id)
    accepting = _accepting(db, assignment.campaign)
    return {**_assignment_row(assignment, accepting), "days": svc.rider_progress(assignment, accepting=accepting)["days"]}


@router.post("/{campaign_id}/riders/{assignment_id}/remove")
def remove_rider(
    campaign_id: int,
    assignment_id: int,
    payload: ReasonRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    assignment = _get_assignment(db, campaign_id, assignment_id)
    _run(lambda: svc.remove_assignment(db, assignment, admin, payload.reason))
    return _campaign_dict(db, _get_campaign(db, campaign_id))


@router.get("/{campaign_id}/photos")
def list_photos(
    campaign_id: int,
    status: Optional[str] = None,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Every proof photo (3 per completed rider-day). Legacy single-photo days are listed as one row each."""
    _get_campaign(db, campaign_id)
    query = db.query(CampaignActivityPhoto).filter(CampaignActivityPhoto.campaign_id == campaign_id).options(
        # Batched: each photo row reads its day, that day's rider, assignment and sibling photos.
        selectinload(CampaignActivityPhoto.activity).selectinload(CampaignDailyActivity.rider),
        selectinload(CampaignActivityPhoto.activity).selectinload(CampaignDailyActivity.assignment),
        selectinload(CampaignActivityPhoto.activity).selectinload(CampaignDailyActivity.photos),
    )
    if status and status != "ALL":
        query = query.filter(CampaignActivityPhoto.status == status)
    rows = [_photo_dict(p) for p in query.all()]

    legacy = db.query(CampaignDailyActivity).filter(
        CampaignDailyActivity.campaign_id == campaign_id,
        CampaignDailyActivity.photo_url.isnot(None),
        ~CampaignDailyActivity.photos.any(),
    )
    if status and status != "ALL":
        legacy = legacy.filter(CampaignDailyActivity.photo_status == status)
    for a in legacy.all():
        rows.append({**_activity_dict(a), "id": None, "activity_id": a.id, "legacy": True, "day_status": a.status})
    rows.sort(key=lambda r: (r["date"], r["activity_id"], r["id"] or 0), reverse=True)
    return rows


def _get_photo(db: Session, campaign_id: int, photo_id: int) -> CampaignActivityPhoto:
    photo = (
        db.query(CampaignActivityPhoto)
        .filter(CampaignActivityPhoto.id == photo_id, CampaignActivityPhoto.campaign_id == campaign_id)
        .first()
    )
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found")
    return photo


@router.post("/{campaign_id}/photos/{photo_id}/approve")
def approve_photo(campaign_id: int, photo_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    photo = _get_photo(db, campaign_id, photo_id)
    return _photo_dict(_run(lambda: svc.review_photo(db, photo, admin, approve=True)))


@router.post("/{campaign_id}/photos/{photo_id}/reject")
def reject_photo(
    campaign_id: int,
    photo_id: int,
    payload: ReasonRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    photo = _get_photo(db, campaign_id, photo_id)
    return _photo_dict(_run(lambda: svc.review_photo(db, photo, admin, approve=False, reason=payload.reason)))


def _get_activity(db: Session, campaign_id: int, activity_id: int) -> CampaignDailyActivity:
    activity = (
        db.query(CampaignDailyActivity)
        .filter(CampaignDailyActivity.id == activity_id, CampaignDailyActivity.campaign_id == campaign_id)
        .first()
    )
    if not activity:
        raise HTTPException(status_code=404, detail="Activity not found")
    return activity


@router.post("/{campaign_id}/activities/{activity_id}/approve")
def approve_activity(campaign_id: int, activity_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    activity = _get_activity(db, campaign_id, activity_id)
    return _activity_dict(_run(lambda: svc.review_activity(db, activity, admin, approve=True)))


@router.post("/{campaign_id}/activities/{activity_id}/reject")
def reject_activity(
    campaign_id: int,
    activity_id: int,
    payload: ReasonRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    activity = _get_activity(db, campaign_id, activity_id)
    return _activity_dict(_run(lambda: svc.review_activity(db, activity, admin, approve=False, reason=payload.reason)))


@router.get("/{campaign_id}/payouts")
def list_payouts(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    _get_campaign(db, campaign_id)
    payouts = (
        db.query(CampaignPayout)
        .filter(CampaignPayout.campaign_id == campaign_id)
        .options(selectinload(CampaignPayout.rider), selectinload(CampaignPayout.assignment))
        .order_by(CampaignPayout.id)
        .all()
    )
    return [_payout_dict(p) for p in payouts]


def _get_payout(db: Session, campaign_id: int, payout_id: int) -> CampaignPayout:
    payout = db.query(CampaignPayout).filter(CampaignPayout.id == payout_id, CampaignPayout.campaign_id == campaign_id).first()
    if not payout:
        raise HTTPException(status_code=404, detail="Payout not found")
    return payout


@router.post("/{campaign_id}/payouts/{payout_id}/approve")
def approve_payout(campaign_id: int, payout_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    payout = _get_payout(db, campaign_id, payout_id)
    return _payout_dict(_run(lambda: svc.approve_payout(db, payout, admin)))


@router.post("/{campaign_id}/payouts/{payout_id}/pay")
def pay_payout(campaign_id: int, payout_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    payout = _get_payout(db, campaign_id, payout_id)
    return _payout_dict(_run(lambda: svc.pay_payout(db, payout, admin)))


class BonusIn(BaseModel):
    assignment_id: int
    amount: float
    reason: str
    already_paid: bool = False
    reference: Optional[str] = None


class BonusCancelIn(BaseModel):
    reason: str


@router.get("/{campaign_id}/bonuses")
def list_bonuses(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    from app.services import bonus_service

    campaign = _get_campaign(db, campaign_id)
    return [bonus_service.bonus_dict(p) for p in bonus_service.campaign_bonuses(db, campaign)]


@router.post("/{campaign_id}/bonuses")
def add_bonus(campaign_id: int, payload: BonusIn, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """A bonus for a rider on this campaign: goes straight into the rider's wallet (or is recorded as already paid)."""
    from app.services import bonus_service

    campaign = _get_campaign(db, campaign_id)
    try:
        payment = bonus_service.add_bonus(db, campaign, admin, payload.assignment_id, payload.amount, payload.reason,
                                          payload.already_paid, payload.reference)
    except bonus_service.BonusError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return bonus_service.bonus_dict(payment)


@router.post("/{campaign_id}/bonuses/{payment_id}/cancel")
def cancel_bonus(campaign_id: int, payment_id: int, payload: BonusCancelIn, db: Session = Depends(get_db),
                 admin: User = Depends(get_current_admin)):
    from app.services import bonus_service

    campaign = _get_campaign(db, campaign_id)
    try:
        payment = bonus_service.cancel_bonus(db, campaign, admin, payment_id, payload.reason)
    except bonus_service.BonusError as e:
        raise HTTPException(status_code=404 if "not found" in str(e) else 400, detail=str(e))
    return bonus_service.bonus_dict(payment)


@router.get("/{campaign_id}/export")
def export_campaign_report(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Campaign", campaign.name])
    writer.writerow(["Brand", campaign.brand.name if campaign.brand else ""])
    writer.writerow(["Dates", f"{campaign.start_date} to {campaign.end_date}"])
    writer.writerow(["Status", campaign.status])
    writer.writerow(["Daily Rate (INR)", campaign.daily_rate])
    f = fs.campaign_fulfillment(db, campaign)
    writer.writerow(["Contracted Rider-Days", f["contracted_rider_days"]])
    writer.writerow(["Delivered Rider-Days", f["delivered_rider_days"]])
    writer.writerow(["Remaining Rider-Days", f["remaining_rider_days"]])
    writer.writerow(["Surplus Rider-Days", f["surplus_rider_days"]])
    writer.writerow(["Fulfilment %", f["fulfillment_pct"]])
    writer.writerow(["Delivery Status", f["delivery_status"]])
    writer.writerow([])
    writer.writerow([
        "Rider ID", "Rider Name", "Phone", "Status", "Performance", "Joined", "Target Days", "Completed Photo-Days", "Remaining Target Days",
        "Completion %", "Missed Days", "Excused Days", "Current Streak", "Longest Streak", "Photos Submitted", "Valid Photos",
        "Daily Rate (INR)", "Earned (INR)", "Paid (INR)", "Pending (INR)", "Payout Status",
    ])
    for assignment in db.query(CampaignAssignment).filter(CampaignAssignment.campaign_id == campaign.id).all():
        row = _assignment_row(assignment)
        writer.writerow([
            row["rider"]["rider_id"], row["rider"]["full_name"], row["rider"]["mobile_number"], row["status"], row["rider_status"],
            assignment.assigned_at.strftime("%Y-%m-%d"), row["target_days"], row["completed_days"], row["remaining_target_days"],
            row["completion_pct"], row["missed_days"], row["excused_days"],
            row["current_streak"], row["longest_streak"], row["photos_submitted"], row["photos_approved"],
            row["daily_rate"], row["earned"], row["paid"], row["pending"], row["payout_status"],
        ])
    safe_name = "".join(ch if ch.isalnum() else "_" for ch in campaign.name).strip("_").lower()
    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=campaign_{safe_name}_{datetime.utcnow():%Y%m%d}.csv"},
    )


# ---------------------------------------------------------------------------
# Rider app
# ---------------------------------------------------------------------------

def _participation_status(db: Session, campaign: Campaign, rider: Rider) -> Optional[str]:
    assignment = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.campaign_id == campaign.id, CampaignAssignment.rider_id == rider.id)
        .order_by(CampaignAssignment.id.desc())
        .first()
    )
    if assignment:
        return assignment.status
    application = (
        db.query(CampaignApplication)
        .filter(CampaignApplication.campaign_id == campaign.id, CampaignApplication.rider_id == rider.id)
        .order_by(CampaignApplication.id.desc())
        .first()
    )
    return application.status if application else None


def _requirement_lines(campaign: Campaign) -> list:
    """Rider requirements exactly as set on the campaign (rules, plus a brand request's structured
    requirements). Nothing is added that the campaign didn't specify."""
    lines = [line.strip() for line in (campaign.rules or "").splitlines() if line.strip()]
    try:
        req = json.loads(campaign.rider_requirements) if campaign.rider_requirements else {}
    except ValueError:
        req = {}
    if isinstance(req, dict):
        if req.get("min_age") and req.get("max_age"):
            lines.append(f"Age {req['min_age']}–{req['max_age']}")
        if req.get("driving_license_required") or req.get("driving_license"):
            lines.append("Valid driving licence")
        if req.get("gender") and req["gender"] not in ("ANY", "Any"):
            lines.append(f"{str(req['gender']).title()} riders")
        if req.get("experience"):
            lines.append(str(req["experience"]))
        if req.get("languages"):
            lines.append("Languages: " + ", ".join(req["languages"]))
        if req.get("other_requirements"):
            lines.append(str(req["other_requirements"]))
    return list(dict.fromkeys(lines))


def _daily_hours(campaign: Campaign) -> Optional[float]:
    start, end = geo.parse_clock(campaign.daily_start_time), geo.parse_clock(campaign.daily_end_time)
    if not start or not end:
        return None
    minutes = (end[0] * 60 + end[1]) - (start[0] * 60 + start[1])
    return round(minutes / 60, 1) if minutes > 0 else None


def _rider_campaign_card(db: Session, campaign: Campaign, rider: Rider, rider_coords: Optional[Tuple[float, float]] = None) -> dict:
    current = rider_coords or geo.fresh_rider_location(rider)
    can_join, reason = svc.join_eligibility(db, campaign, rider, rider_coords=current)
    data = _campaign_dict(db, campaign, with_stats=False)
    # What the brand pays and internal review details are private: riders see only their own payout.
    for private in ("brand_contract_value", "brand_payment_due_date", "allow_payout_beyond_contract", "created_at", "updated_at",
                    "admin_feedback", "approved_by", "brand_status", "requested_by_brand", "submitted_at", "approved_at",
                    "estimated_budget", "expected_rider_rate", "campaign_objective"):
        data.pop(private, None)
    geo_data = data.pop("geo")
    used = svc.slots_used(db, campaign.id)
    reserved = svc.slots_reserved(db, campaign.id)
    capacity = svc.slot_capacity(campaign)
    match = geo.rider_match(campaign, current, geo.working_areas_of(rider), svc.last_known_for(db, campaign, rider, current))
    starts_at = geo.parse_campaign_start_datetime(campaign.start_date, campaign.daily_start_time)
    seconds_to_start = (starts_at - geo.now_ist()).total_seconds()
    brand = campaign.brand
    data.update(
        {
            "brand_logo": brand.logo if brand else None,
            "target": {"lat": campaign.target_lat, "lng": campaign.target_lng, "radius_km": geo_data["current_radius_km"]}
            if geo_data["targeted"] else None,
            # Where the rider stands, without the internal priority tier.
            "distance_km": match["distance_km"],
            "in_my_area": bool(match["working_area"]),
            "my_area_label": match["working_area"],
            "starts_at": starts_at.isoformat(),
            "seconds_to_start": max(int(seconds_to_start), 0),
            "opening_soon": 0 < seconds_to_start <= settings.OPENING_SOON_HOURS * 3600,
            "daily_hours": _daily_hours(campaign),
            "requirements": _requirement_lines(campaign),
            "filled_slots": reserved,
            "approved_riders": used,
            "slot_capacity": capacity,
            "remaining_slots": max(capacity - reserved, 0),
            "target_reached": svc.target_reached(db, campaign),
            "my_status": _participation_status(db, campaign, rider),
            "can_join": can_join,
            "join_blocked_reason": reason,
            # Riders only see (and can choose) active pickup locations.
            "brand_kit": _kit_dict(db, campaign, active_only=True),
            # Current Terms & Conditions and whether this rider still has to accept them.
            "terms": terms.rider_status(db, campaign.id, rider.id),
            # Auto / Three Wheeler: each photo must show this number plate.
            "plate_in_photos": rider.vehicle_category in VehicleCategory.PLATE_IN_PHOTOS,
            "my_vehicle_number": rider.vehicle_number,
        }
    )
    return data


def _save_rider_location(db: Session, rider: Rider, coords: Optional[Tuple[float, float]]) -> None:
    """Keeps the rider's latest location while the app is in use (written at most every 2 minutes unless
    they moved more than 200 m), for matching them to geo-targeted campaigns."""
    if not coords:
        return
    now = datetime.utcnow()
    prev = (rider.last_lat, rider.last_lng) if geo.valid_coords(rider.last_lat, rider.last_lng) else None
    if prev and rider.last_located_at and now - rider.last_located_at < timedelta(minutes=2) and geo.haversine_km(prev, coords) < 0.2:
        return
    rider.last_lat, rider.last_lng, rider.last_located_at = coords[0], coords[1], now
    db.commit()


def _coords(lat: Optional[float], lng: Optional[float]) -> Optional[Tuple[float, float]]:
    if lat is None or lng is None:
        return None
    if not geo.valid_coords(lat, lng):
        raise HTTPException(status_code=400, detail="Invalid location.")
    return float(lat), float(lng)


@rider_router.get("")
def rider_campaigns(
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    rider: Rider = Depends(get_current_rider),
    db: Session = Depends(get_db),
):
    """The rider's campaigns. lat/lng: the device's current location (sent while the app is open). Geo-
    targeted campaigns are listed only once they reach the rider (current location or a working area);
    those matching both come first. Untargeted campaigns are listed for every eligible rider."""
    today = svc.today_ist()
    rider_coords = _coords(lat, lng)
    _save_rider_location(db, rider, rider_coords)
    current = rider_coords or geo.fresh_rider_location(rider)
    working_areas = geo.working_areas_of(rider)

    # Every non-closed campaign is checked with the same rule the admin page uses (svc.rider_visibility),
    # so the logged reasons match exactly why a campaign is hidden. Upcoming campaigns, plus today's until
    # their daily start time.
    query = db.query(Campaign).filter(
        ~Campaign.status.in_((CampaignStatus.COMPLETED, CampaignStatus.CANCELLED)),
        Campaign.visibility == CampaignVisibility.PUBLIC,
        Campaign.start_date >= today,
    )
    # Vehicle eligibility decides visibility too: only campaigns open to all vehicles or to this rider's
    # vehicle come back from the database (the stored list is canonical codes, e.g. "AUTO,TWO_WHEELER").
    vehicle_open = or_(Campaign.eligible_vehicle_categories.is_(None), Campaign.eligible_vehicle_categories == "")
    if rider.vehicle_category:
        vehicle_open = or_(vehicle_open, ("," + Campaign.eligible_vehicle_categories + ",").like(f"%,{rider.vehicle_category},%"))
    # Riders only discover campaigns once their profile is approved.
    approval_message = svc.approval_block_message(rider)
    candidates = [] if approval_message else query.filter(vehicle_open).options(*svc.LIST_LOAD).order_by(Campaign.start_date, Campaign.id).all()
    active = svc.current_assignment(db, rider.id)
    public, hidden, cards = [], {}, []
    for c in candidates:
        svc.sync_campaign_status(db, c, today)
        reason = svc.rider_visibility(c, today) or svc.vehicle_block_reason(c, rider)
        tier = None
        if not reason and geo.is_targeted(c):
            match = geo.rider_match(c, current, working_areas, svc.last_known_for(db, c, rider, current))
            reason, tier = (None, match["tier"]) if match["in_reach"] else (f"Out of reach ({match['reason']})", None)
        if reason:
            hidden[c.id] = reason
            continue
        public.append(c)
        if not active or c.id != active.campaign_id:
            cards.append((tier or 6, _rider_campaign_card(db, c, rider, rider_coords=current)))

    if settings.CAMPAIGN_VISIBILITY_LOG:
        visibility_log.info(
            "rider campaigns: rider=%s (%s, status=%s) today=%s returned=%s hidden=%s",
            rider.rider_id, rider.id, rider.status, today,
            [(c.id, c.status) for c in public], hidden,
        )
    # Best match first (both signals, then current location, then working area, then expanded reach,
    # then last known location, then untargeted), nearest first within a tier, then soonest start.
    cards.sort(key=lambda tc: (tc[0], tc[1]["distance_km"] if tc[1]["distance_km"] is not None else 1e9, tc[1]["starts_at"]))
    targeted_needs_location = not current and not working_areas and any(geo.is_targeted(c) for c in candidates)

    active_data = None
    if active:
        svc.sync_campaign_status(db, active.campaign, today)
        progress = svc.rider_progress(active, today, accepting=_accepting(db, active.campaign))
        active_data = {**_rider_campaign_card(db, active.campaign, rider, rider_coords=current),
                       "progress": {k: v for k, v in progress.items() if k != "days"}}

    pending = svc.pending_application(db, rider.id)
    past = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.rider_id == rider.id, ~CampaignAssignment.status.in_(AssignmentStatus.CURRENT))
        .order_by(CampaignAssignment.assigned_at.desc())
        .all()
    )
    rejected = (
        db.query(CampaignApplication)
        .filter(CampaignApplication.rider_id == rider.id, CampaignApplication.status == ApplicationStatus.REJECTED)
        .order_by(CampaignApplication.requested_at.desc())
        .all()
    )
    history = [
        {
            **_campaign_dict(db, a.campaign, with_stats=False),
            "my_status": a.status,
            "earned": a.payout.total_amount if a.payout else 0,
            "completed_days": a.payout.eligible_days if a.payout else 0,
            "ended_at": a.ended_at,
        }
        for a in past
    ] + [
        {**_campaign_dict(db, a.campaign, with_stats=False), "my_status": a.status, "rejection_reason": a.rejection_reason, "ended_at": a.rejected_at}
        for a in rejected
    ]
    for h in history:
        for private in ("brand_contract_value", "brand_payment_due_date", "admin_feedback", "approved_by", "geo",
                        "estimated_budget", "expected_rider_rate", "campaign_objective"):
            h.pop(private, None)

    from app.services.realtime_service import campaign_realtime_config

    return {
        "available": [card for _, card in cards],
        "approval_message": approval_message,  # Shown instead of the list until the profile is approved
        "location_message": "Location permission is required to show campaigns near you." if targeted_needs_location else None,
        "my_location": {"lat": current[0], "lng": current[1], "live": rider_coords is not None} if current else None,
        "working_areas": working_areas,
        "realtime": campaign_realtime_config(),
        "active": active_data,
        "pending_request": {**_rider_campaign_card(db, pending.campaign, rider, rider_coords=current),
                            "my_request": _rider_request_dict(pending)} if pending else None,
        "history": history,
    }


def _rider_visible_campaign(db: Session, campaign_id: int, rider: Rider, joining: bool = False) -> Campaign:
    """The campaign if this rider may see it: riders who requested or were assigned always can; everyone
    else only sees published, upcoming campaigns (the Available list). joining: let the join endpoint give
    its own refusal ("already started", "ended", ...) instead of "not found"."""
    campaign = _get_campaign(db, campaign_id)
    took_part = (
        db.query(CampaignApplication.id)
        .filter(CampaignApplication.campaign_id == campaign.id, CampaignApplication.rider_id == rider.id)
        .first()
        or db.query(CampaignAssignment.id)  # Riders an admin added directly have no request
        .filter(CampaignAssignment.campaign_id == campaign.id, CampaignAssignment.rider_id == rider.id)
        .first()
    )
    if took_part:
        return campaign
    # Everyone else sees only what the Available list shows: published, upcoming campaigns.
    if campaign.visibility != CampaignVisibility.PUBLIC:
        raise HTTPException(status_code=404, detail="Campaign not found")
    svc.sync_campaign_status(db, campaign)
    if joining:
        return campaign  # join_eligibility gives the specific refusal (approval, vehicle, started, ended, ...)
    approval = svc.approval_block_message(rider)
    if approval:
        raise HTTPException(status_code=404, detail=approval)
    if svc.vehicle_block_reason(campaign, rider):
        raise HTTPException(status_code=404, detail=VEHICLE_HIDDEN)
    hidden = svc.rider_visibility(campaign)
    if hidden:
        started = hidden.startswith("Started")
        raise HTTPException(status_code=404, detail=svc.LIVE_JOIN_CLOSED if started else "This campaign isn't open to new riders.")
    return campaign


VEHICLE_HIDDEN = "This campaign is not available for your vehicle."


@rider_router.get("/{campaign_id}")
def rider_campaign_detail(
    campaign_id: int,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
    rider: Rider = Depends(get_current_rider),
    db: Session = Depends(get_db),
):
    campaign = _rider_visible_campaign(db, campaign_id, rider)
    rider_coords = _coords(lat, lng)
    _save_rider_location(db, rider, rider_coords)
    data = _rider_campaign_card(db, campaign, rider, rider_coords=rider_coords)
    assignment = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.campaign_id == campaign.id, CampaignAssignment.rider_id == rider.id)
        .order_by(CampaignAssignment.id.desc())
        .first()
    )
    data["progress"] = svc.rider_progress(assignment, accepting=_accepting(db, campaign)) if assignment else None
    kit = db.query(RiderBrandKit).filter(RiderBrandKit.assignment_id == assignment.id).first() if assignment else None
    data["my_kit"] = _rider_kit_dict(kit)
    # The rider's latest request for this campaign, so the app can show its status and pickup details.
    request = (
        db.query(CampaignApplication)
        .filter(CampaignApplication.campaign_id == campaign.id, CampaignApplication.rider_id == rider.id)
        .order_by(CampaignApplication.id.desc())
        .first()
    )
    data["my_request"] = _rider_request_dict(request)
    if assignment and not kit:
        # Joined a campaign that needs no T-shirt (or the rider's kit record isn't created yet).
        data["my_kit"] = {"status": KitStatus.NOT_REQUIRED, "status_label": KitStatus.LABELS[KitStatus.NOT_REQUIRED]} if not ks.kit_required(campaign) else None
    data["kit_return"] = _rider_return_block(db, campaign, assignment, kit)
    return data


@rider_router.get("/{campaign_id}/video")
def rider_campaign_video(campaign_id: int, rider: Rider = Depends(get_current_rider), db: Session = Depends(get_db)):
    """The campaign video for a rider who can see the campaign (approved, eligible vehicle)."""
    campaign = _rider_visible_campaign(db, campaign_id, rider)
    video = _video_playback(campaign)
    if not video["url"]:
        raise HTTPException(status_code=404, detail="This campaign has no video.")
    return video


def _rider_return_block(db: Session, campaign: Campaign, assignment: Optional[CampaignAssignment], kit: Optional[RiderBrandKit]) -> Optional[dict]:
    """T-shirt return details for the rider once their part of the campaign is over."""
    if not kit:
        return None
    status = ks.return_status(campaign, kit)
    if status == KitReturnStatus.NOT_REQUIRED:
        return None
    brand_kit = campaign.brand_kit
    return {
        "status": status,
        "status_label": KitReturnStatus.LABELS[status],
        "kit_name": ks.kit_name(campaign),
        "due": ks.return_due(campaign, assignment, svc.today_ist()),
        "incentive": ks.return_incentive(campaign),
        "instructions": brand_kit.return_instructions if brand_kit else None,
        "locations": [_location_dict(l) for l in ks.locations(db, campaign, active_only=True, purpose=LocationPurpose.RETURN)],
        "returned_at": kit.returned_at,
        "incentive_credited": status == KitReturnStatus.INCENTIVE_CREDITED,
        "incentive_amount": kit.return_payment.amount if kit.return_payment else None,
    }


@rider_router.post("/{campaign_id}/join")
def join_campaign(
    campaign_id: int,
    payload: Optional[JoinCampaignRequest] = None,
    rider: Rider = Depends(get_current_rider),
    db: Session = Depends(get_db),
):
    campaign = _rider_visible_campaign(db, campaign_id, rider, joining=True)
    size = payload.tshirt_size if payload else None
    location_id = payload.pickup_location_id if payload else None
    terms_version = payload.terms_version if payload else None
    rider_coords = _coords(payload.lat, payload.lng) if payload else None
    _save_rider_location(db, rider, rider_coords)
    _run(lambda: svc.request_to_join(db, campaign, rider, size, location_id, terms_version, rider_coords=rider_coords))
    return _rider_campaign_card(db, campaign, rider, rider_coords=rider_coords)


@rider_router.post("/{campaign_id}/terms/accept")
def accept_campaign_terms(
    campaign_id: int, payload: TermsAcceptRequest, rider: Rider = Depends(get_current_rider), db: Session = Depends(get_db)
):
    """The rider accepts the campaign's CURRENT terms version (e.g. after it was updated). The server
    records the acceptance itself; an old or made-up version is refused."""
    campaign = _rider_visible_campaign(db, campaign_id, rider)
    if terms.current_terms(db, campaign.id) is None:
        raise HTTPException(status_code=400, detail="This campaign has no Terms & Conditions to accept.")
    try:
        terms.accept(db, campaign, rider, payload.version, source="UPDATE")
    except terms.TermsError as e:
        raise HTTPException(status_code=400, detail=str(e))
    return terms.rider_status(db, campaign.id, rider.id)


@rider_router.post("/{campaign_id}/withdraw")
def withdraw_campaign_request(campaign_id: int, rider: Rider = Depends(get_current_rider), db: Session = Depends(get_db)):
    campaign = _rider_visible_campaign(db, campaign_id, rider)
    _run(lambda: svc.withdraw_request(db, campaign, rider))
    return _rider_campaign_card(db, campaign, rider)


@rider_router.post("/{campaign_id}/route-points")
def upload_route_points(
    campaign_id: int, payload: RoutePointsUpload, rider: Rider = Depends(get_current_rider), db: Session = Depends(get_db)
):
    """GPS points recorded by the app while the rider's route is on."""
    assignment = svc.current_assignment(db, rider.id)
    if not assignment or assignment.campaign_id != campaign_id:
        raise HTTPException(status_code=400, detail="You are not active in this campaign.")
    try:
        kept = routes.record_points(db, assignment, [p.model_dump() for p in payload.points])
    except routes.RouteError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if kept:
        from app.services.realtime_service import broadcast_admin_update

        broadcast_admin_update(assignment.campaign, "route_points", assignment_id=assignment.id)
    return {"received": len(payload.points), "stored": kept}


@rider_router.get("/{campaign_id}/my-route")
def my_route(
    campaign_id: int, day: Optional[date] = Query(None, alias="date"), rider: Rider = Depends(get_current_rider), db: Session = Depends(get_db)
):
    """The rider's own recorded route for a day (default today): the trail, first/last fix and distance,
    all from the points their phone uploaded."""
    assignment = (
        db.query(CampaignAssignment)
        .filter(CampaignAssignment.campaign_id == campaign_id, CampaignAssignment.rider_id == rider.id)
        .order_by(CampaignAssignment.id.desc())
        .first()
    )
    if not assignment:
        raise HTTPException(status_code=404, detail="You are not part of this campaign.")
    day = day or svc.today_ist()
    found = routes.routes_for_day(db, assignment.campaign, day, assignment.id)
    route = found[0] if found else None
    return {
        "date": day.isoformat(),
        "points": route["points"] if route else [],
        "started_at": route["started_at"] if route else None,
        "ended_at": route["ended_at"] if route else None,
        "distance_km": route["distance_km"] if route else 0,
        "point_count": route["point_count"] if route else 0,
    }


@rider_router.post("/{campaign_id}/activity")
async def submit_daily_proof(
    campaign_id: int,
    photo: UploadFile = File(...),
    slot: Optional[str] = Form(None),  # MORNING / AFTERNOON / EVENING / NIGHT (the campaign's own slots)
    # Where and when the photo was taken; sent by the app when the campaign has Photo location on.
    latitude: Optional[float] = Form(None),
    longitude: Optional[float] = Form(None),
    accuracy: Optional[float] = Form(None),
    captured_at: Optional[datetime] = Form(None),
    rider: Rider = Depends(get_current_rider),
    db: Session = Depends(get_db),
):
    assignment = svc.current_assignment(db, rider.id)
    if not assignment or assignment.campaign_id != campaign_id:
        raise HTTPException(status_code=400, detail="You are not active in this campaign.")
    # Validate before storing the file.
    _run(lambda: svc.sync_campaign_status(db, assignment.campaign))
    if assignment.status != AssignmentStatus.ACTIVE or not svc.is_running(assignment.campaign):
        raise HTTPException(status_code=400, detail="This campaign is not accepting proof today.")
    if svc.target_reached(db, assignment.campaign):
        raise HTTPException(status_code=400, detail="Campaign target reached. No more proof is needed for this campaign.")
    content, extension = await _read_image(photo)
    content_hash = hashlib.sha256(content).hexdigest()
    slot = _run(lambda: svc.check_photo_upload(db, assignment, content_hash, slot))  # Before storing the file
    # campaign-proofs/<campaign>/<rider>/<random>.jpg: grouped for browsing; the random name means a retake
    # never overwrites a rejected photo (its history stays), and duplicates are caught by content hash.
    photo_url = _store_image(content, extension, f"campaign-proofs/{campaign_id}/{rider.id}")
    location = None
    if latitude is not None and longitude is not None and -90 <= latitude <= 90 and -180 <= longitude <= 180:
        if captured_at is not None and captured_at.tzinfo is not None:
            captured_at = captured_at.astimezone(timezone.utc).replace(tzinfo=None)
        location = {"latitude": latitude, "longitude": longitude, "accuracy": accuracy, "captured_at": captured_at}
    activity = _run(lambda: svc.submit_activity(db, assignment, photo_url, content_hash, slot, location))
    from app.services import feature_service
    from app.services.realtime_service import broadcast_admin_update

    broadcast_admin_update(assignment.campaign, "photo_submitted")
    when = PhotoSlot.LABELS.get(slot or "", "Campaign")
    needs_review = feature_service.enabled(assignment.campaign, "admin_approval")
    svc.send_notification(
        db=db, is_admin=True, category="PHOTO", reference_id=str(assignment.campaign.id),
        title=f"Photo uploaded: {rider.full_name}",
        message=f"{when} photo for {assignment.campaign.name} "
        + ("is waiting for verification." if needs_review else "was approved automatically (admin approval is off)."),
        dedupe_key=f"PHOTO:{activity.id}:{slot or '-'}:{content_hash[:12]}",
    )
    counts = svc.photo_counts(activity)
    return {
        "id": activity.id,
        "date": activity.activity_date.isoformat(),
        "photo_url": photo_url,
        "photo_status": activity.photo_status,
        "status": activity.status,
        "photos_required": counts["required"],
        "photos_valid": counts["valid"],
        "photos_pending": counts["pending"],
        "photos_uploaded": counts["uploaded"],
        "slot": slot,
        "slots": svc.slot_rows(activity, assignment.campaign),
    }


# ---------------------------------------------------------------------------
# Admin: fulfilment, recovery, extensions, brand money, brand kit, corrections
# ---------------------------------------------------------------------------

class FeatureConfigUpdate(BaseModel):
    features: Dict[str, bool] = {}
    photo_slots: List[str]
    photo_slot_windows: Optional[Dict[str, List[str]]] = None
    tracking_interval_sec: Optional[int] = None


@router.get("/{campaign_id}/features")
def campaign_features(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """This campaign's Features & Tracking Configuration (only this campaign; there is no global setting)."""
    from app.services import feature_service

    return feature_service.admin_view(_get_campaign(db, campaign_id))


@router.put("/{campaign_id}/features")
def update_campaign_features(
    campaign_id: int, payload: FeatureConfigUpdate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    from app.services import feature_service

    campaign = _get_campaign(db, campaign_id)
    try:
        feature_service.save(db, campaign, admin, payload.features, payload.photo_slots,
                             payload.photo_slot_windows, payload.tracking_interval_sec)
    except (feature_service.FeatureError, svc.CampaignError) as e:
        raise HTTPException(status_code=400, detail=str(e))
    from app.services.realtime_service import broadcast_campaign_update

    broadcast_campaign_update(campaign, "features_updated")
    db.refresh(campaign)
    return feature_service.admin_view(campaign)


@router.delete("/{campaign_id}/features")
def reset_campaign_features(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Back to the default features for this campaign only."""
    from app.services import feature_service

    campaign = _get_campaign(db, campaign_id)
    feature_service.reset(db, campaign, admin)
    from app.services.realtime_service import broadcast_campaign_update

    broadcast_campaign_update(campaign, "features_updated")
    db.refresh(campaign)
    return feature_service.admin_view(campaign)


@router.get("/{campaign_id}/fulfillment")
def campaign_fulfillment(
    campaign_id: int,
    riders_available: Optional[int] = Query(None, ge=0),
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    campaign = _get_campaign(db, campaign_id)
    result = fs.campaign_fulfillment(db, campaign, riders_available=riders_available)
    result.pop("rider_performance", None)
    result.pop("contract_activity_ids", None)
    return result


@router.post("/{campaign_id}/replacement-slots")
def set_replacement_slots(
    campaign_id: int,
    payload: ReplacementSlotsRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    campaign = _get_campaign(db, campaign_id)
    if campaign.status in CampaignStatus.CLOSED:
        raise HTTPException(status_code=400, detail="This campaign is closed.")
    if campaign.total_slots + payload.extra_replacement_slots < svc.slots_used(db, campaign.id):
        raise HTTPException(status_code=400, detail="Slots cannot be lower than the number of riders already assigned.")
    campaign.extra_replacement_slots = payload.extra_replacement_slots
    db.commit()
    svc.sync_campaign_status(db, campaign)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_REPLACEMENT_SLOTS", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Replacement slots set to {payload.extra_replacement_slots} (contracted rider-days unchanged)")
    return _campaign_dict(db, campaign)


@router.post("/{campaign_id}/extensions")
def approve_extension(
    campaign_id: int,
    payload: ExtensionCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Adds dates to recover a shortfall. Never changes contracted rider-days."""
    campaign = _get_campaign(db, campaign_id)
    if campaign.status in CampaignStatus.CLOSED or campaign.status == CampaignStatus.DRAFT:
        raise HTTPException(status_code=400, detail="Extensions can only be added to a published, open campaign.")
    current_end = fs.effective_end_date(campaign)
    if payload.start_date != current_end + timedelta(days=1):
        raise HTTPException(status_code=400, detail=f"The extension must start on {(current_end + timedelta(days=1)):%d %b %Y}, the day after the current end date.")
    remaining = fs.campaign_fulfillment(db, campaign)["remaining_rider_days"]
    extension = CampaignExtension(
        campaign_id=campaign.id,
        start_date=payload.start_date,
        end_date=payload.end_date,
        reason=payload.reason.strip(),
        rider_day_target=remaining,
        approved_by_id=admin.id,
    )
    db.add(extension)
    db.commit()
    db.refresh(campaign)
    svc.sync_campaign_status(db, campaign)
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_EXTENDED", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Extended {payload.start_date:%d %b} to {payload.end_date:%d %b} to recover {remaining} rider-days: {extension.reason}")
    for a in campaign.assignments:
        if a.status in AssignmentStatus.CURRENT and a.rider.user_id:
            svc.send_notification(db=db, user_id=a.rider.user_id, title="Campaign extended",
                                  message=f"{campaign.name} now runs until {payload.end_date:%d %b %Y}.",
                                  category="CAMPAIGN", reference_id=str(campaign.id))
    return _campaign_dict(db, campaign)


def _brand_payment_dict(r: BrandPaymentRecord) -> dict:
    return {
        "id": r.id, "kind": r.kind, "amount": r.amount, "record_date": r.record_date.isoformat(),
        "payment_mode": r.payment_mode, "payment_mode_label": BrandPaymentMode.LABELS.get(r.payment_mode) if r.payment_mode else None,
        "reference": r.reference, "note": r.note,
        "status": r.status or BrandPaymentRecordStatus.RECORDED,
        "cancel_reason": r.cancel_reason, "cancelled_at": r.cancelled_at,
        "cancelled_by": r.cancelled_by.email if r.cancelled_by else None,
        "created_by": r.created_by.email if r.created_by else None, "created_at": r.created_at, "updated_at": r.updated_at,
    }


@router.get("/{campaign_id}/brand-payments")
def list_brand_payments(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    records = db.query(BrandPaymentRecord).filter(BrandPaymentRecord.campaign_id == campaign.id).order_by(BrandPaymentRecord.record_date.desc(), BrandPaymentRecord.id.desc()).all()
    return {
        "summary": fs.brand_financials(db, campaign),
        "records": [_brand_payment_dict(r) for r in records],
        "modes": [{"value": k, "label": v} for k, v in BrandPaymentMode.LABELS.items() if k != "CARD"],
    }


@router.post("/{campaign_id}/brand-payments")
def add_brand_payment(
    campaign_id: int,
    payload: BrandPaymentCreate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Explicit admin entry, added to the history (earlier records are never changed). Delivery shortfalls never
    create these automatically, and they never touch rider earnings or payouts."""
    campaign = _get_campaign(db, campaign_id)
    summary = fs.brand_financials(db, campaign)
    if payload.kind == BrandPaymentKind.REFUND and payload.amount > summary["net_received"]:
        raise HTTPException(status_code=400, detail="A refund cannot be more than the amount received.")
    data = payload.model_dump()
    data.pop("campaign_id", None)
    db.add(BrandPaymentRecord(campaign_id=campaign.id, brand_id=campaign.brand_id, created_by_id=admin.id, status=BrandPaymentRecordStatus.RECORDED, **data))
    db.commit()
    mode = f" by {BrandPaymentMode.LABELS[payload.payment_mode]}" if payload.payment_mode else ""
    log_admin_action(db=db, admin_user=admin, action=f"BRAND_PAYMENT_{payload.kind}", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"{payload.kind.title()} ₹{payload.amount:,.2f}{mode} for {campaign.name}" + (f" (ref {payload.reference})" if payload.reference else ""))
    return list_brand_payments(campaign_id, db, admin)


@router.post("/{campaign_id}/brand-payments/{record_id}/cancel")
def cancel_brand_payment(
    campaign_id: int,
    record_id: int,
    payload: BrandPaymentCancel,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    """Marks a wrong entry as cancelled. It stays in the history (with who and why) but no longer counts."""
    campaign = _get_campaign(db, campaign_id)
    record = db.query(BrandPaymentRecord).filter(BrandPaymentRecord.id == record_id, BrandPaymentRecord.campaign_id == campaign.id).first()
    if not record:
        raise HTTPException(status_code=404, detail="Payment record not found")
    if record.status == BrandPaymentRecordStatus.CANCELLED:
        raise HTTPException(status_code=400, detail="This record is already cancelled.")
    summary = fs.brand_financials(db, campaign)
    if record.kind == BrandPaymentKind.RECEIVED and summary["received"] - record.amount < summary["refunded"] - 0.001:
        raise HTTPException(status_code=400, detail="Refunds would be more than the amount received. Cancel the refund first.")
    record.status = BrandPaymentRecordStatus.CANCELLED
    record.cancel_reason = payload.reason.strip()
    record.cancelled_at = datetime.utcnow()
    record.cancelled_by_id = admin.id
    db.commit()
    log_admin_action(db=db, admin_user=admin, action="BRAND_PAYMENT_CANCELLED", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Cancelled {record.kind.title()} ₹{record.amount:,.2f} of {record.record_date:%d %b %Y} for {campaign.name}: {record.cancel_reason}")
    return list_brand_payments(campaign_id, db, admin)


@router.get("/{campaign_id}/adjustments")
def list_adjustments(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    _get_campaign(db, campaign_id)
    items = db.query(FinancialAdjustment).filter(FinancialAdjustment.campaign_id == campaign_id).order_by(FinancialAdjustment.created_at.desc()).all()
    return [
        {"id": a.id, "rider": _rider_brief(a.rider), "kind": a.kind, "amount": a.amount, "status": a.status, "note": a.note,
         "created_at": a.created_at, "resolved_at": a.resolved_at}
        for a in items
    ]


@router.post("/{campaign_id}/adjustments/{adjustment_id}/resolve")
def resolve_adjustment(
    campaign_id: int,
    adjustment_id: int,
    payload: AdjustmentResolve,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    adjustment = db.query(FinancialAdjustment).filter(FinancialAdjustment.id == adjustment_id, FinancialAdjustment.campaign_id == campaign_id).first()
    if not adjustment:
        raise HTTPException(status_code=404, detail="Adjustment not found")
    if adjustment.status != AdjustmentStatus.OPEN:
        raise HTTPException(status_code=400, detail="This adjustment is already resolved.")
    adjustment.status = payload.status
    adjustment.resolved_at = datetime.utcnow()
    adjustment.resolved_by_id = admin.id
    if payload.note:
        adjustment.note = f"{adjustment.note or ''} Resolution: {payload.note}".strip()
    db.commit()
    log_admin_action(db=db, admin_user=admin, action=f"ADJUSTMENT_{payload.status}", target_type="CAMPAIGN", target_id=str(campaign_id),
                     details=f"Overpayment of ₹{adjustment.amount:,.2f} for {adjustment.rider.rider_id} marked {payload.status.lower()}")
    return list_adjustments(campaign_id, db, admin)


def _kit_run(action):
    try:
        return action()
    except ks.KitError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/{campaign_id}/brand-kit")
def get_brand_kit(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    kits = db.query(RiderBrandKit).filter(RiderBrandKit.campaign_id == campaign.id).order_by(RiderBrandKit.id).all()
    return {
        "kit": _kit_dict(db, campaign),
        "summary": ks.summary(db, campaign),
        "riders": [_rider_kit_dict(k) for k in kits],
        "statuses": [{"value": s, "label": KitStatus.LABELS[s]} for s in KitStatus.ALL],
        "return_summary": ks.return_summary(db, campaign),
    }


@router.put("/{campaign_id}/brand-kit")
def update_brand_kit(
    campaign_id: int,
    payload: BrandKitUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    campaign = _get_campaign(db, campaign_id)
    kit = _kit_run(lambda: ks.update_kit(
        db, campaign, payload.tshirt_required, payload.size_options, payload.instructions,
        payload.return_required, payload.return_incentive, payload.return_instructions, payload.kit_type,
    ))
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_BRAND_KIT_UPDATED", target_type="CAMPAIGN", target_id=str(campaign.id),
                     details=f"Brand kit updated ({ks.kit_name(campaign)} {'required' if kit.tshirt_required else 'not required'}; sizes {kit.size_options})")
    return get_brand_kit(campaign_id, db, admin)


def _get_location(db: Session, campaign_id: int, location_id: int) -> CampaignPickupLocation:
    location = (
        db.query(CampaignPickupLocation)
        .filter(CampaignPickupLocation.id == location_id, CampaignPickupLocation.campaign_id == campaign_id)
        .first()
    )
    if not location:
        raise HTTPException(status_code=404, detail="Pickup location not found")
    return location


@router.post("/{campaign_id}/pickup-locations")
def add_pickup_location(
    campaign_id: int, payload: PickupLocationCreate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    campaign = _get_campaign(db, campaign_id)
    location = _kit_run(lambda: ks.create_location(db, campaign, payload.model_dump()))
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_PICKUP_LOCATION_ADDED", target_type="CAMPAIGN", target_id=str(campaign.id), details=f"Pickup location added: {location.name}")
    return _location_dict(location)


@router.put("/{campaign_id}/pickup-locations/{location_id}")
def update_pickup_location(
    campaign_id: int, location_id: int, payload: PickupLocationUpdate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)
):
    location = _get_location(db, campaign_id, location_id)
    location = _kit_run(lambda: ks.update_location(db, location, payload.model_dump(exclude_unset=True)))
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_PICKUP_LOCATION_UPDATED", target_type="CAMPAIGN", target_id=str(campaign_id),
                     details=f"Pickup location updated: {location.name}{'' if location.is_active else ' (inactive)'}")
    return _location_dict(location)


@router.delete("/{campaign_id}/pickup-locations/{location_id}")
def delete_pickup_location(campaign_id: int, location_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    location = _get_location(db, campaign_id, location_id)
    name = location.name
    try:
        ks.delete_location(db, location)
    except ks.KitError as e:
        raise HTTPException(status_code=409, detail=str(e))
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_PICKUP_LOCATION_DELETED", target_type="CAMPAIGN", target_id=str(campaign_id), details=f"Pickup location deleted: {name}")
    return {"success": True}


@router.patch("/{campaign_id}/brand-kit/riders/{kit_id}")
def update_rider_kit(
    campaign_id: int,
    kit_id: int,
    payload: RiderKitUpdate,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    kit = db.query(RiderBrandKit).filter(RiderBrandKit.id == kit_id, RiderBrandKit.campaign_id == campaign_id).first()
    if not kit:
        raise HTTPException(status_code=404, detail="Rider kit not found")
    before = (kit.status, kit.pickup_location_id)
    kit = _kit_run(
        lambda: ks.update_rider_kit(
            db, kit, admin.id, payload.status, payload.tshirt_size, payload.pickup_date, payload.pickup_location_id, payload.clear_pickup_date
        )
    )
    rider = kit.rider
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_RIDER_KIT_UPDATED", target_type="CAMPAIGN", target_id=str(campaign_id),
                     details=f"{rider.full_name} kit: {KitStatus.LABELS.get(kit.status, kit.status)}, size {kit.tshirt_size or '-'}")
    if rider.user_id and (kit.status, kit.pickup_location_id) != before:
        where = f" at {kit.pickup_location.name}" if kit.pickup_location else ""
        messages = {
            KitStatus.READY_FOR_PICKUP: f"Your campaign {ks.kit_name(kit.campaign, True)} is ready for pickup{where}.",
            KitStatus.COLLECTED: f"Your campaign {ks.kit_name(kit.campaign, True)} has been marked as collected.",
        }
        message = messages.get(kit.status) if kit.status != before[0] else f"Your {ks.kit_name(kit.campaign, True)} pickup location changed to {kit.pickup_location.name}."
        if message:
            svc.send_notification(db=db, user_id=rider.user_id, title="Brand kit update", message=message, category="CAMPAIGN", reference_id=str(campaign_id))
    return _rider_kit_dict(kit)


@router.post("/{campaign_id}/brand-kit/riders/{kit_id}/return")
def mark_kit_returned(campaign_id: int, kit_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    """Admin verified the T-shirt came back. Credits the return incentive once (never twice)."""
    kit = db.query(RiderBrandKit).filter(RiderBrandKit.id == kit_id, RiderBrandKit.campaign_id == campaign_id).first()
    if not kit:
        raise HTTPException(status_code=404, detail="Rider kit not found")
    payment = _kit_run(lambda: ks.mark_returned(db, kit, admin.id))
    rider, campaign = kit.rider, kit.campaign
    credit = f"; ₹{payment.amount:,.0f} return incentive credited (payment #{payment.id})" if payment else ""
    log_admin_action(db=db, admin_user=admin, action="CAMPAIGN_TSHIRT_RETURNED", target_type="CAMPAIGN", target_id=str(campaign_id),
                     details=f"{rider.full_name} ({rider.rider_id}) returned the {campaign.name} {ks.kit_name(campaign, True)}{credit}")
    if rider.user_id:
        svc.send_notification(
            db=db, user_id=rider.user_id, category="PAYMENT" if payment else "CAMPAIGN", reference_id=str(campaign_id),
            title=f"{ks.kit_name(campaign)} returned" + (" 🎉" if payment else ""),
            message=(f"₹{payment.amount:,.0f} {ks.kit_name(campaign, True)} return incentive credited to your wallet." if payment
                     else f"Your {campaign.name} {ks.kit_name(campaign, True)} has been marked as returned. Thank you!"),
        )
    return _rider_kit_dict(kit)


@router.post("/{campaign_id}/riders/{assignment_id}/excuse")
def excuse_rider_day(
    campaign_id: int,
    assignment_id: int,
    payload: ExcuseRequest,
    db: Session = Depends(get_db),
    admin: User = Depends(get_current_admin),
):
    assignment = _get_assignment(db, campaign_id, assignment_id)
    _run(lambda: svc.excuse_day(db, assignment, payload.day, payload.reason, admin, paid=payload.paid))
    return rider_activity(campaign_id, assignment_id, db, admin)


@router.get("/{campaign_id}/activity-log")
def activity_log(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    campaign = _get_campaign(db, campaign_id)
    closed_at = campaign.completed_at or campaign.cancelled_at
    logs = db.query(ActivityChangeLog).filter(ActivityChangeLog.campaign_id == campaign.id).order_by(ActivityChangeLog.changed_at.desc()).limit(300).all()
    return [
        {"id": l.id, "rider": _rider_brief(l.rider), "date": l.activity_date.isoformat(), "old_status": l.old_status,
         "new_status": l.new_status, "old_earned": l.old_earned, "new_earned": l.new_earned, "reason": l.reason,
         "changed_by": l.changed_by.email if l.changed_by else "System", "changed_at": l.changed_at,
         "after_closure": bool(closed_at and l.changed_at > closed_at)}
        for l in logs
    ]


@router.get("/{campaign_id}/snapshot")
def fulfillment_snapshot(campaign_id: int, db: Session = Depends(get_db), admin: User = Depends(get_current_admin)):
    snapshot = db.query(CampaignFulfillmentSnapshot).filter(CampaignFulfillmentSnapshot.campaign_id == campaign_id).first()
    if not snapshot:
        raise HTTPException(status_code=404, detail="No closing summary yet. It is created when the campaign is completed or cancelled.")
    return {"created_at": snapshot.created_at, **json.loads(snapshot.data)}
