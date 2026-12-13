"""AI sales command centre: brand leads, conversations with brands, internal campaign briefs,
the knowledge base the Brand Support Agent may quote, and daily founder reports.

Admins only. Separate from the operational product (riders, campaigns, payouts): nothing here
reads or writes those tables. Pricing is never stored where the AI agent can read it."""
from datetime import datetime

from sqlalchemy import JSON, Boolean, Column, DateTime, Integer, String, Text

from app.core.database import Base


class SalesStage:
    ALL = [
        "New Lead", "Research Completed", "Qualified", "Ready for Outreach", "Awaiting Approval",
        "Contacted", "Email Delivered", "WhatsApp Sent", "Replied", "Interested", "Meeting Scheduled",
        "Proposal Sent", "Negotiation", "Won", "Lost", "Do Not Contact",
    ]
    PRE = ALL[:5]
    OUT = ["Contacted", "Email Delivered", "WhatsApp Sent"]
    DEAL = ["Replied", "Interested", "Meeting Scheduled", "Proposal Sent", "Negotiation"]


class SalesLead(Base):
    """A business we might sell a campaign to. Ids like BL-001 come from the Scout job."""

    __tablename__ = "sales_leads"

    id = Column(String(40), primary_key=True)
    name = Column(String(200), nullable=False)
    category = Column(String(40), nullable=True)
    area = Column(String(160), nullable=True)
    zone = Column(String(120), nullable=True)
    phone = Column(String(24), nullable=True, index=True)
    email = Column(String(160), nullable=True)
    address = Column(String(400), nullable=True)
    website = Column(String(300), nullable=True)
    contact_role = Column(String(200), nullable=True)
    source = Column(String(600), nullable=True)
    verify = Column(String(400), nullable=True)
    reach = Column(String(300), nullable=True)
    is_new = Column(Boolean, default=False, nullable=False)
    opened_on = Column(String(40), nullable=True)
    new_what = Column(String(200), nullable=True)
    new_what_en = Column(String(200), nullable=True)
    score = Column(Integer, nullable=True)
    tier = Column(String(20), nullable=True)
    score_why = Column(String(300), nullable=True)
    channel = Column(String(20), nullable=True)
    stage = Column(String(40), default="Ready for Outreach", nullable=False, index=True)
    added_on = Column(String(10), nullable=True)   # YYYY-MM-DD, India time
    sent_on = Column(String(10), nullable=True)    # first contact
    last_contact = Column(String(10), nullable=True)
    next_follow_up = Column(String(10), nullable=True, index=True)
    follow_ups = Column(Integer, default=0, nullable=False)
    note = Column(Text, nullable=True)
    deal_value = Column(Integer, nullable=True)    # Typed by a founder when Won; never set by AI
    added_by = Column(String(40), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class SalesConversation(Base):
    """A thread with one business. Messages are pasted in by admins (from WhatsApp, email, Instagram, calls)."""

    __tablename__ = "sales_conversations"

    id = Column(String(40), primary_key=True)
    lead_id = Column(String(40), nullable=True, index=True)
    name = Column(String(200), nullable=False)
    phone = Column(String(24), nullable=True)
    email = Column(String(160), nullable=True)
    channel = Column(String(40), nullable=True)
    status = Column(String(20), default="Open", nullable=False, index=True)  # Open, Needs human, Resolved
    intent = Column(String(60), nullable=True)
    ai_paused = Column(Boolean, default=False, nullable=False)
    messages = Column(JSON, default=list, nullable=False)       # [{from: brand|us|note, text, at}]
    requirements = Column(JSON, default=dict, nullable=False)
    escalation = Column(JSON, nullable=True)                    # {reason, summary, at}
    draft = Column(JSON, nullable=True)                         # {text, at, blocked, intent}
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False, index=True)


class SalesBrief(Base):
    """Internal, non-priced campaign brief for the founders. Never sent to a brand by the system."""

    __tablename__ = "sales_briefs"

    id = Column(String(40), primary_key=True)
    convo_id = Column(String(40), nullable=True)
    lead_id = Column(String(40), nullable=True)
    name = Column(String(200), nullable=False)
    status = Column(String(40), default="Awaiting founder review", nullable=False)
    text = Column(Text, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class SalesKnowledge(Base):
    """Versioned knowledge base for the Brand Support Agent. The newest version is the live one.
    Saves containing prices are refused."""

    __tablename__ = "sales_knowledge"

    id = Column(Integer, primary_key=True, index=True)
    version = Column(Integer, nullable=False, index=True)
    intro = Column(Text, nullable=False)
    entries = Column(JSON, default=list, nullable=False)  # [{q, a}]
    saved_by = Column(String(160), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class SalesReport(Base):
    """Evening founder report written by the scheduled Founder Report job."""

    __tablename__ = "sales_reports"

    date = Column(String(10), primary_key=True)
    data = Column(JSON, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
