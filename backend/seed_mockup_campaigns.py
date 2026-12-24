"""Seed exact campaigns matching the area-based visibility design mockup.
"""
import os
import sys
import json
from datetime import datetime, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from app.core.database import SessionLocal
from app.models.all_models import Brand, Rider, User
from app.models.campaign_models import (
    Campaign,
    CampaignAssignment,
    CampaignStatus,
    CampaignVisibility,
    AssignmentStatus,
)

def run_seed():
    db = SessionLocal()
    try:
        # 1. Brands: Coca-Cola, Zomato, Amazon
        brands = {}
        for name, code in [("Coca-Cola", "coca_cola"), ("Zomato", "zomato"), ("Amazon", "amazon")]:
            b = db.query(Brand).filter(Brand.name == name).first()
            if not b:
                b = Brand(
                    name=name,
                    code=code,
                    description=f"{name} official promotions partner",
                    contact_person="Campaign Manager",
                    contact_number="+919876543210",
                    is_active=True,
                )
                db.add(b)
                db.flush()
            brands[name] = b

        today = datetime.utcnow().date()
        tomorrow = today + timedelta(days=1)
        next_month = today + timedelta(days=30)

        # 2. Find or create dummy riders for filled slot count
        dummy_riders = db.query(Rider).all()

        # Campaign 1: Coca-Cola Summer Promo (Sector 54, Within Area)
        c1 = db.query(Campaign).filter(Campaign.name == "Coca-Cola Summer Promo").first()
        if not c1:
            c1 = Campaign(
                name="Coca-Cola Summer Promo",
                brand_id=brands["Coca-Cola"].id,
                description="Promote Coca-Cola new range in the area by visiting outlets and sharing photos.",
                rules="18 - 40 Yrs\nDL Required\nValid Helmet\nSmart Phone with Camera",
                start_date=today,
                end_date=next_month,
                total_slots=15,
                daily_rate=650.0,
                status=CampaignStatus.OPEN,
                visibility=CampaignVisibility.PUBLIC,
                location_area="Sector 54, Gurgaon",
                eligible_vehicle_categories="TWO_WHEELER",
                campaign_type="Brand Promotion",
                daily_start_time="10:00 AM",
                daily_end_time="06:00 PM",
                rider_requirements=json.dumps({
                    "min_age": 18,
                    "max_age": 40,
                    "driving_license": True,
                    "experience": "DL Required",
                }),
                campaign_objective="Promote Coca-Cola new range in the area by visiting outlets and sharing photos.",
            )
            db.add(c1)
            db.flush()
        else:
            c1.location_area = "Sector 54, Gurgaon"
            c1.daily_rate = 650.0
            c1.total_slots = 15
            c1.start_date = today
            c1.daily_start_time = "10:00 AM"
            c1.daily_end_time = "06:00 PM"
            c1.status = CampaignStatus.OPEN
            c1.visibility = CampaignVisibility.PUBLIC

        # Campaign 2: Zomato Lunch Rush (Sector 55, Opening in ~5h 45m / Expanded Area)
        c2 = db.query(Campaign).filter(Campaign.name == "Zomato Lunch Rush").first()
        if not c2:
            c2 = Campaign(
                name="Zomato Lunch Rush",
                brand_id=brands["Zomato"].id,
                description="Help promote Zomato lunch offers near corporate offices and societies.",
                rules="18 - 40 Yrs\nDL Required\nTwo Wheeler Required\nActive Daily Shifts",
                start_date=today,
                end_date=next_month,
                total_slots=12,
                daily_rate=600.0,
                status=CampaignStatus.OPEN,
                visibility=CampaignVisibility.PUBLIC,
                location_area="Sector 55, Gurgaon",
                eligible_vehicle_categories="TWO_WHEELER",
                campaign_type="Food Delivery Promotion",
                daily_start_time="04:00 PM",
                daily_end_time="09:00 PM",
                rider_requirements=json.dumps({
                    "min_age": 18,
                    "max_age": 40,
                    "driving_license": True,
                    "experience": "DL Required",
                }),
                campaign_objective="Help promote Zomato lunch offers near corporate offices and societies.",
            )
            db.add(c2)
            db.flush()
        else:
            c2.location_area = "Sector 55, Gurgaon"
            c2.daily_rate = 600.0
            c2.total_slots = 12
            c2.start_date = today
            c2.daily_start_time = "04:00 PM"
            c2.daily_end_time = "09:00 PM"
            c2.status = CampaignStatus.OPEN
            c2.visibility = CampaignVisibility.PUBLIC

        # Also add Zomato Weekend Offer if desired
        c2_alt = db.query(Campaign).filter(Campaign.name == "Zomato Weekend Offer").first()
        if not c2_alt:
            c2_alt = Campaign(
                name="Zomato Weekend Offer",
                brand_id=brands["Zomato"].id,
                description="Promote Zomato weekend discounts in residential and commercial areas.",
                rules="18 - 40 Yrs\nDL Required\nTwo Wheeler",
                start_date=today,
                end_date=next_month,
                total_slots=10,
                daily_rate=600.0,
                status=CampaignStatus.OPEN,
                visibility=CampaignVisibility.PUBLIC,
                location_area="Sector 55, Gurgaon",
                eligible_vehicle_categories="TWO_WHEELER",
                campaign_type="Food Delivery Promotion",
                daily_start_time="11:00 AM",
                daily_end_time="08:00 PM",
                rider_requirements=json.dumps({
                    "min_age": 18,
                    "max_age": 40,
                    "driving_license": True,
                    "experience": "DL Required",
                }),
            )
            db.add(c2_alt)
            db.flush()

        # Campaign 3: Amazon Prime Activation (Sector 18, Beyond 3 km / Outside Range)
        c3 = db.query(Campaign).filter(Campaign.name == "Amazon Prime Activation").first()
        if not c3:
            c3 = Campaign(
                name="Amazon Prime Activation",
                brand_id=brands["Amazon"].id,
                description="Promote Amazon Prime membership benefits in residential societies.",
                rules="18 - 40 Yrs\nDL Required\nTwo Wheeler",
                start_date=tomorrow,
                end_date=next_month,
                total_slots=20,
                daily_rate=700.0,
                status=CampaignStatus.OPEN,
                visibility=CampaignVisibility.PUBLIC,
                location_area="Sector 18, Gurgaon",
                eligible_vehicle_categories="TWO_WHEELER",
                campaign_type="Brand Promotion",
                daily_start_time="10:00 AM",
                daily_end_time="06:00 PM",
                rider_requirements=json.dumps({
                    "min_age": 18,
                    "max_age": 40,
                    "driving_license": True,
                    "experience": "DL Required",
                }),
                campaign_objective="Promote Amazon Prime membership benefits in residential societies.",
            )
            db.add(c3)
            db.flush()
        else:
            c3.location_area = "Sector 18, Gurgaon"
            c3.daily_rate = 700.0
            c3.total_slots = 20
            c3.start_date = tomorrow
            c3.daily_start_time = "10:00 AM"
            c3.daily_end_time = "06:00 PM"
            c3.status = CampaignStatus.OPEN
            c3.visibility = CampaignVisibility.PUBLIC

        # Ensure Primary Riders have registered home sector in Sector 54
        for r in dummy_riders:
            if not r.primary_area or r.primary_area in ("Sector 56", "Sector 57", "Sector"):
                r.primary_city = "Gurgaon"
                r.primary_area = "Sector 54, Gurgaon"

        db.commit()
        print("Mockup campaigns seeded successfully!")
        print(f"Coca-Cola: id={c1.id}, area={c1.location_area}")
        print(f"Zomato Lunch Rush: id={c2.id}, area={c2.location_area}")
        print(f"Amazon Prime: id={c3.id}, area={c3.location_area}")
    except Exception as e:
        db.rollback()
        print("Error seeding campaigns:", e)
        raise e
    finally:
        db.close()

if __name__ == "__main__":
    run_seed()
