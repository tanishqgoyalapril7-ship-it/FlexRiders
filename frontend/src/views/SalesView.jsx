import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import { toast } from '../components/Feedback';
import './sales.css';
import { onlyPhone } from '../phone';

/* AI sales command centre. The AI never shares pricing: outreach messages carry no prices, the Brand Support
   Agent (server side) hands pricing to a human, and briefs are internal and unpriced. Nothing is sent from
   here: WhatsApp and Gmail open with the text ready and an admin presses Send. */

const PHONE = '70155 46885';
const EMAIL = 'team@flexriders.in';
const SITE = 'flexriders.in';
const LIMIT = 15;
const STAGES = ['New Lead', 'Research Completed', 'Qualified', 'Ready for Outreach', 'Awaiting Approval', 'Contacted', 'Email Delivered', 'WhatsApp Sent', 'Replied', 'Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation', 'Won', 'Lost', 'Do Not Contact'];
const PRE = STAGES.slice(0, 5);
const OUT = ['Contacted', 'Email Delivered', 'WhatsApp Sent'];
const DEAL = ['Replied', 'Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation'];
const CATS = ['Preschool', 'Gym', 'Dental clinic', 'Cafe', 'Salon', 'Coaching', 'Restaurant', 'Fashion store', 'Jewellery', 'Showroom', 'Beauty store', 'Real estate', 'Bakery', 'Interior design', 'Other'];
const BRIEF_ST = ['Draft', 'Awaiting founder review', 'Approved', 'Human discussion done', 'Commercial proposal pending'];
const REQ = [['contactPerson', 'Contact person'], ['format', 'Format (bike / auto / both)'], ['vehicles', 'Approx. vehicles'], ['duration', 'Campaign duration'], ['start', 'Preferred start'], ['areas', 'Target areas'], ['objective', 'Objective'], ['special', 'Special branding needs'], ['phone', 'Contact number'], ['email', 'Email'], ['callTime', 'Best time to talk']];
const ANGLE = {
  Preschool: ['admission season mein parents tak pahunchne ke liye', 'to reach parents in nearby sectors this admission season'],
  Gym: ['naye members ke liye', 'to bring in new members from nearby sectors'],
  'Dental clinic': ['aas-paas ke patients tak naam pahunchane ke liye', "to get your clinic's name in front of local families"],
  Cafe: ['naye customers ke liye', 'to bring new customers to your cafe'],
  Salon: ['naye clients ke liye', 'to bring in new clients nearby'],
  Coaching: ['admissions ke liye', 'for your admission drive'],
  Restaurant: ['naye customers ke liye', 'to bring new diners in'],
  'Fashion store': ['store pe footfall ke liye', 'to bring shoppers to your store'],
  Jewellery: ['store pe naye customers ke liye', 'to bring new customers to your store'],
  Showroom: ['showroom visits ke liye', 'to bring visitors to your showroom'],
  'Beauty store': ['store pe naye customers ke liye', 'to bring new customers to your store'],
  Bakery: ['naye customers aur orders ke liye', 'to bring in new customers and orders'],
  'Interior design': ['naye ghar lene walon tak pahunchne ke liye', 'to reach new homeowners in nearby sectors'],
  'Real estate': ['project ke aas-paas ke sectors mein buyers tak pahunchne ke liye', 'to reach buyers in the sectors around your project'],
};
const FU_GAP = [3, 4, 7];

const istDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const fmtD = (s) => (s ? new Date(s.length === 10 ? `${s}T12:00:00` : s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
const fmtT = (s) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '');
const inr = (n) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;
const mob10 = (p) => String(p || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
const isMob = (p) => /^[6-9]\d{9}$/.test(mob10(p));
const chOf = (l) => l.channel || (isMob(l.phone) ? 'whatsapp' : l.email ? 'email' : l.phone ? 'call' : 'research');
const tierOf = (l) => (l.score == null ? '' : l.score >= 80 ? 'Premium' : l.score >= 60 ? 'High' : l.score >= 40 ? 'Medium' : 'Low');
// Area filter: "Sector 56" from the area or address, else the broad zone (Golf Course Road, Sohna Road…)
const areaOf = (l) => {
  const m = /sector[\s-]*(\d+\s*[a-z]?)\b/i.exec(`${l.area || ''} ${l.address || ''}`);
  return m ? `Sector ${m[1].replace(/\s+/g, '').toUpperCase()}` : l.zone || l.area || 'Other';
};
const sectorNum = (x) => { const m = /^Sector (\d+)/.exec(x); return m ? +m[1] : null; };
const areaList = (leads) => [...new Set(leads.map(areaOf))].sort((x, y) => {
  const a = sectorNum(x); const b = sectorNum(y);
  return a != null && b != null ? a - b || x.localeCompare(y) : a != null ? -1 : b != null ? 1 : x.localeCompare(y);
});
function AreaSelect({ leads, value, onChange }) {
  return <select className="sl-input" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Area"><option value="">All areas</option>{areaList(leads).map((a) => <option key={a}>{a}</option>)}</select>;
}
const byScore = (a, b) => (b.score || 0) - (a.score || 0) || String(a.name).localeCompare(b.name);

function introMsg(l, hi, sender) {
  const a = (ANGLE[l.category] || ['aapke business ke liye', 'for your business'])[hi ? 0 : 1];
  if (hi) {
    const me = sender ? `Main ${sender}, FlexRiders se.` : 'Main FlexRiders team se.';
    const open = l.isNew ? `Namaste ${l.name} team! ${l.newWhat ? `${l.newWhat} ke liye congratulations 🎉 ` : 'Aapki nayi opening ke liye congratulations 🎉 '}${me}` : `Namaste ${l.name} team! ${me}`;
    return `${open} Hum Gurugram ke riders ko aapke brand ki jacket / windcheater pehna kar ${l.area} aur aas-paas ke areas mein roz ghumate hain, ${a}. Ek rider roz lagbhag 20 gharon tak deliveries pe jaata hai, yaani 1 mahine mein ~600 ghar; 10 riders = ~6,000 ghar (estimate). Har rider roz 3 photos bhejta hai as proof, jo aap brand portal pe dekh sakte ho.\n\nKya main 5 minute mein details share kar sakta hoon?\n\n${SITE} · ${PHONE}`;
  }
  const me = sender ? `I'm ${sender} from FlexRiders.` : 'This is the FlexRiders team.';
  const open = l.isNew ? `Hello ${l.name} team, congratulations on ${l.newWhatEn || 'your new opening'}! ${me}` : `Hello ${l.name} team, ${me}`;
  return `${open} We put your brand on riders' jackets and windcheaters as they ride through ${l.area} and nearby sectors every day, ${a}. One rider visits about 20 homes a day on deliveries, so about 600 homes in a month; 10 riders reach about 6,000 homes (estimate). Every rider sends 3 photos a day as proof, which you can see in our brand portal.\n\nCould I share the details in a 5-minute call?\n\n${SITE} · ${PHONE}`;
}
function followMsg(l, n, hi) {
  if (hi) {
    if (n === 1) return `Namaste ${l.name} team, FlexRiders se ek chhota follow-up. ${l.area} mein aapke brand ke liye rider advertising ke baare mein 5 minute baat ho sakti hai? ${PHONE}`;
    if (n === 2) return `Namaste ${l.name} team! Ek cheez batana bhool gaya: campaign ke dauraan aap brand portal pe roz har rider ki photos khud dekh sakte ho. Interested ho to bas "YES" reply kar dijiye.`;
    return `Namaste ${l.name} team, yeh mera last message hai. Abhi sahi time nahi hai to koi baat nahi 🙏 Jab bhi ${l.area} mein local promotion chahiye ho, isi number pe message kar dena. ${SITE}`;
  }
  if (n === 1) return `Hello ${l.name} team, a quick follow-up from FlexRiders. Could we talk for 5 minutes about rider advertising for your brand around ${l.area}? ${PHONE}`;
  if (n === 2) return `Hello ${l.name} team, one more detail: during a campaign you can see every rider's daily photos in our brand portal. If you're interested, just reply YES.`;
  return `Hello ${l.name} team, this is my last note. If the timing isn't right, no problem. Whenever you want local promotion around ${l.area}, just reply here. ${SITE}`;
}
const waLink = (phone, text) => `https://wa.me/91${mob10(phone)}?text=${encodeURIComponent(text)}`;
const signature = (sender) => `\n\nRegards,\n${sender || 'FlexRiders'}\nFlexRiders · ${PHONE} · ${EMAIL}\n\nIf you'd rather not hear from us, reply STOP.`;
// Our mail is on Zoho (team@flexriders.in): mailto opens the mail app set on this computer; Copy email works everywhere.
const mailtoLink = (to, subject, body, sender) => `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + signature(sender))}`;
const emailText = (to, subject, body, sender) => `To: ${to}\nSubject: ${subject}\n\n${body}${signature(sender)}`;

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast.success('Copied'); return true; } catch { toast.error('Copy failed: select the text and copy it.'); return false; }
}

