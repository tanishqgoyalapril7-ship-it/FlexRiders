from fastapi import APIRouter
from app.api.v1.endpoints import (
    auth,
    riders,
    admin_riders,
    brands,
    payments,
    notifications,
    audit_logs,
    reports,
    campaigns,
    admin_system,
    internal,
    account_deletion,
    support,
    enquiries,
    website_chat,
    admin_push,
    password,
    consent,
    customer,
    geo,
    rider_documents,
    offers,
    studio,
    sales,
    cities,
)

api_router = APIRouter()

api_router.include_router(customer.router, prefix="/customer", tags=["Customer App"])
api_router.include_router(offers.public_router, prefix="/public/offers", tags=["Redeem Offer (guest)"])
api_router.include_router(offers.admin_router, prefix="/admin/offers", tags=["Redeem Offer (admin)"])
api_router.include_router(offers.brand_router, prefix="/customer/vouchers", tags=["Redeem Offer (brand)"])
api_router.include_router(studio.router, prefix="/admin/studio", tags=["3D Brand Studio (admin)"])

api_router.include_router(auth.router, prefix="/auth", tags=["Authentication"])
api_router.include_router(riders.router, prefix="/riders", tags=["Rider App"])
api_router.include_router(geo.rider_router, prefix="/riders", tags=["Rider working areas & location"])
api_router.include_router(geo.router, prefix="/geo", tags=["Area search"])
api_router.include_router(rider_documents.rider_router, prefix="/riders", tags=["Rider documents"])
api_router.include_router(rider_documents.admin_router, prefix="/admin/riders", tags=["Admin rider documents"])
api_router.include_router(admin_riders.router, prefix="/admin/riders", tags=["Admin Rider Management"])
api_router.include_router(brands.router, prefix="/brands", tags=["Brand Management & Assignment"])
api_router.include_router(payments.router, prefix="/payments", tags=["Payment Management"])
api_router.include_router(notifications.router, prefix="/notifications", tags=["Notifications"])
api_router.include_router(audit_logs.router, prefix="/audit-logs", tags=["Audit Trail"])
api_router.include_router(reports.router, prefix="/reports", tags=["Analytics & Reports"])
api_router.include_router(campaigns.router, prefix="/campaigns", tags=["Campaign Management"])
api_router.include_router(campaigns.rider_router, prefix="/riders/me/campaigns", tags=["Rider Campaigns"])
api_router.include_router(campaigns.public_router, prefix="/public/campaigns", tags=["Public Campaign Page"])
api_router.include_router(admin_system.users_router, prefix="/admin/users", tags=["Admin Accounts"])
api_router.include_router(admin_system.system_router, prefix="/admin/system", tags=["System"])
api_router.include_router(internal.router, prefix="/internal", tags=["Scheduled jobs"])
api_router.include_router(account_deletion.public_router, prefix="/public", tags=["Account Deletion (public)"])
api_router.include_router(account_deletion.admin_router, prefix="/admin/deletion-requests", tags=["Account Deletion (admin)"])
api_router.include_router(support.rider_router, prefix="/riders/me/support", tags=["Rider Support Chat"])
api_router.include_router(support.admin_router, prefix="/admin/support", tags=["Admin Support Inbox"])
api_router.include_router(support.brand_router, prefix="/customer/support", tags=["Brand Support Chat"])
api_router.include_router(enquiries.public_router, prefix="/public", tags=["Website enquiries (public submit)"])
api_router.include_router(enquiries.admin_router, prefix="/admin/enquiries", tags=["Website enquiries (admin)"])
api_router.include_router(website_chat.public_router, prefix="/public", tags=["Website chat (public)"])
api_router.include_router(website_chat.admin_router, prefix="/admin/enquiries", tags=["Website chat (admin)"])
api_router.include_router(admin_push.router, prefix="/admin/push", tags=["Admin alerts"])
api_router.include_router(password.router, prefix="/auth", tags=["Password recovery & email verification"])
api_router.include_router(consent.router, prefix="/auth", tags=["Terms & Privacy acceptance"])
api_router.include_router(cities.admin_router, prefix="/admin/cities", tags=["Cities (admin)"])
api_router.include_router(sales.admin_router, prefix="/admin/sales", tags=["AI sales command centre (admin)"])
api_router.include_router(sales.agent_router, prefix="/internal/sales", tags=["AI sales scheduled jobs"])
