"""Rider bonuses: an admin adds an amount for a rider on a campaign, with a reason.

A bonus is a real entry in the payments ledger (category BONUS, the campaign's id), so it shows at once in
the rider's wallet (earnings, payment history) and in the admin's Payments, with no extra table:
  - PENDING: owed to the rider; paid later like any other payment (Mark paid).
  - PAID: already paid outside the app (e.g. by UPI); recorded so there's a track of it.
A bonus is never edited or deleted. A pending one can be cancelled with a reason (kept, left out of totals).
Brands never see bonuses: they are FlexRiders' own cost.
"""
from datetime import datetime
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.all_models import Payment, PaymentCategory, PaymentStatus, User
from app.models.campaign_models import Campaign, CampaignAssignment

MAX_BONUS = 10000.0


class BonusError(ValueError):
    pass


def _clean(text: Optional[str]) -> str:
    return " ".join((text or "").split())


def bonus_dict(p: Payment) -> Dict:
    rider = p.rider
    return {
        "id": p.id,
        "rider": {"id": rider.id, "rider_id": rider.rider_id, "full_name": rider.full_name, "upi_id": rider.upi_id} if rider else None,
        "amount": p.amount,
        "reason": (p.notes or "").split("\n")[0].removeprefix("Bonus: "),
        "status": p.status,
        "reference": p.transaction_id or p.payment_reference,
        "date": p.payment_date.isoformat() + "Z" if p.payment_date else None,
        "added_by": p.created_by.email if p.created_by else None,
        "cancel_reason": p.failure_reason if p.status == PaymentStatus.CANCELLED else None,
    }


def campaign_bonuses(db: Session, campaign: Campaign) -> List[Payment]:
    return (
        db.query(Payment)
        .filter(Payment.campaign_id == campaign.id, Payment.category == PaymentCategory.BONUS)
        .order_by(Payment.id.desc())
        .all()
    )


def add_bonus(db: Session, campaign: Campaign, admin: User, assignment_id: int, amount: float, reason: str,
              already_paid: bool = False, reference: Optional[str] = None) -> Payment:
    from app.services.audit_service import log_admin_action
    from app.services.notification_service import send_notification
    from app.services.payment_service import generate_transaction_id

    assignment = db.query(CampaignAssignment).filter(CampaignAssignment.id == assignment_id,
                                                     CampaignAssignment.campaign_id == campaign.id).first()
    if not assignment or not assignment.rider:
        raise BonusError("Choose a rider who is on this campaign.")
    try:
        amount = round(float(amount), 2)
    except (TypeError, ValueError):
        raise BonusError("Enter the bonus amount.")
    if amount <= 0:
        raise BonusError("The bonus must be more than ₹0.")
    if amount > MAX_BONUS:
        raise BonusError(f"A single bonus can be at most ₹{MAX_BONUS:,.0f}.")
    reason = _clean(reason)
    if len(reason) < 3:
        raise BonusError("Write a short reason the rider will see, e.g. \"Best photos this week\".")
    reason = reason[:200]
    reference = _clean(reference)[:100] or None

    rider = assignment.rider
    count = db.query(Payment.id).filter(Payment.campaign_id == campaign.id, Payment.category == PaymentCategory.BONUS,
                                        Payment.rider_id == rider.id).count()
    payment = Payment(
        rider_id=rider.id,
        campaign_id=campaign.id,
        category=PaymentCategory.BONUS,
        amount=amount,
        payment_type="UPI",
        upi_id=rider.upi_id,
        payment_reference=f"BON-{campaign.id}-{rider.rider_id}-{count + 1}",
        status=PaymentStatus.PAID if already_paid else PaymentStatus.PENDING,
        transaction_id=(reference or generate_transaction_id()) if already_paid else None,
        notes=f"Bonus: {reason}",
        created_by_id=admin.id,
    )
    if already_paid and reference and db.query(Payment.id).filter(Payment.transaction_id == reference).first():
        raise BonusError("That payment reference is already recorded on another payment.")
    db.add(payment)
    db.commit()
    db.refresh(payment)

    paid_text = "paid" if already_paid else "added to your wallet"
    log_admin_action(
        db=db, admin_user=admin, action="RIDER_BONUS_ADDED", target_type="PAYMENT", target_id=str(payment.id),
        details=f"Bonus ₹{amount:,.0f} {'(already paid) ' if already_paid else ''}for {rider.full_name} ({rider.rider_id}) "
                f"on {campaign.name}: {reason}",
    )
    if rider.user_id:
        send_notification(
            db=db, user_id=rider.user_id, category="PAYMENT", reference_id=str(payment.id),
            title=f"Bonus ₹{amount:,.0f} {'paid' if already_paid else 'added'}",
            message=f"You got a bonus of ₹{amount:,.0f} for {campaign.name}: {reason}. "
                    + ("It's recorded in your payment history." if already_paid
                       else "It's in your earnings and will be paid with your next payout."),
        )
    return payment


def cancel_bonus(db: Session, campaign: Campaign, admin: User, payment_id: int, reason: str) -> Payment:
    from app.services.audit_service import log_admin_action
    from app.services.notification_service import send_notification

    payment = db.query(Payment).filter(Payment.id == payment_id, Payment.campaign_id == campaign.id,
                                       Payment.category == PaymentCategory.BONUS).first()
    if not payment:
        raise BonusError("Bonus not found.")
    if payment.status not in (PaymentStatus.PENDING, PaymentStatus.FAILED):
        raise BonusError(f"Only an unpaid bonus can be cancelled. This one is {payment.status.lower()}.")
    reason = _clean(reason)
    if len(reason) < 3:
        raise BonusError("Write why the bonus is cancelled.")
    payment.status = PaymentStatus.CANCELLED
    payment.failure_reason = reason[:255]
    payment.notes = f"{payment.notes or ''}\nCancelled: {reason[:200]}".strip()
    payment.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(payment)
    rider = payment.rider
    log_admin_action(db=db, admin_user=admin, action="RIDER_BONUS_CANCELLED", target_type="PAYMENT", target_id=str(payment.id),
                     details=f"Bonus ₹{payment.amount:,.0f} for {rider.full_name if rider else payment.rider_id} on {campaign.name} cancelled: {reason}")
    if rider and rider.user_id:
        send_notification(db=db, user_id=rider.user_id, category="PAYMENT", reference_id=str(payment.id),
                          title="Bonus cancelled",
                          message=f"The ₹{payment.amount:,.0f} bonus for {campaign.name} was cancelled: {reason}")
    return payment