function ContactLine({ l }) {
  const parts = [];
  if (isMob(l.phone)) { const p = mob10(l.phone); parts.push(`WhatsApp +91 ${p.slice(0, 5)} ${p.slice(5)}`); } else if (l.phone) parts.push(`Call ${l.phone}`);
  if (l.email) parts.push(`Email ${l.email}`);
  return <div className="sl-small">{parts.length ? parts.join(' · ') : <span className="sl-muted">{l.reach || 'No public contact yet'}</span>}</div>;
}

function SendButtons({ lead, text, subject, sender, onSent }) {
  return (
    <>
      {isMob(lead.phone) && <a className="sl-btn wa" href={waLink(lead.phone, text)} target="_blank" rel="noopener noreferrer" onClick={onSent}>Send on WhatsApp</a>}
      {lead.email && (() => {
        const subj = subject || `FlexRiders: rider advertising in ${lead.area || 'Gurugram'}`;
        return (
          <>
            <a className="sl-btn pri" href={mailtoLink(lead.email, subj, text, sender)} onClick={onSent}>Email (Zoho)</a>
            <button type="button" className="sl-btn" onClick={async () => { if (await copy(emailText(lead.email, subj, text, sender))) onSent?.(); }}>Copy email</button>
          </>
        );
      })()}
      <button type="button" className="sl-btn" onClick={async () => { if (await copy(text)) onSent?.(); }}>Copy</button>
    </>
  );
}

function LeadCard({ l, kind, sender, onMark, onStage, onReplied }) {
  const [hi, setHi] = useState(true);
  const auto = kind === 'fu' ? followMsg(l, (l.followUps || 0) + 1, hi) : introMsg(l, hi, sender);
  const [text, setText] = useState(auto);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setText(auto), [auto]);
  const t = tierOf(l);
  return (
    <article className={`sl-card ${t === 'Premium' ? 'prem' : ''}`}>
      <div className="sl-row sl-between" style={{ alignItems: 'start' }}>
        <div>
          <h4>{l.name}</h4>
          <div className="sl-row sl-small sl-muted">
            {l.isNew && <span className="sl-pill ok">New</span>}
            <span>{l.category} · {l.area}</span>
            {l.verify && <span className="sl-pill warn">check first</span>}
            {l.source?.startsWith('https://') && <a href={l.source} target="_blank" rel="noopener noreferrer">source</a>}
          </div>
        </div>
        <div className={`sl-score t-${t}`}>{l.score ?? ''}<small>{t}</small></div>
      </div>
      {l.scoreWhy && <div className="sl-small sl-muted">Why: {l.scoreWhy}</div>}
      {l.verify && <div className="sl-small" style={{ color: '#b45309' }}>⚠ {l.verify}</div>}
      <ContactLine l={l} />
      {kind === 'fu' && <div className="sl-small sl-muted">Follow-up {(l.followUps || 0) + 1} of 3 · first contact {fmtD(l.sentOn)} · due {fmtD(l.nextFollowUp)}</div>}
      <div className="sl-row">
        <button type="button" className={`sl-btn ${hi ? 'pri' : ''}`} onClick={() => setHi(true)}>Hinglish</button>
        <button type="button" className={`sl-btn ${!hi ? 'pri' : ''}`} onClick={() => setHi(false)}>English</button>
      </div>
      <textarea className="sl-ta" rows={6} value={text} onChange={(e) => setText(e.target.value)} aria-label={`Message to ${l.name}`} />
      <div className="sl-row">
        <SendButtons lead={l} text={text} sender={sender} onSent={() => setTimeout(() => setConfirm(true), 300)} />
        {kind === 'fu' && <button type="button" className="sl-btn" onClick={() => onReplied(l)}>They replied</button>}
        <button type="button" className="sl-btn" onClick={() => onStage(l, 'Do Not Contact')}>Don't contact</button>
      </div>
      {confirm && (
        <div className="sl-confirm">Did you press Send?
          <button type="button" className="sl-btn pri" onClick={() => { setConfirm(false); onMark(l, kind); }}>Yes, mark sent</button>
          <button type="button" className="sl-btn" onClick={() => setConfirm(false)}>Not yet</button>
        </div>
      )}
    </article>
  );
}

