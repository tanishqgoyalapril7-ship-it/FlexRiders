"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { site } from "@/lib/site";
import { WhatsAppIcon } from "./WhatsAppIcon";
import s from "./ChatWidget.module.css";

/** Website chat: visitors write to the FlexRiders team here, the team answers from the admin dashboard
 * (Enquiries), and replies appear in this window (and by email when the visitor left one). The browser keeps
 * the chat's private token, so the conversation is still here on the next visit. ?chat=open opens it (the link
 * in reply emails). WhatsApp stays available as a small link. */

type Message = { id: number; from: "VISITOR" | "ADMIN"; name?: string; body: string; created_at: string };
type Kind = "business" | "rider" | "driver";

const TOKEN_KEY = "flexriders.chat";
const SEEN_KEY = "flexriders.chat.seen";
const API = "/api/v1/public/chat";
const KINDS: [Kind, string][] = [
  ["business", "Brand"],
  ["rider", "Rider"],
  ["driver", "Auto driver"],
];

const time = (value: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    day: "numeric",
    month: "short",
  });

async function call(path: string, token: string | null, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { "X-Chat-Token": token } : {}), ...(init?.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.detail || "Something went wrong. Please try again."), { status: res.status });
  return data;
}

const ChatIcon = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
  </svg>
);

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [form, setForm] = useState({ kind: "business" as Kind, name: "", phone: "", email: "", company_name: "", message: "", website: "" });
  const bottom = useRef<HTMLDivElement>(null);
  const lastId = messages.length ? messages[messages.length - 1].id : 0;

  // Restore a chat from an earlier visit; ?chat=open (link in reply emails) opens the window.
  useEffect(() => {
    setToken(window.localStorage.getItem(TOKEN_KEY));
    if (new URLSearchParams(window.location.search).get("chat") === "open") setOpen(true);
    // Other buttons on the site (e.g. "Chat with us" in the footer) open the chat with this event.
    const show = () => setOpen(true);
    window.addEventListener("flexriders:open-chat", show);
    return () => window.removeEventListener("flexriders:open-chat", show);
  }, []);

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const data = await call("", token);
      setMessages(data.messages);
      const seen = Number(window.localStorage.getItem(SEEN_KEY) || 0);
      setUnread(data.messages.filter((m: Message) => m.from === "ADMIN" && m.id > seen).length);
    } catch (e) {
      if ((e as { status?: number }).status === 404) {
        window.localStorage.removeItem(TOKEN_KEY); // The chat no longer exists: start fresh
        setToken(null);
        setMessages([]);
      }
    }
  }, [token]);

  // Poll for replies: often while the window is open, rarely in the background (for the badge).
  useEffect(() => {
    if (!token) return undefined;
    refresh();
    const id = setInterval(() => document.visibilityState === "visible" && refresh(), open ? 6000 : 60000);
    return () => clearInterval(id);
  }, [token, open, refresh]);

  useEffect(() => {
    if (!open) return;
    window.localStorage.setItem(SEEN_KEY, String(lastId));
    setUnread(0);
    bottom.current?.scrollIntoView({ block: "end" });
  }, [open, lastId]);

  const start = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await call("/start", null, { method: "POST", body: JSON.stringify({ ...form, phone: form.phone.replace(/\D/g, "") }) });
      window.localStorage.setItem(TOKEN_KEY, data.token);
      setToken(data.token);
      setMessages(data.messages);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const body = draft.trim();
    if (!body || busy || !token) return;
    setBusy(true);
    setError("");
    try {
      const m = await call("/messages", token, { method: "POST", body: JSON.stringify({ body }) });
      setMessages((list) => [...list, m]);
      setDraft("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const newChat = () => {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(SEEN_KEY);
    setToken(null);
    setMessages([]);
    setError("");
  };

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  return (
    <>
      {open ? (
        <section className={s.panel} role="dialog" aria-label="Chat with FlexRiders">
          <header className={s.head}>
            <div>
              <strong>Chat with FlexRiders</strong>
              <span>Our team replies here{token ? "" : ", and by email if you leave one"}.</span>
            </div>
            <button className={s.close} onClick={() => setOpen(false)} aria-label="Close chat">
              ×
            </button>
          </header>

          {token ? (
            <>
              <div className={s.thread}>
                {messages.map((m) => (
                  <div key={m.id} className={`${s.bubble} ${m.from === "VISITOR" ? s.mine : s.theirs}`}>
                    {m.from === "ADMIN" ? <b>{m.name || "FlexRiders team"}</b> : null}
                    <p>{m.body}</p>
                    <time>{time(m.created_at)}</time>
                  </div>
                ))}
                {messages.length && messages[messages.length - 1].from === "VISITOR" ? (
                  <p className={s.note}>Thanks! The FlexRiders team will reply here soon.</p>
                ) : null}
                <div ref={bottom} />
              </div>
              {error ? <p className={s.error}>{error}</p> : null}
              <form className={s.composer} onSubmit={send}>
                <textarea
                  value={draft}
                  maxLength={2000}
                  rows={1}
                  placeholder="Type a message…"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send();
                    }
                  }}
                  aria-label="Message"
                />
                <button type="submit" disabled={busy || !draft.trim()}>
                  Send
                </button>
              </form>
              <div className={s.foot}>
                <button onClick={newChat}>Start a new chat</button>
                <a href={site.phone.whatsapp} target="_blank" rel="noopener noreferrer">
                  <WhatsAppIcon size={13} /> WhatsApp instead
                </a>
              </div>
            </>
          ) : (
            <form className={s.start} onSubmit={start}>
              <p className={s.lead}>Tell us who you are and what you need. We&apos;ll reply right here.</p>
              <div className={s.kinds} role="radiogroup" aria-label="I am a">
                {KINDS.map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    role="radio"
                    aria-checked={form.kind === key}
                    className={form.kind === key ? s.kindOn : ""}
                    onClick={() => setForm({ ...form, kind: key })}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input required minLength={2} maxLength={120} placeholder="Your name" value={form.name} onChange={set("name")} autoComplete="name" />
              {form.kind === "business" ? (
                <input maxLength={160} placeholder="Company or brand (optional)" value={form.company_name} onChange={set("company_name")} autoComplete="organization" />
              ) : null}
              <input
                required
                inputMode="numeric"
                maxLength={10}
                pattern="[0-9]{10}"
                title="10-digit mobile number"
                placeholder="Mobile number (10 digits)"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                autoComplete="tel-national"
              />
              <input type="email" maxLength={160} placeholder="Email (optional, for replies)" value={form.email} onChange={set("email")} autoComplete="email" />
              <textarea required maxLength={2000} rows={3} placeholder="How can we help?" value={form.message} onChange={set("message")} />
              {/* Honeypot: hidden from people, bots fill it */}
              <input className={s.hp} tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} aria-hidden="true" />
              {error ? <p className={s.error}>{error}</p> : null}
              <button type="submit" className={s.primary} disabled={busy}>
                {busy ? "Starting…" : "Start chat"}
              </button>
              <a className={s.wa} href={site.phone.whatsapp} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon size={13} /> Prefer WhatsApp?
              </a>
            </form>
          )}
        </section>
      ) : null}

      <button className={s.fab} onClick={() => setOpen(!open)} aria-label={open ? "Close chat" : "Chat with FlexRiders"} aria-expanded={open}>
        {open ? <span className={s.x}>×</span> : <ChatIcon />}
        {!open && unread ? <span className={s.badge}>{unread}</span> : null}
      </button>
    </>
  );
}
