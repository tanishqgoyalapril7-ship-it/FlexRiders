import re

from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator
from typing import Optional, List, Dict, Any
from datetime import date, datetime

from app.services.geo_service import MAX_WORKING_AREAS


# ==================== AUTH SCHEMAS ====================
class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    user_id: int
    rider_id: Optional[str] = None
    brand_id: Optional[int] = None
    brand_name: Optional[str] = None
    name: Optional[str] = None
    must_change_password: bool = False  # After an admin reset: the app asks for a new password first


class TokenPayload(BaseModel):
    sub: Optional[str] = None
    role: Optional[str] = None
    rider_id: Optional[str] = None
    exp: Optional[int] = None


class LoginRequest(BaseModel):
    phone: Optional[str] = None  # Mobile number, or an email address (older clients send it here)
    email: Optional[str] = None  # The brand app and brand website send email logins in this field
    password: Optional[str] = None
    role_requested: Optional[str] = None  # ADMIN, RIDER


class OTPRequest(BaseModel):
    phone: str
    channel: Optional[str] = None  # "call": the code is read out in a phone call (when available)


class OTPVerifyRequest(BaseModel):
    phone: str
    otp: str


# ==================== DOCUMENT SCHEMAS ====================
class DocumentBase(BaseModel):
    doc_type: str
    file_name: str
    file_url: str


class DocumentCreate(DocumentBase):
    pass


class DocumentResponse(DocumentBase):
    id: int
    status: str
    rejection_note: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== BRAND SCHEMAS ====================
class BrandBase(BaseModel):
    name: str
    code: Optional[str] = None
    logo: Optional[str] = None
    description: Optional[str] = None
    contact_person: Optional[str] = None
    contact_number: Optional[str] = None
    is_active: bool = True
    public_assets_approved: bool = False  # Logo may be shown on public pages (rights confirmed)
    contract_amount: Optional[float] = 0.0


class BrandCreate(BrandBase):
    pass


class BrandUpdate(BaseModel):
    name: Optional[str] = None
    code: Optional[str] = None
    logo: Optional[str] = None
    description: Optional[str] = None
    contact_person: Optional[str] = None
    contact_number: Optional[str] = None
    is_active: Optional[bool] = None
    public_assets_approved: Optional[bool] = None
    contract_amount: Optional[float] = None


class BrandResponse(BrandBase):
    id: int
    city_id: Optional[int] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
    active_riders_count: Optional[int] = 0
    total_contract_value: Optional[float] = 0.0
    total_paid: Optional[float] = 0.0
    remaining_amount: Optional[float] = 0.0
    payment_status: Optional[str] = "PENDING"
    # The brand's own sign-in (brand app), when it has one; brands can also exist only as admin records.
    has_account: bool = False
    account_email: Optional[str] = None
    account_phone: Optional[str] = None
    campaigns_count: int = 0
    live_campaigns_count: int = 0
    requested_campaigns_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class BrandAssignmentRequest(BaseModel):
    brand_id: int
    assignment_date: Optional[date] = None  # Defaults to today
    notes: Optional[str] = None


class BrandAssignmentResponse(BaseModel):
    id: int
    rider_id: int
    brand_id: int
    brand_name: str
    assignment_date: datetime
    removal_date: Optional[datetime] = None
    is_current: bool
    notes: Optional[str] = None
    assigned_by_name: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


# ==================== RIDER SCHEMAS ====================
# Indian registration numbers: state + RTO + optional series + 4 digits (HR26DK8337, DL3C1234,
# MH12AB1234), or Bharat series (22BH1234AA).
VEHICLE_NUMBER_PATTERNS = (
    re.compile(r"^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{4}$"),
    re.compile(r"^[0-9]{2}BH[0-9]{4}[A-Z]{1,2}$"),
)


def normalize_vehicle_number(value: Optional[str]) -> Optional[str]:
    """Uppercases and strips spaces/dashes; raises ValueError if it isn't a valid Indian number."""
    if value is None or not value.strip():
        return None
    cleaned = re.sub(r"[\s\-.]", "", value).upper()
    if not any(p.match(cleaned) for p in VEHICLE_NUMBER_PATTERNS):
        raise ValueError("Enter a valid vehicle number, e.g. HR26DK8337 or 22BH1234AA")
    return cleaned