export default function SalesView() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('fr-sales-tab') || 'dashboard'; } catch { return 'dashboard'; } });
  const [sender, setSender] = useState(() => { try { return localStorage.getItem('fr-sender') || ''; } catch { return ''; } });
  const [openConvo, setOpenConvo] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api.salesOverview().then(setData).catch((e) => toast.error(e.message)), []);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { try { localStorage.setItem('fr-sales-tab', tab); } catch { /* ignore */ } }, [tab]);
  useEffect(() => { try { localStorage.setItem('fr-sender', sender); } catch { /* ignore */ } }, [sender]);

  const leads = data?.leads || [];
  const convos = data?.convos || [];
  const briefs = data?.briefs || [];
  const today = data?.today || istDate();
  const leadById = useMemo(() => Object.fromEntries(leads.map((l) => [l.id, l])), [leads]);
  const D = useMemo(() => ({
    queue: leads.filter((l) => PRE.includes(l.stage) && chOf(l) !== 'research').sort(byScore),
    research: leads.filter((l) => PRE.includes(l.stage) && chOf(l) === 'research').sort(byScore),
    due: leads.filter((l) => OUT.includes(l.stage) && l.nextFollowUp && l.nextFollowUp <= today).sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp)),
    upcoming: leads.filter((l) => OUT.includes(l.stage) && l.nextFollowUp > today).sort((a, b) => a.nextFollowUp.localeCompare(b.nextFollowUp)),
    human: convos.filter((c) => c.status === 'Needs human'),
    meetings: leads.filter((l) => l.stage === 'Meeting Scheduled'),
  }), [leads, convos, today]);
  const sentToday = leads.filter((l) => l.sentOn === today).length;

  const patchLead = async (l, changes, msg) => {
    try { const updated = await api.salesUpdateLead(l.id, changes); setData((d) => ({ ...d, leads: d.leads.map((x) => (x.id === l.id ? updated : x)) })); if (msg) toast.success(msg); } catch (e) { toast.error(e.message); }
  };
  const setConvo = (c) => setData((d) => ({ ...d, convos: [c, ...d.convos.filter((x) => x.id !== c.id)] }));
  const stagePatch = (l, to) => {
    const p = { stage: to };
    if ([...DEAL, 'Won', 'Lost', 'Do Not Contact'].includes(to)) p.nextFollowUp = '';
    if (OUT.includes(to) && !l.sentOn) Object.assign(p, { sentOn: today, lastContact: today, nextFollowUp: istDate(3), followUps: 0 });
    return p;
  };
  const markSent = (l, kind) => {
    if (kind === 'intro') {
      const st = chOf(l) === 'whatsapp' ? 'WhatsApp Sent' : chOf(l) === 'email' ? 'Email Delivered' : 'Contacted';
      patchLead(l, { stage: st, sentOn: today, lastContact: today, nextFollowUp: istDate(3), followUps: 0 }, sentToday + 1 > LIMIT ? `Marked sent. That's ${sentToday + 1} today: stop here to keep your number safe.` : 'Marked sent. Follow-up in 3 days.');
    } else {
      const n = (l.followUps || 0) + 1;
      patchLead(l, { followUps: n, lastContact: today, nextFollowUp: n < 3 ? istDate(FU_GAP[n]) : '' }, n < 3 ? `Follow-up ${n} sent.` : 'Final follow-up sent.');
    }
  };
  const onReplied = (l) => { setOpenConvo(convos.some((c) => c.id === l.id) ? l.id : { newFor: l.id }); setTab('inbox'); };

  if (!data) return <div className="page-container"><h1 className="page-title">Sales</h1><div className="sl-empty">Loading…</div></div>;

  const TABS = [['dashboard', 'Dashboard'], ['outreach', 'Outreach queue', D.queue.length], ['inbox', 'Brand inbox', D.human.length, true], ['followups', 'Follow-ups', D.due.length], ['briefs', 'Campaign briefs', briefs.length], ['crm', 'CRM', leads.length], ['knowledge', 'Knowledge base'], ['analytics', 'Analytics']];

  return (
    <div className="page-container">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Sales</h1>
          <p className="page-subtitle">AI sales command centre: find brands, contact them, answer replies. The AI never shares pricing.</p>
        </div>
        <label className="sl-row sl-small sl-muted">Your name
          <input className="sl-input" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="e.g. Tanishq" style={{ width: 150 }} />
        </label>
      </div>
      <nav className="sl-tabs" aria-label="Sales sections">
        {TABS.map(([id, label, n, red]) => (
          <button key={id} type="button" className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}{n ? <span className={`n ${red ? 'red' : ''}`}>{n}</span> : null}</button>
        ))}
      </nav>
      {tab === 'dashboard' && <Dashboard data={data} D={D} leads={leads} convos={convos} briefs={briefs} today={today} setTab={setTab} setOpenConvo={setOpenConvo} />}
      {tab === 'outreach' && <Outreach D={D} sender={sender} sentToday={sentToday} markSent={markSent} onStage={(l, to) => patchLead(l, stagePatch(l, to), `${l.name}: ${to}`)} onReplied={onReplied} />}
      {tab === 'inbox' && <Inbox data={data} leads={leads} convos={convos} leadById={leadById} sender={sender} openConvo={openConvo} setOpenConvo={setOpenConvo} setConvo={setConvo} busy={busy} setBusy={setBusy} reload={load} setTab={setTab} />}
      {tab === 'followups' && <Followups D={D} sender={sender} markSent={markSent} onStage={(l, to) => patchLead(l, stagePatch(l, to), `${l.name}: ${to}`)} onReplied={onReplied} open={(id) => { setOpenConvo(id); setTab('inbox'); }} />}
      {tab === 'briefs' && <Briefs briefs={briefs} reload={load} open={(id) => { setOpenConvo(id); setTab('inbox'); }} />}
      {tab === 'crm' && <Crm leads={leads} convos={convos} patchLead={patchLead} stagePatch={stagePatch} reload={load} open={(id) => { setOpenConvo(id); setTab('inbox'); }} />}
      {tab === 'knowledge' && <Knowledge kb={data.knowledge} reload={load} />}
      {tab === 'analytics' && <Analytics leads={leads} convos={convos} />}
    </div>
  );
}

