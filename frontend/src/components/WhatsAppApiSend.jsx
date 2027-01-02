import React, { useCallback, useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import { api } from '../services/api';
import { toast } from './Feedback';

/* Riders → Send on WhatsApp: the official WhatsApp Business API (Meta). Sends an approved message template to
   riders' WhatsApp numbers. The server sends a few at a time in the background and keeps to the daily limit Meta
   gives the account (250 people a day at first), so a big send finishes over several days. */

const STATUSES = [
  ['PENDING', 'Pending'],
  ['UNDER_REVIEW', 'Under review'],
  ['APPROVED', 'Approved'],
  ['ACTIVE', 'Active'],
  ['SUSPENDED', 'Suspended'],
  ['INACTIVE', 'Inactive'],
  ['REJECTED', 'Rejected'],
];
const DEFAULT_STATUSES = STATUSES.map(([v]) => v).filter((v) => v !== 'REJECTED');
const PRICE_INR = 0.86; // Meta's India marketing rate per delivered message (before 18% GST); changes quarterly
const section = { marginTop: 16, paddingTop: 14, borderTop: '1px solid #E2E8F0' };
const heading = { fontSize: '0.86rem', fontWeight: 700, color: '#0F172A', marginBottom: 8 };
const row = { display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' };

function Stat({ label, value, tone }) {
  return (
    <div style={{ flex: '1 1 90px', padding: '8px 10px', borderRadius: 8, background: '#F8FAFC' }}>
      <div style={{ fontSize: '1.1rem', fontWeight: 700, color: tone || '#0F172A' }}>{value}</div>
      <div style={{ fontSize: '0.74rem', color: '#64748B' }}>{label}</div>
    </div>
  );
}

export default function WhatsAppApiSend({ onClose }) {
  const [st, setSt] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [testing, setTesting] = useState(false);
  const [statuses, setStatuses] = useState(DEFAULT_STATUSES);
  const [count, setCount] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(
    () =>
      api
        .getWhatsappApi()
        .then((s) => {
          setSt(s);
          setForm((f) => f || { template_name: s.template_name, language: s.language, name_param: s.name_param, daily_limit: s.daily_limit });
        })
        .catch((err) => setError(err.message)),
    []
  );

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10000); // progress while the window is open
    return () => clearInterval(t);
  }, [refresh]);

  const ready = st?.configured && st?.template_name;
  useEffect(() => {
    setCount(null);
    setConfirming(false);
    if (!ready || !statuses.length) return undefined;
    let live = true;
    api
      .whatsappApiBroadcast({ preview: true, statuses })
      .then((r) => live && setCount(r.recipients))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [statuses, ready, st?.queued, st?.template_name]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const s = await api.saveWhatsappApi({ ...form, daily_limit: Number(form.daily_limit) });
      setSt(s);
      toast.success('WhatsApp template settings saved.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setError('');
    try {
      await api.whatsappApiTest({ phone: testPhone });
      toast.success('Test sent. Check that phone\'s WhatsApp.');
    } catch (err) {
      setError(err.message);
    } finally {
      setTesting(false);
    }
  };

  const act = async (fn, done) => {
    setBusy(true);
    setError('');
    try {
      const r = await fn();
      if (done) toast.success(done(r));
      await refresh();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  const queue = () =>
    act(
      () => api.whatsappApiBroadcast({ statuses }),
      (r) => `${r.queued} WhatsApp messages queued. They go out in the background.`
    );

  const dirty =
    form && st && (form.template_name !== st.template_name || form.language !== st.language || form.name_param !== st.name_param || Number(form.daily_limit) !== st.daily_limit);
  const cost = count ? Math.ceil(count * PRICE_INR * 1.18) : 0;
  const days = count && st ? Math.ceil(count / Math.max(1, st.daily_limit)) : 0;

  return (
    <div className="modal-overlay" onClick={busy ? undefined : onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div>
            <span className="modal-title">Send on WhatsApp</span>
            <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 2 }}>
              Official WhatsApp Business API: riders get your approved message on WhatsApp from the FlexRiders number.
            </div>
          </div>
          <button className="icon-btn-round" onClick={onClose} aria-label="Close" disabled={busy}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 20, maxHeight: '70vh', overflowY: 'auto' }}>
          {error ? <div className="impact-note impact-note-danger" style={{ marginBottom: 12 }}>{error}</div> : null}
          {!st ? (
            <div style={{ color: '#64748B' }}>Loading…</div>
          ) : (
            <>
              {!st.configured ? (
                <div className="impact-note" style={{ marginBottom: 4 }}>
                  <b>Not connected yet.</b> The server needs the WhatsApp access token and phone number ID from Meta
                  (WHATSAPP_API_TOKEN and WHATSAPP_PHONE_NUMBER_ID in the server&apos;s environment). You can fill in the
                  template below meanwhile.
                </div>
              ) : null}

              {st.paused_until ? (
                <div className="impact-note impact-note-danger" style={{ marginBottom: 12 }}>
                  <b>Sending is paused</b> until {new Date(st.paused_until).toLocaleTimeString()}: {st.last_error}
                  <div style={{ marginTop: 8 }}>
                    <button className="btn-secondary" disabled={busy} onClick={() => act(() => api.whatsappApiResume(), () => 'Sending resumed.')}>
                      I fixed it, resume now
                    </button>
                  </div>
                </div>
              ) : null}

              {st.configured ? (
                <>
                  <div style={heading}>Progress</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Stat label="Waiting to send" value={st.queued} />
                    <Stat label="Sent" value={st.sent} tone="#047857" />
                    <Stat label="Failed" value={st.failed} tone={st.failed ? '#B91C1C' : undefined} />
                    <Stat label={`Sent in last 24 h (limit ${st.daily_limit})`} value={st.sent_last_24h} />
                  </div>
                  {st.failure_reasons?.length ? (
                    <div style={{ marginTop: 8, fontSize: '0.78rem', color: '#64748B' }}>
                      Why some failed:{' '}
                      {st.failure_reasons.map((f) => `${f.reason} (${f.count})`).join(' · ')}
                    </div>
                  ) : null}
                  {st.queued ? (
                    <div style={{ marginTop: 8 }}>
                      <button className="btn-secondary" disabled={busy} onClick={() => act(() => api.whatsappApiCancel(), (r) => `Stopped: ${r.cancelled} messages won't be sent.`)}>
                        Stop sending ({st.queued} waiting)
                      </button>
                    </div>
                  ) : null}
                </>
              ) : null}

              <div style={st.configured ? section : undefined}>
                <div style={heading}>Message template</div>
                <p className="form-hint" style={{ margin: '0 0 8px' }}>
                  WhatsApp only allows messages Meta approved in advance. Copy the template&apos;s exact name and language from
                  WhatsApp Manager → Message templates.
                </p>
                {form ? (
                  <>
                    <div style={row}>
                      <div style={{ flex: '2 1 200px' }}>
                        <label className="form-label" style={{ display: 'block' }} htmlFor="wapi-name">Template name</label>
                        <input id="wapi-name" className="form-input" style={{ width: '100%' }} placeholder="community_invite" value={form.template_name} onChange={(e) => setForm({ ...form, template_name: e.target.value.trim() })} />
                      </div>
                      <div style={{ flex: '1 1 90px' }}>
                        <label className="form-label" style={{ display: 'block' }} htmlFor="wapi-lang">Language code</label>
                        <input id="wapi-lang" className="form-input" style={{ width: '100%' }} placeholder="en" value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value.trim() })} />
                      </div>
                      <div style={{ flex: '1 1 110px' }}>
                        <label className="form-label" style={{ display: 'block' }} htmlFor="wapi-limit">Daily limit</label>
                        <input id="wapi-limit" className="form-input" style={{ width: '100%' }} type="number" min={1} value={form.daily_limit} onChange={(e) => setForm({ ...form, daily_limit: e.target.value })} />
                      </div>
                    </div>
                    <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginTop: 10, fontSize: '0.84rem' }}>
                      <input type="checkbox" checked={form.name_param} onChange={(e) => setForm({ ...form, name_param: e.target.checked })} />
                      The template has {'{{1}}'} for the rider&apos;s first name
                    </label>
                    <p className="form-hint" style={{ margin: '6px 0 0' }}>
                      Daily limit: how many riders Meta lets you message a day. New accounts start at 250; raise it here when Meta
                      raises yours (WhatsApp Manager shows it).
                    </p>
                    <div style={{ marginTop: 10 }}>
                      <button className="btn-secondary" disabled={!dirty || saving} onClick={save}>
                        {saving ? 'Saving…' : 'Save template settings'}
                      </button>
                    </div>
                  </>
                ) : null}
              </div>

              {ready ? (
                <div style={section}>
                  <div style={heading}>Send a test to your own WhatsApp</div>
                  <div style={row}>
                    <div style={{ flex: '1 1 200px' }}>
                      <label className="form-label" style={{ display: 'block' }} htmlFor="wapi-test">Mobile number</label>
                      <input id="wapi-test" className="form-input" style={{ width: '100%' }} inputMode="tel" placeholder="98765 43210" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} />
                    </div>
                    <button className="btn-secondary" disabled={testing || !testPhone.trim()} onClick={test}>
                      {testing ? 'Sending…' : 'Send test'}
                    </button>
                  </div>
                </div>
              ) : null}

              {ready ? (
                <div style={section}>
                  <div style={heading}>Send to riders who are</div>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.84rem' }}>
                    {STATUSES.map(([value, label]) => (
                      <label key={value} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          checked={statuses.includes(value)}
                          onChange={(e) => setStatuses((l) => (e.target.checked ? [...l, value] : l.filter((x) => x !== value)))}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  <div style={{ marginTop: 10, fontSize: '0.85rem', color: '#0F766E', fontWeight: 600 }}>
                    {!statuses.length
                      ? 'Pick at least one status.'
                      : count === null
                        ? 'Counting riders…'
                        : count === 0
                          ? 'Every matching rider already has this message (or is waiting for it).'
                          : `${count} rider${count === 1 ? '' : 's'} will get it · about ₹${cost.toLocaleString('en-IN')} incl. GST · ${days > 1 ? `about ${days} days at your daily limit` : 'within a day'}`}
                  </div>
                  <p className="form-hint" style={{ margin: '6px 0 0' }}>
                    Riders already sent this template are skipped. Only message riders who agreed to hear from FlexRiders on
                    WhatsApp: many blocks or reports lower your number&apos;s quality and limits.
                  </p>
                  {confirming ? (
                    <div className="impact-note" style={{ marginTop: 10 }}>
                      This sends the template to {count} riders on WhatsApp, costs about ₹{cost.toLocaleString('en-IN')}, and
                      can&apos;t be taken back once sent. Press the button again to confirm.
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Close
          </button>
          {ready ? (
            <button className="btn-approve-all" disabled={!count || busy || dirty} onClick={() => (confirming ? queue() : setConfirming(true))} title={dirty ? 'Save the template settings first' : undefined}>
              <Send size={16} />
              {busy ? 'Working…' : confirming ? `Yes, send to ${count}` : `Send to ${count ?? '…'} rider${count === 1 ? '' : 's'}`}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