VEHICLE_ALIASES = {
    "BIKE": "TWO_WHEELER", "BIKE_/_TWO_WHEELER": "TWO_WHEELER", "BICYCLE": "CYCLE", "PEDAL": "CYCLE",
    "AUTO_RICKSHAW": "AUTO", "AUTORICKSHAW": "AUTO",
    "EBIKE": "E_BIKE", "ELECTRIC_BIKE": "E_BIKE", "E_CYCLE": "E_BIKE", "YULU": "E_BIKE",
}


def normalize_vehicle_category(value: Optional[str]) -> Optional[str]:
    """CYCLE / E_BIKE / TWO_WHEELER / AUTO / THREE_WHEELER (the labels, e.g. "Bike / Two Wheeler", work too); "" means clear."""
    from app.models.campaign_models import VehicleCategory

    if value is None:
        return None
    cleaned = value.strip().upper().replace("-", "_").replace(" ", "_")
    if not cleaned:
        return ""
    cleaned = VEHICLE_ALIASES.get(cleaned, cleaned)
    if cleaned not in VehicleCategory.ALL:
        raise ValueError(f"Vehicle type must be one of: {', '.join(VehicleCategory.LABELS.values())}")
    return cleaned


def vehicle_number_problem(category: Optional[str], number: Optional[str]) -> Optional[str]:
    """Why this vehicle type / number combination isn't allowed, or None. Types in
    VehicleCategory.NUMBER_OPTIONAL may have no registration number. Used on every path that sets either field."""
    from app.models.campaign_models import VehicleCategory

    if category and category not in VehicleCategory.NUMBER_OPTIONAL and not number:
        return f"A vehicle registration number is required for {VehicleCategory.LABELS[category]}."
    return None


def _vehicle_number_rule(category: Optional[str], number: Optional[str]) -> None:
    problem = vehicle_number_problem(category, number)
    if problem:
        raise ValueError(problem)


