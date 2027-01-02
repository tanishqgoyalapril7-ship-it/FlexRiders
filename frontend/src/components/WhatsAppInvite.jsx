import React, { useEffect, useMemo, useState } from 'react';
import { MessageCircle, X } from 'lucide-react';
import { api } from '../services/api';
import { onlyPhone } from '../phone';
import { toast } from './Feedback';

/* WhatsApp community invites. WhatsApp has no official way to add people to a normal group or community,
   so these buttons open WhatsApp with the invite message ready; the admin presses Send. The invite link and
   message are set in Settings. */

let configPromise = null;
/** The invite link and message (fetched once; Settings refreshes it after a save). */
export function loadWhatsappConfig(force = false) {
  if (force || !configPromise) {
    configPromise = api.getWhatsappCommunity().catch((err) => {
      configPromise = null;
      throw err;
    });
  }
  return configPromise;
}

const OPEN_IN_KEY = 'fr.whatsappOpenIn';
const openIn = () => localStorage.getItem(OPEN_IN_KEY) || 'app';

const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';
export const riderPhone = (rider) => {
  const p = onlyPhone(rider?.mobile_number);
  return /^[6-9]\d{9}$/.test(p) ? p : null;
};

export function inviteText(rider, config) {
  return (config.message || '').replaceAll('{name}', firstName(rider.full_name)).replaceAll('{link}', config.invite_link);
}

/** Opens the chat with the message ready: in the WhatsApp app, or in one reused WhatsApp Web tab. */
function openChat(phone, text) {
  const q = `phone=91${phone}&text=${encodeURIComponent(text)}`;
  if (openIn() === 'web') window.open(`https://web.whatsapp.com/send?${q}`, 'flexriders-whatsapp');
  else window.location.href = `whatsapp://send?${q}`;
}

/** Opens WhatsApp for one rider and records the invite. Returns the time it was recorded, or null. */
async function invite(rider, config) {
  const phone = riderPhone(rider);
  if (!phone) {
    toast.error(`${rider.full_name} has no valid mobile number.`);
    return null;
  }
  openChat(phone, inviteText(rider, config));
  try {
    const res = await api.markWhatsappInvited(rider.id);
    return res.whatsapp_invited_at;
  } catch (err) {
    toast.error(err.message);
    return null;
  }
}

export const invitedLabel = (at) => (at ? `Invited ${new Date(at).toLocaleDateString()}` : null);