function Dashboard({ data, D, leads, convos, briefs, today, setTab, setOpenConvo }) {
  const won = leads.filter((l) => l.stage === 'Won');
  const cnt = (a) => leads.filter((l) => a.includes(l.stage)).length;
  const tiles = [
    ['Total leads', leads.length], ['Found today', leads.filter((l) => l.addedOn === today).length], ['Premium', leads.filter((l) => tierOf(l) === 'Premium').length],
    ['Messages sent', leads.filter((l) => l.sentOn).length, 1], ['Replies', convos.filter((c) => c.messages.some((m) => m.from === 'brand')).length, 1],
    ['Interested', cnt(['Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation']), 1],
    ['Pricing enquiries', convos.filter((c) => ['Wants pricing', 'Wants a discount', 'Wants a proposal'].includes(c.intent)).length],
    ['Meetings', cnt(['Meeting Scheduled'])], ['Waiting on you', D.human.length, D.human.length > 0], ['Briefs', briefs.length],
    ['Won', won.length], ['Won revenue', inr(won.reduce((s, l) => s + (l.dealValue || 0), 0))],
  ];
  const lastScout = leads.map((l) => l.addedOn).filter(Boolean).sort().pop();
  const r = data.report;
  return (
    <>
      <div className="sl-rule">✓ The AI never shares pricing. Every price, discount, quotation and deal is handled by a human.</div>
      {!data.aiEnabled && <div className="sl-notice"><b>AI drafting is off.</b> Add <code>ANTHROPIC_API_KEY</code> to the backend settings to turn on the Brand Support Agent. Everything else works without it.</div>}
      {leads.length > 0 && !leads.some((l) => l.sentOn) && <div className="sl-notice"><b>No messages have been sent yet.</b> {D.queue.length} businesses are ready with messages written. Open the <button type="button" className="sl-btn" onClick={() => setTab('outreach')}>Outreach queue</button> and send the top 15.</div>}
      {leads.length === 0 && <div className="sl-notice">No leads yet. Import them from the claude.ai command centre in <button type="button" className="sl-btn" onClick={() => setTab('crm')}>CRM</button>.</div>}
      <div className="sl-tiles">{tiles.map(([k, n, hot]) => <div key={k} className={`sl-tile ${hot ? 'hot' : ''}`}><b>{n}</b><span>{k}</span></div>)}</div>
      <div className="sl-grid2">
        <div className="sl-panel"><h3>AI team</h3>
          {[['Scout + Qualifier', 'Finds and scores Gurugram businesses (Mon–Sat 9 AM)', lastScout ? `Last added leads ${fmtD(lastScout)}` : 'No runs seen yet'],
            ['Quill', 'Writes outreach and follow-ups, never with prices', 'Built in'],
            ['Brand Support Agent', 'Drafts replies to brands from the knowledge base', data.aiEnabled ? 'On' : 'Off: needs ANTHROPIC_API_KEY'],
            ['Founder Report', 'Evening summary and next actions (Mon–Sat 7 PM)', r ? `Last report ${fmtD(r.date)}` : 'No report yet']].map(([n, d, s]) => (
            <div key={n} className="sl-row sl-between" style={{ borderBottom: '1px solid var(--border-light)', paddingBottom: 8 }}><div><b>{n}</b><div className="sl-small sl-muted">{d}</div></div><span className="sl-small sl-muted">{s}</span></div>
          ))}
        </div>
        <div className="sl-panel"><h3>{r ? `Founder report · ${fmtD(r.date)}` : 'Founder report'}</h3>
          {r ? <><div>{r.summary}</div>{r.nextActions?.length > 0 && <ol style={{ margin: 0, paddingLeft: '1.2em' }}>{r.nextActions.map((a) => <li key={a}>{a}</li>)}</ol>}</> : <div className="sl-muted">The first report appears after the 7 PM job runs.</div>}
        </div>
      </div>
      <div className="sl-panel"><h3>Sales flow</h3><div className="sl-flow">
        <div><b>1. Discover</b><br />Scout finds and scores businesses</div><div><b>2. Engage</b><br />Quill writes; you send</div><div><b>3. Support</b><br />AI drafts replies, collects requirements</div><div className="h"><b>4. Human</b><br />You handle pricing and closing</div><div><b>5. Win</b><br />Paying campaign</div>
      </div></div>
      <div className="sl-grid2">
        <div className="sl-panel"><div className="sl-row sl-between"><h3>Top of the outreach queue</h3><button type="button" className="sl-btn" onClick={() => setTab('outreach')}>View all</button></div>
          {D.queue.slice(0, 6).map((l) => <div key={l.id} className="sl-row sl-between"><span><b>{l.name}</b> <span className="sl-small sl-muted">{l.category} · {l.area}</span></span><span className={`sl-pill ${tierOf(l) === 'Premium' ? 'warn' : 'blue'}`}>{l.score ?? '—'}</span></div>)}
          {!D.queue.length && <div className="sl-muted">Nothing waiting.</div>}
        </div>
        <div className="sl-panel"><div className="sl-row sl-between"><h3>Waiting on you</h3><button type="button" className="sl-btn" onClick={() => setTab('followups')}>View all</button></div>
          {D.human.slice(0, 5).map((c) => <div key={c.id} className="sl-row sl-between"><button type="button" className="sl-btn" onClick={() => { setOpenConvo(c.id); setTab('inbox'); }}>{c.name}</button><span className="sl-pill bad">{c.escalation?.reason || c.intent || 'Needs you'}</span></div>)}
          {!D.human.length && <div className="sl-muted">No escalations.</div>}
          {D.due.length > 0 && <div className="sl-small">{D.due.length} follow-up{D.due.length > 1 ? 's' : ''} due today.</div>}
        </div>
      </div>
    </>
  );
}