SELFIE_MIN_BYTES = 1024          # Anything smaller isn't a real camera photo
SELFIE_MAX_BYTES = 3 * 1024 * 1024  # The app sends ~100-300 KB; this keeps requests well under hosting limits
SELFIE_MAX_BASE64 = SELFIE_MAX_BYTES * 4 // 3 + 64
SELFIE_TYPES = ((b"\xff\xd8\xff", ".jpg", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", ".png", "image/png"))


def decode_selfie(value: Optional[str]):
    """Base64 selfie -> (bytes, extension, content type). Raises ValueError with a message for the rider."""
    import base64
    import binascii

    text = (value or "").strip()
    if text.startswith("data:") and "," in text:
        text = text.split(",", 1)[1]
    if not text:
        raise ValueError("Take a driver selfie to complete your registration.")
    try:
        content = base64.b64decode(text, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("The selfie could not be read. Please take it again.")
    if len(content) < SELFIE_MIN_BYTES or len(content) > SELFIE_MAX_BYTES:
        raise ValueError("The selfie could not be read. Please take it again.")
    for magic, extension, content_type in SELFIE_TYPES:
        if content.startswith(magic):
            return content, extension, content_type
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return content, ".webp", "image/webp"
    raise ValueError("The selfie must be a photo (JPEG or PNG). Please take it again.")


class WorkingAreaInput(BaseModel):
    label: str = Field(..., min_length=2, max_length=200)
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)


class RiderRegistrationRequest(BaseModel):
    # Step 1: Personal
    full_name: str
    mobile_number: str
    email: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = Field(None, pattern="^(MALE|FEMALE|OTHER)?$")
    # Required, no default: a missing password must never become a known one.
    password: str = Field(..., min_length=6, max_length=128)
    # Driver selfie taken with the phone camera: base64 JPEG / PNG / WebP (a data: URL prefix is fine).
    # Required when settings.REQUIRE_DRIVER_SELFIE is on. The server stores it privately and links it to the new
    # rider; clients can't set a photo path themselves.
    selfie: Optional[str] = Field(None, max_length=SELFIE_MAX_BASE64)
    # The 6-digit code emailed by /auth/email/verification-code (required once email sending is set up).
    email_code: Optional[str] = Field(None, max_length=10)
    # Proof from /auth/phone/verify-code that the rider received the SMS code (required once SMS is set up).
    phone_proof: Optional[str] = Field(None, max_length=200)
    # "I agree to the FlexRiders Terms & Conditions and Privacy Policy." Must be true to register.
    accept_terms: bool = False

    # Step 2: Work
    current_company: Optional[str] = None
    current_role: Optional[str] = "Rider"
    experience_years: Optional[int] = 0
    experience_months: Optional[int] = 0
    vehicle_type: Optional[str] = "Bike"
    vehicle_number: Optional[str] = None
    vehicle_category: str  # Required: CYCLE / E_BIKE / TWO_WHEELER / AUTO / THREE_WHEELER (campaign eligibility)
    referral_code: Optional[str] = None  # A friend's Refer & Earn code

    # Step 3: Location
    primary_city: str = ""  # What the rider entered; never assumed
    primary_area: Optional[str] = None
    additional_locations: Optional[str] = None
    preferred_radius: Optional[str] = "10 km"  # Legacy; the app no longer asks for a travel radius
    # Areas the rider usually works in (up to geo_service.MAX_WORKING_AREAS), each picked from the area search ({label, lat, lng}).
    working_areas: Optional[List[WorkingAreaInput]] = Field(None, max_length=MAX_WORKING_AREAS)

    # Step 4: Payment
    upi_id: Optional[str] = None
    gpay_number: Optional[str] = None
    bank_account_number: Optional[str] = None
    ifsc_code: Optional[str] = None

    # Step 5: Documents (URLs or base64 keys)
    documents: Optional[List[DocumentCreate]] = []

    @field_validator("vehicle_number")
    @classmethod
    def _valid_vehicle_number(cls, value):
        return normalize_vehicle_number(value)

    @field_validator("vehicle_category")
    @classmethod
    def _valid_vehicle_category(cls, value):
        category = normalize_vehicle_category(value)
        if not category:
            raise ValueError("Select your vehicle type: Cycle, E-Bike, Bike / Two Wheeler, Auto or Three Wheeler.")
        return category

    @model_validator(mode="after")
    def _vehicle_number_needed(self):
        _vehicle_number_rule(self.vehicle_category, self.vehicle_number)
        return self

    @field_validator("email")
    @classmethod
    def _valid_reg_email(cls, value):
        return normalize_email(value)

    @field_validator("selfie")
    @classmethod
    def _valid_selfie(cls, value):
        from app.core.config import settings

        if not (value or "").strip():
            if settings.REQUIRE_DRIVER_SELFIE:
                raise ValueError("Take a driver selfie to complete your registration.")
            return None
        decode_selfie(value)  # Raises with a readable message; the bytes are decoded again when stored
        return value

    @model_validator(mode="after")
    def _selfie_needed(self):
        from app.core.config import settings

        if settings.REQUIRE_DRIVER_SELFIE and not self.selfie:
            raise ValueError("Take a driver selfie to complete your registration.")
        return self


class AdminRiderCreate(BaseModel):
    """Admin creates a rider directly (e.g. walk-in). The rider logs in with the mobile number and password."""
    full_name: str = Field(..., min_length=2, max_length=120)
    mobile_number: str = Field(..., min_length=10, max_length=20)
    password: str = Field(..., min_length=6, max_length=128)
    email: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = Field(None, pattern="^(MALE|FEMALE|OTHER)?$")
    current_company: Optional[str] = None
    current_role: Optional[str] = "Rider"
    vehicle_type: Optional[str] = None
    vehicle_number: Optional[str] = None
    vehicle_category: str  # Required; the vehicle number can be added later by an admin
    primary_city: str = Field(..., min_length=2, max_length=80)
    primary_area: Optional[str] = None
    upi_id: Optional[str] = None
    gpay_number: Optional[str] = None
    status: str = "PENDING"  # PENDING or APPROVED
    # Every new rider account needs a driver selfie, including riders an admin adds (camera capture).
    selfie: str = Field(..., max_length=SELFIE_MAX_BASE64)

    @field_validator("selfie")
    @classmethod
    def _valid_selfie(cls, value):
        decode_selfie(value)
        return value

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value):
        return normalize_email(value)

    @field_validator("vehicle_category")
    @classmethod
    def _valid_vehicle_category(cls, value):
        category = normalize_vehicle_category(value)
        if not category:
            raise ValueError("Select the rider's vehicle type.")
        return category

    @field_validator("vehicle_number")
    @classmethod
    def _valid_vehicle_number(cls, value):
        return normalize_vehicle_number(value)

    @model_validator(mode="after")
    def _vehicle_number_needed(self):
        _vehicle_number_rule(self.vehicle_category, self.vehicle_number)
        return self


class AdminRiderUpdate(BaseModel):
    """Only the fields sent are changed; an empty string clears an optional field."""
    full_name: Optional[str] = None
    mobile_number: Optional[str] = None
    email: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = Field(None, pattern="^(MALE|FEMALE|OTHER)?$")
    current_company: Optional[str] = None
    current_role: Optional[str] = None
    vehicle_type: Optional[str] = None
    vehicle_number: Optional[str] = None
    vehicle_category: Optional[str] = None
    primary_city: Optional[str] = None
    primary_area: Optional[str] = None
    upi_id: Optional[str] = None
    gpay_number: Optional[str] = None

    @field_validator("vehicle_number")
    @classmethod
    def _valid_vehicle_number(cls, value):
        if value is None:
            return None
        return normalize_vehicle_number(value) or ""  # "" means clear

    @field_validator("vehicle_category")
    @classmethod
    def _valid_vehicle_category(cls, value):
        return normalize_vehicle_category(value)


class ArchiveRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=255)


