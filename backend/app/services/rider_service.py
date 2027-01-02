from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.models.all_models import (
    User,
    Rider,
    RiderDocument,
    RiderStatus,
)
from app.schemas.all_schemas import RiderRegistrationRequest
from app.core.config import settings
from app.core.security import get_password_hash, UserRole
from app.services.notification_service import send_notification
from datetime import datetime
from typing import Optional

# Private folder for driver selfies. Never served through the public /uploads route.
SELFIE_FOLDER = "selfies"


# Any fixed number: the key of the database lock that hands out rider IDs one at a time.
RIDER_ID_LOCK = 734001


def generate_next_rider_id(db: Session) -> str:
    """Generate sequential Rider ID like SR-000001, SR-000145.

    On PostgreSQL this first takes a lock held until the caller's transaction ends, so two riders signing up at the
    same moment can't both read the same last ID (the second used to fail on the unique rider_id)."""
    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": RIDER_ID_LOCK})
    last_rider = db.query(Rider).order_by(Rider.id.desc()).first()
    if not last_rider:
        return "SR-000001"
    
    # Try parsing number from last rider_id e.g. "SR-000145" -> 145
    try:
        current_num = int(last_rider.rider_id.replace("SR-", ""))
        next_num = current_num + 1
    except ValueError:
        next_num = last_rider.id + 1
        
    return f"SR-{next_num:06d}"


def store_selfie(db: Session, rider: Rider, selfie: str) -> None:
    """Stores the required driver selfie privately (Supabase Storage in production) and links it to the
    (flushed, not yet committed) rider. On any failure the whole creation is rolled back."""
    from app.schemas.all_schemas import decode_selfie
    from app.services import storage_service

    try:
        content, extension, content_type = decode_selfie(selfie)
        rider.profile_photo = storage_service.save(content, extension, SELFIE_FOLDER, content_type)
    except ValueError as e:
        db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
    except storage_service.StorageError:
        db.rollback()
        raise HTTPException(status_code=503, detail="The selfie couldn't be saved just now, so the account wasn't created. Please try again.")


def selfie_response(rider: Rider):
    """The rider's registration selfie as an image response: private, never cached. Served only to admins
    and to the rider themself (their profile picture in the app)."""
    from fastapi.responses import Response

    from app.services import storage_service

    if not rider.profile_photo:
        raise HTTPException(status_code=404, detail="This rider has no selfie.")
    try:
        content = storage_service.read(rider.profile_photo)
    except storage_service.StorageError:
        raise HTTPException(status_code=503, detail="The selfie couldn't be loaded just now. Please try again.")
    if content is None:
        raise HTTPException(status_code=404, detail="The selfie file is missing.")
    kind = "image/png" if content.startswith(b"\x89PNG") else "image/webp" if content[8:12] == b"WEBP" else "image/jpeg"
    return Response(content=content, media_type=kind, headers={"Cache-Control": "private, no-store"})


def commit_with_selfie(db: Session, rider: Rider) -> None:
    """Commits a new rider; if that fails, removes the already-stored selfie so nothing is left unlinked."""
    from app.services import storage_service

    try:
        db.commit()
    except Exception:
        db.rollback()
        storage_service.delete(rider.profile_photo)
        raise