function Outreach({ D, sender, sentToday, markSent, onStage, onReplied }) {
  const [ch, setCh] = useState('');
  const [cat, setCat] = useState('');
  const [area, setArea] = useState('');
  const [show, setShow] = useState(24);
  const list = D.queue.filter((l) => (!ch || chOf(l) === ch) && (!cat || l.category === cat) && (!area || areaOf(l) === area));
  const rlist = D.research.filter((l) => (!cat || l.category === cat) && (!area || areaOf(l) === area));
  return (
    <>
      <div className="sl-row">
        <span className={`sl-pill ${sentToday > LIMIT ? 'bad' : 'blue'}`}>New contacts today: {sentToday} / {LIMIT}</span>
        <select className="sl-input" value={ch} onChange={(e) => setCh(e.target.value)} aria-label="Channel"><option value="">All channels</option><option value="whatsapp">WhatsApp</option><option value="email">Email</option><option value="call">Call</option></select>
        <select className="sl-input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Type"><option value="">All types</option>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
        <AreaSelect leads={[...D.queue, ...D.research]} value={area} onChange={setArea} />
        <span className="sl-pill blue">{area ? `${area}: ` : ''}{list.length} ready to contact · {rlist.length} need a number</span>
        <span className="sl-small sl-muted">Highest priority first. Nothing is sent automatically: you press Send.</span>
      </div>
      <div className="sl-list">{list.slice(0, show).map((l) => <LeadCard key={l.id} l={l} kind="intro" sender={sender} onMark={markSent} onStage={onStage} onReplied={onReplied} />)}</div>
      {!list.length && <div className="sl-empty">Nothing to contact with these filters.</div>}
      {list.length > show && <button type="button" className="sl-btn" onClick={() => setShow(show + 24)}>Show more ({list.length - show} left)</button>}
      {rlist.length > 0 && (
        <details className="sl-panel" open={!!area}><summary><b>{rlist.length} businesses still need a contact</b> (find them on Google Maps, Instagram or LinkedIn)</summary>
          <div className="sl-list">{rlist.map((l) => <div key={l.id} className="sl-card"><div className="sl-row sl-between"><h4>{l.name}</h4><span className={`sl-score t-${tierOf(l)}`}>{l.score}</span></div><div className="sl-small sl-muted">{l.category} · {l.area}</div><ContactLine l={l} />{l.source?.startsWith('https://') && <a className="sl-small" href={l.source} target="_blank" rel="noopener noreferrer">source</a>}</div>)}</div>
        </details>
      )}
    </>
  );
}

function Inbox({ data, leads, convos, leadById, sender, openConvo, setOpenConvo, setConvo, busy, setBusy, reload }) {
  const list = [...convos].sort((a, b) => (b.status === 'Needs human') - (a.status === 'Needs human') || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const isNew = openConvo === 'new' || (openConvo && typeof openConvo === 'object');
  const c = !isNew ? convos.find((x) => x.id === openConvo) : null;
  return (
    <>
      {!data.aiEnabled && <div className="sl-notice">AI drafting is off (no <code>ANTHROPIC_API_KEY</code> on the server). You can still log messages and reply yourself.</div>}
      <div className="sl-inbox">
        <div style={{ display: 'grid', gap: 6 }}>
          <button type="button" className="sl-btn pri" onClick={() => setOpenConvo('new')}>+ New conversation</button>
          {list.map((x) => {
            const last = x.messages[x.messages.length - 1];
            return (
              <button key={x.id} type="button" className={`sl-thread ${x.id === openConvo ? 'on' : ''}`} onClick={() => setOpenConvo(x.id)}>
                <b>{x.name}</b>
                <span className="sl-small sl-muted">{last ? `${last.from === 'us' ? 'You: ' : ''}${String(last.text).slice(0, 60)}` : 'No messages'}</span>
                <span className="sl-row">{x.status === 'Needs human' ? <span className="sl-pill bad">Needs you</span> : x.status === 'Resolved' ? <span className="sl-pill ok">Resolved</span> : <span className="sl-pill blue">Open</span>}{x.intent && <span className="sl-pill">{x.intent}</span>}</span>
              </button>
            );
          })}
          {!list.length && <div className="sl-empty sl-small">No conversations yet. When a brand replies on WhatsApp or email, click "New conversation" and paste their message.</div>}
        </div>
        <div>
          {isNew ? <NewConvo leads={leads} preset={typeof openConvo === 'object' ? openConvo.newFor : ''} sender={sender} busy={busy} setBusy={setBusy} done={(cv) => { setConvo(cv); setOpenConvo(cv.id); reload(); }} cancel={() => setOpenConvo(null)} />
            : c ? <Thread key={c.id} c={c} lead={c.leadId ? leadById[c.leadId] : null} sender={sender} busy={busy} setBusy={setBusy} setConvo={setConvo} reload={reload} />
              : <div className="sl-empty">Pick a conversation, or start a new one.</div>}
        </div>
      </div>
    </>
  );
}

function NewConvo({ leads, preset, sender, busy, setBusy, done, cancel }) {
  const [leadId, setLeadId] = useState(preset || '');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [channel, setChannel] = useState('WhatsApp');
  const [text, setText] = useState('');
  const sorted = useMemo(() => [...leads].sort((a, b) => a.name.localeCompare(b.name)), [leads]);
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return toast.error('Paste their message.');
    setBusy(true);
    try {
      const r = await api.salesStartConvo({ leadId: leadId || null, name, phone, channel, text, sender });
      if (r.aiError) toast.error(r.aiError); else toast.success('Saved. Reply drafted.');
      done(r.convo);
    } catch (err) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <form className="sl-panel sl-form" onSubmit={submit}>
      <h3 className="sl-full">New conversation</h3>
      <label className="sl-full">Business (from your leads)
        <select className="sl-input" value={leadId} onChange={(e) => setLeadId(e.target.value)}><option value="">A business not in the list</option>{sorted.map((l) => <option key={l.id} value={l.id}>{l.name} · {l.area}</option>)}</select>
      </label>
      {!leadId && <><label>Business name<input className="sl-input" value={name} onChange={(e) => setName(e.target.value)} /></label><label>Their WhatsApp (optional)<input className="sl-input" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value))} inputMode="numeric" maxLength={10} /></label></>}
      <label>Channel<select className="sl-input" value={channel} onChange={(e) => setChannel(e.target.value)}>{['WhatsApp', 'Email', 'Instagram', 'Website enquiry', 'Call'].map((o) => <option key={o}>{o}</option>)}</select></label>
      <label className="sl-full">Paste exactly what they wrote<textarea className="sl-ta" rows={4} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <div className="sl-full sl-row"><button type="submit" className="sl-btn pri" disabled={busy}>{busy ? 'Drafting…' : 'Add and draft a reply'}</button><button type="button" className="sl-btn" onClick={cancel}>Cancel</button></div>
    </form>
  );
}