class AccountDeleteRequest(BaseModel):
    password: str
    reason: Optional[str] = None


class ResetRequest(BaseModel):
    scope: str
    confirmation: str


EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def normalize_email(value: Optional[str]) -> Optional[str]:
    if value is None or not value.strip():
        return None
    value = value.strip().lower()
    if not EMAIL_PATTERN.match(value):
        raise ValueError("Enter a valid email address")
    return value


class AdminUserCreate(BaseModel):
    email: str
    phone: str = Field(..., min_length=10, max_length=20)
    password: str = Field(..., min_length=8, max_length=128)
    role: str

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value):
        email = normalize_email(value)
        if not email:
            raise ValueError("Email is required")
        return email


class AdminUserUpdate(BaseModel):
    email: Optional[str] = None
    phone: Optional[str] = None
    role: Optional[str] = None
    is_active: Optional[bool] = None
    password: Optional[str] = Field(None, min_length=8, max_length=128)

    @field_validator("email")
    @classmethod
    def _valid_email(cls, value):
        return normalize_email(value)


class RiderStatusUpdate(BaseModel):
    status: str  # APPROVED, REJECTED, SUSPENDED, ACTIVE, INACTIVE
    reason: Optional[str] = None


class RiderResponse(BaseModel):
    id: int
    rider_id: str
    full_name: str
    mobile_number: str
    email: Optional[str] = None
    profile_photo: Optional[str] = None
    dob: Optional[str] = None
    gender: Optional[str] = None
    current_company: Optional[str] = None
    current_role: Optional[str] = None
    experience_years: Optional[int] = 0
    experience_months: Optional[int] = 0
    vehicle_type: Optional[str] = None
    vehicle_number: Optional[str] = None
    vehicle_category: Optional[str] = None
    primary_city: str
    city_id: Optional[int] = None
    primary_area: Optional[str] = None
    additional_locations: Optional[str] = None
    preferred_radius: Optional[str] = None
    upi_id: Optional[str] = None
    gpay_number: Optional[str] = None
    status: str
    current_brand: Optional[str] = None
    current_brand_id: Optional[int] = None
    created_at: datetime
    archived_at: Optional[datetime] = None
    archive_reason: Optional[str] = None
    whatsapp_invited_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class RiderDetailResponse(RiderResponse):
    documents: List[DocumentResponse] = []
    brand_history: List[BrandAssignmentResponse] = []
    total_earnings: float = 0.0
    paid_earnings: float = 0.0
    pending_earnings: float = 0.0
    rejection_reason: Optional[str] = None
    suspension_reason: Optional[str] = None