/** One rider: the WhatsApp button in the rider list and in the rider details. */
export function WhatsAppInviteButton({ rider, onInvited, compact = false, style }) {
  const [busy, setBusy] = useState(false);
  if (rider.archived_at) return null;
  const click = async () => {
    setBusy(true);
    try {
      const config = await loadWhatsappConfig();
      if (!config.invite_link) {
        toast.error('Add the WhatsApp community invite link in Settings first.');
        return;
      }
      const at = await invite(rider, config);
      if (at) onInvited?.(rider.id, at);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };
  const title = rider.whatsapp_invited_at
    ? `${invitedLabel(rider.whatsapp_invited_at)}. Send the WhatsApp community invite again`
    : 'Send the WhatsApp community invite';
  return (
    <button
      type="button"
      className="btn-sm-whatsapp"
      onClick={click}
      disabled={busy || !riderPhone(rider)}
      title={riderPhone(rider) ? title : 'No valid mobile number'}
      aria-label={`WhatsApp invite for ${rider.full_name}`}
      style={style}
    >
      <MessageCircle size={13} />
      {compact ? null : <span>{rider.whatsapp_invited_at ? 'Invite again' : 'WhatsApp invite'}</span>}
    </button>
  );
}

const ELIGIBLE = ['APPROVED', 'ACTIVE'];

/** Many riders: pick who to invite, then open their chats one after another (one click each). */
export function WhatsAppBulkInvite({ riders, onClose, onInvited }) {
  const [config, setConfig] = useState(null);
  const [error, setError] = useState('');
  const [statuses, setStatuses] = useState(ELIGIBLE);
  const [notInvitedOnly, setNotInvitedOnly] = useState(true);
  const [picked, setPicked] = useState(null); // Set of rider ids, filled from the filters on first render
  const [queue, setQueue] = useState(null); // riders to go through, once started
  const [pos, setPos] = useState(0);
  const [sent, setSent] = useState(0);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState(openIn());

  useEffect(() => {
    loadWhatsappConfig(true).then(setConfig).catch((err) => setError(err.message));
  }, []);

  const candidates = useMemo(
    () =>
      riders.filter(
        (r) => !r.archived_at && riderPhone(r) && statuses.includes(r.status) && (!notInvitedOnly || !r.whatsapp_invited_at)
      ),
    [riders, statuses, notInvitedOnly]
  );
  const selected = picked ?? new Set(candidates.map((r) => r.id));
  useEffect(() => setPicked(null), [statuses, notInvitedOnly]);

  const toggle = (id) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setPicked(next);
  };
  const chosen = candidates.filter((r) => selected.has(r.id));
  const current = queue?.[pos];

  const sendCurrent = async () => {
    setBusy(true);
    const at = await invite(current, config);
    setBusy(false);
    if (at) {
      setSent((n) => n + 1);
      onInvited?.(current.id, at);
    }
    setPos((p) => p + 1);
  };
  const chooseWhere = (value) => {
    localStorage.setItem(OPEN_IN_KEY, value);
    setWhere(value);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div>
            <span className="modal-title">WhatsApp community invites</span>
            <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 2 }}>
              WhatsApp opens with the message ready for each rider. Press Send there, then come back for the next one.
            </div>
          </div>
          <button className="icon-btn-round" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 20 }}>
          {error ? <div className="impact-note">{error}</div> : null}
          {!config && !error ? <div className="impact-loading">Loading…</div> : null}
          {config && !config.invite_link ? (
            <div className="impact-note">Add the WhatsApp community invite link in Settings first.</div>
          ) : null}

          {config?.invite_link && !queue ? (
            <>
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, fontSize: '0.84rem' }}>
                {['APPROVED', 'ACTIVE', 'PENDING'].map((st) => (
                  <label key={st} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={statuses.includes(st)}
                      onChange={(e) => setStatuses((l) => (e.target.checked ? [...l, st] : l.filter((x) => x !== st)))}
                    />
                    {st[0] + st.slice(1).toLowerCase()}
                  </label>
                ))}
                <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', marginLeft: 'auto' }}>
                  <input type="checkbox" checked={notInvitedOnly} onChange={(e) => setNotInvitedOnly(e.target.checked)} />
                  Not invited yet
                </label>
              </div>
              <div className="wa-list">
                {candidates.length === 0 ? (
                  <div style={{ padding: 16, color: '#94A3B8', textAlign: 'center' }}>No riders match.</div>
                ) : (
                  candidates.map((r) => (
                    <label key={r.id} className="wa-row">
                      <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} />
                      <span style={{ fontWeight: 600 }}>{r.full_name}</span>
                      <span style={{ color: '#94A3B8', fontSize: '0.76rem' }}>{r.rider_id}</span>
                      <span style={{ marginLeft: 'auto', color: '#64748B', fontSize: '0.76rem' }}>
                        {invitedLabel(r.whatsapp_invited_at) || r.status}
                      </span>
                    </label>
                  ))
                )}
              </div>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 12, fontSize: '0.8rem', color: '#475569' }}>
                Open chats in
                <label style={{ display: 'inline-flex', gap: 5 }}>
                  <input type="radio" name="wa-where" checked={where === 'app'} onChange={() => chooseWhere('app')} /> WhatsApp app
                </label>
                <label style={{ display: 'inline-flex', gap: 5 }}>
                  <input type="radio" name="wa-where" checked={where === 'web'} onChange={() => chooseWhere('web')} /> WhatsApp Web
                </label>
              </div>
              <div className="wa-preview">{chosen[0] ? inviteText(chosen[0], config) : inviteText({ full_name: 'Rider' }, config)}</div>
            </>
          ) : null}

          {queue ? (
            current ? (
              <div style={{ textAlign: 'center', padding: '12px 0' }}>
                <div style={{ fontSize: '0.8rem', color: '#64748B' }}>
                  {pos + 1} of {queue.length}
                </div>
                <div style={{ fontSize: '1.1rem', fontWeight: 700, margin: '6px 0 2px' }}>{current.full_name}</div>
                <div style={{ fontSize: '0.8rem', color: '#94A3B8', marginBottom: 14 }}>
                  {current.rider_id} · {riderPhone(current)}
                  {current.whatsapp_invited_at ? ` · ${invitedLabel(current.whatsapp_invited_at)}` : ''}
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
                  <button className="btn-secondary" onClick={() => setPos((p) => p + 1)} disabled={busy}>
                    Skip
                  </button>
                  <button className="btn-whatsapp" onClick={sendCurrent} disabled={busy}>
                    <MessageCircle size={16} /> Open WhatsApp for {current.full_name.split(' ')[0]}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '18px 0' }}>
                <div style={{ fontWeight: 700, fontSize: '1rem' }}>Done</div>
                <div style={{ color: '#64748B', fontSize: '0.85rem', marginTop: 4 }}>
                  WhatsApp was opened for {sent} of {queue.length} rider{queue.length === 1 ? '' : 's'}.
                </div>
              </div>
            )
          ) : null}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose}>
            {queue && !current ? 'Close' : 'Cancel'}
          </button>
          {config?.invite_link && !queue ? (
            <button className="btn-whatsapp" disabled={!chosen.length} onClick={() => (setQueue(chosen), setPos(0), setSent(0))}>
              <MessageCircle size={16} /> Start ({chosen.length})
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Settings → WhatsApp community: the invite link and message (super admins edit; others see them). */
export function WhatsAppSettingsCard({ canEdit }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    loadWhatsappConfig(true).then(setForm).catch((err) => toast.error(err.message));
  }, []);
  if (!form) return null;
  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.saveWhatsappCommunity({ invite_link: form.invite_link, message: form.message });
      setForm(saved);
      loadWhatsappConfig(true).catch(() => {});
      toast.success('WhatsApp invite settings saved.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <div className="card-header-bar">
        <span className="card-title-text">WhatsApp Community Invite</span>
      </div>
      <p className="form-hint" style={{ marginTop: 0 }}>
        Used by the WhatsApp invite buttons on the Riders page. In WhatsApp: open the community&apos;s Announcements group →
        Invite via link → Copy link. In the message, {'{name}'} becomes the rider&apos;s first name and {'{link}'} the invite link.
      </p>
      <label className="form-label" htmlFor="wa-link">Invite link</label>
      <input
        id="wa-link"
        className="form-input"
        placeholder="https://chat.whatsapp.com/…"
        value={form.invite_link}
        disabled={!canEdit}
        onChange={(e) => setForm({ ...form, invite_link: e.target.value })}
      />
      <label className="form-label" htmlFor="wa-msg" style={{ marginTop: 12, display: 'block' }}>Message</label>
      <textarea
        id="wa-msg"
        className="form-input"
        rows={3}
        maxLength={600}
        value={form.message}
        disabled={!canEdit}
        onChange={(e) => setForm({ ...form, message: e.target.value })}
      />
      {canEdit ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
          <button className="btn-primary" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          {form.message !== form.default_message ? (
            <button className="btn-secondary" onClick={() => setForm({ ...form, message: form.default_message })} disabled={saving}>
              Use default message
            </button>
          ) : null}
        </div>
      ) : (
        <div className="impact-note" style={{ marginTop: 10 }}>Only a super admin can change these.</div>
      )}
    </div>
  );
}