function Thread({ c, lead, sender, busy, setBusy, setConvo, reload }) {
  const [incoming, setIncoming] = useState('');
  const [reply, setReply] = useState(c.draft?.text || '');
  const [confirm, setConfirm] = useState(false);
  const [req, setReq] = useState(c.requirements || {});
  useEffect(() => setReply(c.draft?.text || ''), [c.draft?.text, c.draft?.at]);
  const contact = lead || { name: c.name, phone: c.phone, email: c.email, area: 'Gurugram' };
  const run = async (fn, ok) => { setBusy(true); try { const r = await fn(); if (r.aiError) toast.error(r.aiError); else if (ok) toast.success(ok); setConvo(r.convo || r); reload(); } catch (e) { toast.error(e.message); } finally { setBusy(false); } };
  return (
    <div className="sl-panel">
      <div className="sl-row sl-between">
        <div><h3>{c.name}</h3><div className="sl-small sl-muted">{c.channel}{lead ? ` · ${lead.category} · ${lead.area} · score ${lead.score ?? '—'}` : ''}</div></div>
        <div className="sl-row">{c.intent && <span className="sl-pill blue">{c.intent}</span>}{c.aiPaused && <span className="sl-pill warn">AI paused: you're handling it</span>}</div>
      </div>
      {c.status === 'Needs human' && <div className="sl-banner"><b>Needs you:</b> {c.escalation?.reason || 'Escalated'}. {c.escalation?.summary}</div>}
      <div className="sl-msgs">{c.messages.map((m, i) => <div key={i} className={`sl-msg ${m.from === 'brand' ? 'brand' : 'us'}`}>{m.text}<time>{m.from === 'brand' ? c.name : 'You'} · {fmtT(m.at)}</time></div>)}</div>
      <label className="sl-small sl-muted">Paste their next message
        <textarea className="sl-ta" rows={2} value={incoming} onChange={(e) => setIncoming(e.target.value)} placeholder="What did the brand write?" />
      </label>
      <div className="sl-row">
        <button type="button" className="sl-btn" disabled={busy || !incoming.trim()} onClick={() => run(() => api.salesBrandMessage(c.id, incoming.trim(), sender), c.aiPaused ? 'Added.' : 'Added. Reply drafted.').then(() => setIncoming(''))}>{busy ? 'Working…' : c.aiPaused ? 'Add message' : 'Add message and draft reply'}</button>
        {!c.aiPaused && <button type="button" className="sl-btn" disabled={busy} onClick={() => run(() => api.salesRedraft(c.id, sender), 'Drafted again.')}>Draft reply again</button>}
      </div>
      <h3 style={{ fontSize: 15 }}>Reply {c.draft && <span className="sl-small sl-muted">(AI draft{c.draft.blocked ? ', price removed by the guard' : ''}. Check it before sending)</span>}</h3>
      <textarea className="sl-ta" rows={5} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={c.aiPaused ? 'Type your reply' : 'The AI draft appears here'} />
      <div className="sl-row">
        {reply && <SendButtons lead={contact} text={reply} subject="Re: FlexRiders" sender={sender} onSent={() => setTimeout(() => setConfirm(true), 300)} />}
        <button type="button" className="sl-btn" disabled={!reply.trim()} onClick={() => setConfirm(true)}>Mark reply sent</button>
      </div>
      {confirm && <div className="sl-confirm">Did you press Send?
        <button type="button" className="sl-btn pri" onClick={() => { setConfirm(false); run(() => api.salesLogSent(c.id, reply.trim()), 'Added to the conversation.'); }}>Yes, add to conversation</button>
        <button type="button" className="sl-btn" onClick={() => setConfirm(false)}>Not yet</button></div>}
      <details open={Object.keys(req).length > 0}>
        <summary><b>Campaign requirements</b> <span className="sl-small sl-muted">(collected so far. Never ask for budget)</span></summary>
        <div className="sl-req" style={{ marginTop: 8 }}>{REQ.map(([k, t]) => (
          <label key={k}>{t}<input className="sl-input" value={req[k] || ''} onChange={(e) => setReq({ ...req, [k]: e.target.value })} onBlur={() => api.salesUpdateConvo(c.id, { requirements: req }).then((r) => setConvo(r.convo)).catch((e) => toast.error(e.message))} /></label>
        ))}</div>
      </details>
      <div className="sl-row">
        <button type="button" className="sl-btn" onClick={() => run(() => api.salesUpdateConvo(c.id, { aiPaused: !c.aiPaused }))}>{c.aiPaused ? 'Let AI draft again' : 'Take over (pause AI)'}</button>
        <button type="button" className="sl-btn" onClick={() => run(() => api.salesUpdateConvo(c.id, { escalateReason: 'Escalated manually' }), 'Escalated.')}>Escalate to founder</button>
        <button type="button" className="sl-btn" onClick={() => run(() => api.salesUpdateConvo(c.id, { status: c.status === 'Resolved' ? 'Open' : 'Resolved' }))}>{c.status === 'Resolved' ? 'Reopen' : 'Mark resolved'}</button>
        <button type="button" className="sl-btn pri" onClick={() => api.salesCreateBrief(c.id).then(() => { toast.success('Brief created (no prices). See Campaign briefs.'); reload(); }).catch((e) => toast.error(e.message))}>Create campaign brief</button>
      </div>
    </div>
  );
}

function Followups({ D, sender, markSent, onStage, onReplied, open }) {
  return (
    <>
      <div className="sl-panel"><h3>Commercial discussions and escalations ({D.human.length})</h3>
        {D.human.map((c) => <div key={c.id} className="sl-row sl-between" style={{ borderBottom: '1px solid var(--border-light)', paddingBottom: 8 }}><span><button type="button" className="sl-btn" onClick={() => open(c.id)}>{c.name}</button> <span className="sl-small sl-muted">{c.escalation?.summary}</span></span><span className="sl-pill bad">{c.escalation?.reason || c.intent || 'Needs you'}</span></div>)}
        {!D.human.length && <div className="sl-muted">Nothing waiting on you.</div>}
      </div>
      <div className="sl-panel"><h3>Meetings ({D.meetings.length})</h3>{D.meetings.map((l) => <div key={l.id}><b>{l.name}</b> <span className="sl-small sl-muted">{l.note}</span></div>)}{!D.meetings.length && <div className="sl-muted">No meetings scheduled.</div>}</div>
      <h3 style={{ margin: 0 }}>Follow-ups due ({D.due.length})</h3>
      <div className="sl-list">{D.due.map((l) => <LeadCard key={l.id} l={l} kind="fu" sender={sender} onMark={markSent} onStage={onStage} onReplied={onReplied} />)}</div>
      {!D.due.length && <div className="sl-empty">No follow-ups due.</div>}
      {D.upcoming.length > 0 && <div className="sl-panel"><h3>Upcoming</h3>{D.upcoming.slice(0, 20).map((l) => <div key={l.id} className="sl-small"><b>{l.name}</b> <span className="sl-muted">follow-up {(l.followUps || 0) + 1} on {fmtD(l.nextFollowUp)}</span></div>)}</div>}
    </>
  );
}

function Briefs({ briefs, reload, open }) {
  return (
    <>
      <div className="sl-rule">Briefs never include prices. Only a founder writes and sends a priced quotation.</div>
      <div className="sl-list">{briefs.map((b) => <BriefCard key={b.id} b={b} reload={reload} open={open} />)}</div>
      {!briefs.length && <div className="sl-empty">No briefs yet. Open a conversation in the Brand inbox and click "Create campaign brief".</div>}
    </>
  );
}
function BriefCard({ b, reload, open }) {
  const [text, setText] = useState(b.text);
  const save = (changes) => api.salesUpdateBrief(b.id, changes).then(reload).catch((e) => toast.error(e.message));
  return (
    <article className="sl-card">
      <div className="sl-row sl-between"><h4>{b.name}</h4><select className="sl-input" value={b.status} onChange={(e) => save({ status: e.target.value })}>{BRIEF_ST.map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="sl-small sl-muted">Created {fmtT(b.createdAt)}</div>
      <textarea className="sl-ta" rows={14} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => text !== b.text && save({ text })} />
      <div className="sl-row"><button type="button" className="sl-btn" onClick={() => copy(text)}>Copy</button>{b.convoId && <button type="button" className="sl-btn" onClick={() => open(b.convoId)}>Open conversation</button>}</div>
    </article>
  );
}

function Crm({ leads, convos, patchLead, stagePatch, reload, open }) {
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [tier, setTier] = useState('');
  const [area, setArea] = useState('');
  const [sort, setSort] = useState(['score', -1]);
  const [importText, setImportText] = useState('');
  const [add, setAdd] = useState({ name: '', category: 'Other', area: '', phone: '', email: '' });
  const rows = useMemo(() => {
    const s = q.toLowerCase();
    const val = (l, k) => (k === 'stage' ? STAGES.indexOf(l.stage) : k === 'score' ? l.score || 0 : String(l[k] || ''));
    return leads.filter((l) => (!s || [l.name, l.area, l.zone, l.category].join(' ').toLowerCase().includes(s)) && (!stage || l.stage === stage) && (!tier || tierOf(l) === tier) && (!area || areaOf(l) === area))
      .sort((a, b) => { const x = val(a, sort[0]); const y = val(b, sort[0]); return (x > y ? 1 : x < y ? -1 : 0) * sort[1]; });
  }, [leads, q, stage, tier, area, sort]);
  const th = (k, t) => <th onClick={() => setSort(sort[0] === k ? [k, -sort[1]] : [k, k === 'score' ? -1 : 1])}>{t}{sort[0] === k ? (sort[1] > 0 ? ' ▲' : ' ▼') : ''}</th>;
  const doImport = async () => {
    let parsed;
    try { parsed = JSON.parse(importText); } catch { return toast.error("That isn't valid JSON. Paste exactly what the Export button copied."); }
    const list = Array.isArray(parsed) ? parsed : parsed.leads;
    if (!Array.isArray(list)) return toast.error('Expected a list of leads.');
    try { const r = await api.salesImport(list); toast.success(`Imported ${r.created} new leads.`); setImportText(''); reload(); } catch (e) { toast.error(e.message); }
  };
  return (
    <>
      <div className="sl-row">
        <input className="sl-input" style={{ flex: '1 1 200px' }} type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        <select className="sl-input" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage"><option value="">All stages</option>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>
        <select className="sl-input" value={tier} onChange={(e) => setTier(e.target.value)} aria-label="Priority"><option value="">All priorities</option>{['Premium', 'High', 'Medium', 'Low'].map((s) => <option key={s}>{s}</option>)}</select>
        <AreaSelect leads={leads} value={area} onChange={setArea} />
        <span className="sl-small sl-muted">{rows.length} shown</span>
      </div>
      <div className="sl-table"><table><thead><tr>{th('name', 'Business')}{th('category', 'Category')}{th('area', 'Location')}<th>Contact</th>{th('score', 'Score')}{th('stage', 'Stage')}{th('sentOn', 'Last contact')}{th('nextFollowUp', 'Next follow-up')}<th>Deal value (you)</th></tr></thead><tbody>
        {rows.slice(0, 400).map((l) => (
          <tr key={l.id}>
            <td><b>{l.name}</b>{convos.some((c) => c.leadId === l.id) && <> <button type="button" className="sl-btn" style={{ minHeight: 24, padding: '0 6px' }} onClick={() => open(l.id)}>chat</button></>}</td>
            <td>{l.category}</td><td>{l.area}</td>
            <td className="sl-small">{isMob(l.phone) ? `+91 ${mob10(l.phone)}` : l.phone}{l.email && <><br />{l.email}</>}</td>
            <td><b className={`t-${tierOf(l)}`}>{l.score ?? '—'}</b></td>
            <td><select className="sl-input" value={l.stage} onChange={(e) => patchLead(l, stagePatch(l, e.target.value), `${l.name}: ${e.target.value}`)}>{STAGES.map((s) => <option key={s}>{s}</option>)}</select></td>
            <td>{fmtD(l.lastContact || l.sentOn)}</td><td>{fmtD(l.nextFollowUp)}</td>
            <td>{l.stage === 'Won' ? <input className="sl-input" style={{ width: 120 }} defaultValue={l.dealValue || ''} placeholder="₹ you enter" inputMode="numeric" onBlur={(e) => patchLead(l, { dealValue: e.target.value }, 'Deal value saved')} /> : <span className="sl-small sl-muted">when Won</span>}</td>
          </tr>
        ))}
        {!rows.length && <tr><td colSpan={9}>No businesses match.</td></tr>}
      </tbody></table></div>
      <details className="sl-panel"><summary><b>Add a business you found yourself</b></summary>
        <form className="sl-form" onSubmit={(e) => { e.preventDefault(); if (!add.name.trim()) return; api.salesAddLead(add).then(() => { toast.success(`${add.name} added.`); setAdd({ name: '', category: 'Other', area: '', phone: '', email: '' }); reload(); }).catch((err) => toast.error(err.message)); }}>
          <label>Business name<input className="sl-input" value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></label>
          <label>Type<select className="sl-input" value={add.category} onChange={(e) => setAdd({ ...add, category: e.target.value })}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Area<input className="sl-input" value={add.area} onChange={(e) => setAdd({ ...add, area: e.target.value })} /></label>
          <label>Mobile<input className="sl-input" value={add.phone} onChange={(e) => setAdd({ ...add, phone: onlyPhone(e.target.value) })} inputMode="numeric" maxLength={10} /></label>
          <label>Email<input className="sl-input" type="email" value={add.email} onChange={(e) => setAdd({ ...add, email: e.target.value })} /></label>
          <div className="sl-row"><button type="submit" className="sl-btn pri">Add</button></div>
        </form>
      </details>
      <details className="sl-panel"><summary><b>Import leads from the claude.ai command centre</b></summary>
        <div className="sl-small sl-muted">On the claude.ai page, open CRM and click "Export leads for admin". Paste what it copied here. Existing leads are left as they are.</div>
        <textarea className="sl-ta" rows={5} value={importText} onChange={(e) => setImportText(e.target.value)} placeholder='[{"id":"BL-001","name":"…"}, …]' />
        <div className="sl-row"><button type="button" className="sl-btn pri" disabled={!importText.trim()} onClick={doImport}>Import</button></div>
      </details>
    </>
  );
}

function Knowledge({ kb, reload }) {
  const [intro, setIntro] = useState(kb.intro);
  const [entries, setEntries] = useState(kb.entries || []);
  const save = () => api.salesSaveKnowledge({ intro, entries }).then((k) => { toast.success(`Saved as version ${k.version}`); reload(); }).catch((e) => toast.error(e.message));
  return (
    <div className="sl-panel">
      <div className="sl-rule">The Brand Support Agent answers only from this page. Never add prices, packages or discounts: the save is refused if you do.</div>
      <label className="sl-small sl-muted">Company introduction<textarea className="sl-ta" rows={4} value={intro} onChange={(e) => setIntro(e.target.value)} /></label>
      {entries.map((e, i) => (
        <div key={i} className="sl-form" style={{ borderTop: '1px solid var(--border-light)', paddingTop: 10 }}>
          <label className="sl-full">Question<input className="sl-input" value={e.q} onChange={(ev) => setEntries(entries.map((x, j) => (j === i ? { ...x, q: ev.target.value } : x)))} /></label>
          <label className="sl-full">Approved answer<textarea className="sl-ta" rows={2} value={e.a} onChange={(ev) => setEntries(entries.map((x, j) => (j === i ? { ...x, a: ev.target.value } : x)))} /></label>
          <div><button type="button" className="sl-btn" onClick={() => setEntries(entries.filter((_, j) => j !== i))}>Remove</button></div>
        </div>
      ))}
      <div className="sl-row">
        <button type="button" className="sl-btn" onClick={() => setEntries([...entries, { q: '', a: '' }])}>Add question</button>
        <button type="button" className="sl-btn pri" onClick={save}>Save knowledge base</button>
        <span className="sl-small sl-muted">{kb.version ? `Version ${kb.version} · saved ${fmtT(kb.updatedAt)}${kb.savedBy ? ` by ${kb.savedBy}` : ''}` : 'Showing the defaults (not saved yet)'}</span>
      </div>
    </div>
  );
}

function Analytics({ leads, convos }) {
  const inStages = (a) => leads.filter((l) => a.includes(l.stage));
  const contacted = leads.filter((l) => l.sentOn || [...OUT, ...DEAL, 'Won', 'Lost'].includes(l.stage));
  const replied = leads.filter((l) => [...DEAL, 'Won'].includes(l.stage) || (l.stage === 'Lost' && convos.some((c) => c.leadId === l.id)));
  const steps = [['Leads found', leads.length], ['Contacted', contacted.length], ['Replied', replied.length], ['Interested', inStages(['Interested', 'Meeting Scheduled', 'Proposal Sent', 'Negotiation', 'Won']).length], ['Meeting', inStages(['Meeting Scheduled', 'Proposal Sent', 'Negotiation', 'Won']).length], ['Won', inStages(['Won']).length]];
  const max = Math.max(1, leads.length);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const group = (f) => {
    const g = {};
    leads.forEach((l) => { const k = f(l); g[k] = g[k] || { n: 0, c: 0, r: 0, w: 0 }; g[k].n += 1; if (contacted.includes(l)) g[k].c += 1; if (replied.includes(l)) g[k].r += 1; if (l.stage === 'Won') g[k].w += 1; });
    return Object.entries(g).sort((a, b) => b[1].n - a[1].n);
  };
  const Table = ({ title, rows }) => (
    <div className="sl-panel"><h3>{title}</h3><div className="sl-table"><table style={{ minWidth: 0 }}><thead><tr><th /><th>Leads</th><th>Contacted</th><th>Replied</th><th>Reply rate</th><th>Won</th></tr></thead><tbody>
      {rows.map(([k, s]) => <tr key={k}><td><b>{k}</b></td><td>{s.n}</td><td>{s.c}</td><td>{s.r}</td><td>{pct(s.r, s.c)}</td><td>{s.w}</td></tr>)}
    </tbody></table></div></div>
  );
  return (
    <>
      <div className="sl-panel"><h3>Funnel</h3>
        <div className="sl-bars">{steps.map(([k, n], i) => <div key={k} className="sl-bar"><span>{k}</span><i style={{ width: `${(n / max) * 100}%` }} /><span>{n}{i > 0 && <span className="sl-small sl-muted"> ({pct(n, steps[i - 1][1])})</span>}</span></div>)}</div>
        {!contacted.length && <div className="sl-small sl-muted">Conversion rates appear once messages are sent.</div>}
      </div>
      <div className="sl-grid2">
        <Table title="By category" rows={group((l) => l.category || 'Other')} />
        <Table title="By channel" rows={group((l) => ({ whatsapp: 'WhatsApp', email: 'Email', call: 'Call', research: 'No contact' })[chOf(l)])} />
      </div>
    </>
  );
}