class RiderProfileUpdateRequest(BaseModel):
    # The driver selfie (profile_photo) is set only at registration; profile edits can't change or remove it.
    dob: Optional[str] = None
    gender: Optional[str] = Field(None, pattern="^(MALE|FEMALE|OTHER)?$")
    primary_area: Optional[str] = None
    additional_locations: Optional[str] = None
    preferred_radius: Optional[str] = None
    vehicle_type: Optional[str] = None
    # Riders can set this once (e.g. accounts created before it existed); after that only an admin changes it.
    vehicle_category: Optional[str] = None
    upi_id: Optional[str] = None
    gpay_number: Optional[str] = None

    @field_validator("vehicle_category")
    @classmethod
    def _valid_vehicle_category(cls, value):
        return normalize_vehicle_category(value)


class RiderVehicleChangeRequest(BaseModel):
    """A rider switching to a different vehicle (type, model and registration number together)."""
    vehicle_category: str
    vehicle_type: Optional[str] = Field(None, max_length=50)  # Model, e.g. "Honda Activa"
    vehicle_number: Optional[str] = None

    @field_validator("vehicle_category")
    @classmethod
    def _valid_vehicle_category(cls, value):
        category = normalize_vehicle_category(value)
        if not category:
            raise ValueError("Choose your vehicle type.")
        return category

    @field_validator("vehicle_number")
    @classmethod
    def _valid_vehicle_number(cls, value):
        return normalize_vehicle_number(value)


# ==================== PAYMENT SCHEMAS ====================
class PaymentCreate(BaseModel):
    rider_id: int
    brand_id: Optional[int] = None
    amount: float
    payment_period: Optional[str] = None  # Defaults to the current month
    payment_type: Optional[str] = "UPI"
    upi_id: Optional[str] = None
    notes: Optional[str] = None


class PaymentUpdate(BaseModel):
    status: Optional[str] = None
    transaction_id: Optional[str] = None
    notes: Optional[str] = None


class PaymentEdit(BaseModel):
    amount: Optional[float] = Field(None, gt=0)
    payment_period: Optional[str] = Field(None, max_length=50)
    payment_type: Optional[str] = Field(None, max_length=40)
    upi_id: Optional[str] = Field(None, max_length=100)
    notes: Optional[str] = None


class PaymentCancel(BaseModel):
    reason: str = Field(..., min_length=3, max_length=255)


class PaymentResponse(BaseModel):
    id: int
    rider_id: int
    rider_name: str
    rider_sr_id: str
    brand_id: Optional[int] = None
    brand_name: Optional[str] = None
    amount: float
    payment_date: datetime
    payment_period: str
    payment_type: str
    upi_id: Optional[str] = None
    payment_reference: Optional[str] = None
    transaction_id: Optional[str] = None
    status: str
    notes: Optional[str] = None
    category: Optional[str] = None  # REFERRAL_REWARD for referral rewards

    model_config = ConfigDict(from_attributes=True)


class PaymentMonthlySummary(BaseModel):
    month_name: str
    total_earnings: float
    paid_amount: float
    pending_amount: float
    today_earnings: float
    payments: List[PaymentResponse] = []


# ==================== NOTIFICATION SCHEMAS ====================
class NotificationResponse(BaseModel):
    id: int
    title: str
    message: str
    category: str
    is_read: bool
    reference_id: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== AUDIT LOG SCHEMAS ====================
class AuditLogResponse(BaseModel):
    id: int
    admin_email: str
    action: str
    target_type: str
    target_id: Optional[str] = None
    details: Optional[str] = None
    ip_address: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ==================== DASHBOARD & REPORT SCHEMAS ====================
class DashboardStats(BaseModel):
    total_riders: int
    pending_approvals: int
    approved_riders: int
    active_riders: int
    suspended_riders: int
    total_payments: float
    pending_payments: float
    today_payments: float
    growth_riders: float = 12.0
    growth_active: float = 6.0
    growth_payments: float = 15.0


class ChartPoint(BaseModel):
    date: str
    count: int = 0
    paid: float = 0.0
    pending: float = 0.0
    failed: float = 0.0


class BrandDistribution(BaseModel):
    brand_name: str
    rider_count: int
    percentage: float


class DashboardOverview(BaseModel):
    stats: DashboardStats
    registration_chart: List[ChartPoint]
    payments_chart: List[ChartPoint]
    brand_distribution: List[BrandDistribution]
    pending_riders: List[RiderResponse]
    recent_registrations: List[RiderResponse]
    recent_payments: List[PaymentResponse]
    monthly_report: Dict[str, Any]