def register_new_rider(db: Session, reg: RiderRegistrationRequest) -> Rider:
    """Registers a new rider in PENDING status and sends admin notification"""
    # 1. Checks. Every check runs before anything is created, so a refused registration leaves nothing behind.
    from app.services import referral_service  # Local import avoids a circular import

    if not reg.accept_terms:
        raise HTTPException(status_code=422, detail="Please accept the FlexRiders Terms & Conditions and Privacy Policy to register.")
    try:
        referrer = referral_service.find_referrer(db, reg.referral_code)
    except referral_service.ReferralError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if reg.vehicle_number and db.query(Rider.id).filter(Rider.vehicle_number == reg.vehicle_number).first():
        raise HTTPException(status_code=400, detail=f"Vehicle {reg.vehicle_number} is already registered to another rider.")

    # Email: unique; required and verified by code only when EMAIL_REQUIRED_AT_SIGNUP is on (and email works).
    from app.services import email_service as mail

    if reg.email and db.query(User.id).filter(User.email == reg.email).first():
        raise HTTPException(status_code=400, detail="This email is already used by another account.")
    email_verified = False
    if mail.delivery_available() and settings.EMAIL_REQUIRED_AT_SIGNUP:
        if not reg.email:
            raise HTTPException(status_code=422, detail="Enter your email address. It's used to reset your password if you forget it.")
        if db.query(User.id).filter(User.phone == reg.mobile_number).first():
            raise HTTPException(status_code=400, detail="This mobile number is already registered. Please log in instead.")
        try:
            mail.consume(db, mail.VERIFY, reg.email, reg.email_code or "")
        except mail.CodeError:
            raise HTTPException(status_code=400, detail="The email code is incorrect or has expired. Request a new code.")
        email_verified = True

    # Riders sign up with just a mobile number and password: no SMS code at sign-up. Codes are only used to
    # log in with the mobile number or to reset a forgotten password (they go to that number, so only its owner
    # can use them). An older app that still sends a sign-up code proof must send a valid one.
    from app.services import sms_service as sms

    if reg.phone_proof and not sms.check_proof(sms.ten_digits(reg.mobile_number), reg.phone_proof):
        raise HTTPException(status_code=400, detail="Verify your mobile number with the SMS code first.")

    # Registration only ever creates a NEW account. A number that already has one (a rider, or an admin)
    # must log in with its password: registration never returns, reuses or attaches to an existing account.
    if db.query(User.id).filter(User.phone == reg.mobile_number).first():
        raise HTTPException(status_code=400, detail="This mobile number is already registered. Please log in instead.")
    user = User(
        phone=reg.mobile_number,
        email=reg.email,
        hashed_password=get_password_hash(reg.password),
        role=UserRole.RIDER,
        is_active=True,
        email_verified_at=datetime.utcnow() if email_verified else None,
    )
    db.add(user)
    db.flush()
    from app.services import consent_service

    consent_service.record(db, user, consent_service.REGISTRATION)

    # 2. Generate unique Rider ID
    sr_id = generate_next_rider_id(db)

    # 3. Create Rider profile
    rider = Rider(
        user_id=user.id,
        rider_id=sr_id,
        full_name=reg.full_name,
        mobile_number=reg.mobile_number,
        email=reg.email,
        dob=reg.dob,
        gender=reg.gender or None,
        current_company=reg.current_company or "Independent",
        current_role=reg.current_role or "Rider",
        experience_years=reg.experience_years or 0,
        experience_months=reg.experience_months or 0,
        vehicle_type=reg.vehicle_type or "Bike",
        vehicle_number=reg.vehicle_number,
        vehicle_category=reg.vehicle_category,
        primary_city=(reg.primary_city or "").strip(),
        primary_area=reg.primary_area,
        additional_locations=reg.additional_locations,
        preferred_radius=reg.preferred_radius or "10 km",
        upi_id=reg.upi_id,
        gpay_number=reg.gpay_number or reg.mobile_number,
        bank_account_number=reg.bank_account_number,
        ifsc_code=reg.ifsc_code,
        status=RiderStatus.PENDING,
    )
    db.add(rider)
    db.flush()

    if reg.working_areas:
        from app.models.all_models import RiderWorkingArea
        from app.services.geo_service import MAX_WORKING_AREAS, valid_coords

        for i, area in enumerate(reg.working_areas[:MAX_WORKING_AREAS]):
            if valid_coords(area.lat, area.lng):
                db.add(RiderWorkingArea(rider_id=rider.id, label=area.label.strip(), latitude=area.lat, longitude=area.lng, position=i))
        if not rider.primary_area:
            rider.primary_area = reg.working_areas[0].label.strip()[:120]

    if reg.selfie:  # Required unless settings.REQUIRE_DRIVER_SELFIE is off (testing)
        store_selfie(db, rider, reg.selfie)

    if referrer:
        referral_service.link_referral(db, referrer, rider)

    # 4. Attach documents if provided
    if reg.documents:
        for doc in reg.documents:
            rider_doc = RiderDocument(
                rider_id=rider.id,
                doc_type=doc.doc_type,
                file_name=doc.file_name,
                file_url=doc.file_url,
                status="PENDING",
            )
            db.add(rider_doc)

    commit_with_selfie(db, rider)
    db.refresh(rider)

    # 5. Send Admin notification
    reg_date_str = datetime.utcnow().strftime("%d %b %Y, %I:%M %p")
    admin_msg = (
        f"New Rider Registration\n\n"
        f"Rider: {rider.full_name} ({rider.rider_id})\n"
        f"Company: {rider.current_company}\n"
        f"Location: {rider.primary_city}\n"
        f"Registered: {reg_date_str}\n"
        f"Status: Pending Approval"
    )
    send_notification(
        db=db,
        title=f"New Rider: {rider.full_name}",
        message=admin_msg,
        is_admin=True,
        category="REGISTRATION",
        reference_id=rider.rider_id,
    )

    # 6. Send Rider welcome notification
    send_notification(
        db=db,
        user_id=user.id,
        title="Welcome to FlexRiders",
        message="Your registration has been submitted successfully. Our team will review your application.",
        category="REGISTRATION",
        reference_id=rider.rider_id,
    )

    return rider


def get_rider_current_brand(rider: Rider) -> Optional[dict]:
    """Helper to get current active brand assignment for a rider"""
    for assignment in rider.brand_assignments:
        if assignment.is_current and assignment.brand:
            return {
                "id": assignment.brand.id,
                "name": assignment.brand.name,
                "logo": assignment.brand.logo,
            }
    return None
