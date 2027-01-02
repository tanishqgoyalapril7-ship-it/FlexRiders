import React, { useEffect, useState } from 'react';
import { Megaphone, X } from 'lucide-react';
import { api } from '../services/api';
import { toast } from './Feedback';
import { loadWhatsappConfig } from './WhatsAppInvite';

/* Riders → Send to all riders: one in-app notification to every rider (Notifications tab of the app).
   Opens with the WhatsApp community invite ready; any announcement works. */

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
const DEFAULT_TITLE = 'Join the FlexRiders WhatsApp community';

export default function AnnounceRiders({ onClose }) {
  const [title, setTitle] = useState(DEFAULT_TITLE);
  const [message, setMessage] = useState('');
  const [statuses, setStatuses] = useState(DEFAULT_STATUSES);
  const [count, setCount] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [noLink, setNoLink] = useState(false);

  // Start from the WhatsApp invite set in Settings ({name} stays: the server fills in each rider's first name).
  useEffect(() => {
    loadWhatsappConfig(true)
      .then((c) => {
        setNoLink(!c.invite_link);
        setMessage(c.invite_link ? (c.message || '').replaceAll('{link}', c.invite_link) : '');
      })
      .catch(() => {});
  }, []);

  // How many riders it would reach.
  useEffect(() => {
    setCount(null);
    setConfirming(false);
    if (!statuses.length) return;
    let live = true;
    api
      .announceRiders({ preview: true, statuses })
      .then((r) => live && setCount(r.recipients))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
  }, [statuses]);

  const send = async () => {
    setSending(true);
    setError('');
    try {
      const r = await api.announceRiders({ title, message, statuses });
      toast.success(`Sent to ${r.sent} rider${r.sent === 1 ? '' : 's'}. They'll see it in the app's Notifications.`);
      onClose();
    } catch (err) {
      setError(err.message);
      setSending(false);
      setConfirming(false);
    }
  };

  const ready = title.trim() && message.trim() && count > 0;
  return (
    <div className="modal-overlay" onClick={sending ? undefined : onClose}>
      <div className="modal-dialog" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <div>
            <span className="modal-title">Send to all riders</span>
            <div style={{ fontSize: '0.78rem', color: '#64748B', marginTop: 2 }}>
              Every chosen rider gets this in the FlexRiders app under Notifications.
            </div>
          </div>
          <button className="icon-btn-round" onClick={onClose} aria-label="Close" disabled={sending}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 20 }}>
          {error ? <div className="impact-note" style={{ marginBottom: 12 }}>{error}</div> : null}
          <label className="form-label" htmlFor="ann-title">Title</label>
          <input id="ann-title" className="form-input" maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
          <label className="form-label" htmlFor="ann-msg" style={{ marginTop: 12, display: 'block' }}>Message</label>
          <textarea id="ann-msg" className="form-input" rows={4} maxLength={600} value={message} onChange={(e) => setMessage(e.target.value)} />
          {noLink && !message ? (
            <p className="form-hint" style={{ margin: '6px 0 0', color: '#B45309' }}>
              No WhatsApp community link is saved yet. Add it in Settings, or type your own message.
            </p>
          ) : null}
          <p className="form-hint" style={{ margin: '6px 0 0' }}>
            {'{name}'} becomes each rider&apos;s first name. In the next app version a link in the message can be tapped;
            riders on the current version see it as text.
          </p>

          <div style={{ marginTop: 14, fontSize: '0.82rem', fontWeight: 600, color: '#334155' }}>Send to riders who are</div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 6, fontSize: '0.84rem' }}>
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
            {!statuses.length ? 'Pick at least one status.' : count === null ? 'Counting riders…' : `${count} rider${count === 1 ? '' : 's'} will get it.`}
          </div>
          {confirming ? (
            <div className="impact-note" style={{ marginTop: 12 }}>
              This sends the message to {count} riders right away and can&apos;t be taken back. Press Send again to confirm.
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose} disabled={sending}>
            Cancel
          </button>
          <button className="btn-approve-all" disabled={!ready || sending} onClick={() => (confirming ? send() : setConfirming(true))}>
            <Megaphone size={16} />
            {sending ? 'Sending…' : confirming ? `Yes, send to ${count}` : `Send to ${count ?? '…'} riders`}
          </button>
        </div>
      </div>
    </div>
  );
}
