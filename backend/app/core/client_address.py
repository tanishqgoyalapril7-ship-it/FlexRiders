"""The caller's network address, for rate limits and abuse counters (one place for every endpoint).

Behind the Cloudflare Worker and Render's proxy, the original address is the first X-Forwarded-For entry;
without a proxy header it is the socket address. Callers hash it before storing it.
"""
from fastapi import Request


def client_address(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    return forwarded.split(",")[0].strip() or (request.client.host if request.client else "") or "unknown"
