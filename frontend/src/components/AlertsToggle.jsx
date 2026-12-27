import React, { useEffect, useState } from 'react';
import { BellRing, BellOff } from 'lucide-react';
import { alertStatus, disableAlerts, enableAlerts, sendTestAlert } from '../services/adminAlerts';
import { toast } from './Feedback';

const HELP = {
  blocked: 'Notifications are blocked for this site. Allow them in the browser settings (the lock icon by the address).',
  'server-off': 'Alerts are not set up on the server yet.',
  'ios-home-screen': 'On iPhone: tap Share → "Add to Home Screen", open FlexRiders Admin from there, then turn alerts on.',
  unsupported: "This browser can't show alerts. Use Chrome on Android or a laptop.",
};

// "Alerts on this device" switch for the bell menu (full) and a short call-out in the top bar (compact,
// shown only while alerts are off on this device).
export default function AlertsToggle({ compact = false, onStatus }) {
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = () =>
    alertStatus()
      .then((s) => {
        setStatus(s);
        onStatus && onStatus(s);
      })
      .catch(() => setStatus('unsupported'));

  useEffect(() => {
    refresh();
  }, []);

  const turnOn = async () => {
    setBusy(true);
    try {
      await enableAlerts();
      await sendTestAlert().catch(() => {});
      toast.success('Alerts are on for this device. A test alert was sent.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const turnOff = async () => {
    setBusy(true);
    try {
      await disableAlerts();
      toast.success('Alerts are off for this device.');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  if (status === null) return null;
  if (['server-off', 'unsupported', 'ios-home-screen'].includes(status)) return null; // Phone alerts not set up

  if (compact) {
    if (status !== 'off') return null;
    return (
      <button className="alerts-callout" onClick={turnOn} disabled={busy} title="Get a phone/laptop alert for every new website enquiry">
        <BellRing size={15} />
        <span>{busy ? 'Turning on…' : 'Turn on enquiry alerts'}</span>
      </button>
    );
  }

  const on = status === 'on';
  return (
    <div className={`alerts-box ${on ? 'on' : ''}`}>
      <div className="alerts-box-row">
        {on ? <BellRing size={16} /> : <BellOff size={16} />}
        <div style={{ flex: 1 }}>
          <div className="alerts-box-title">{on ? 'Alerts on for this device' : 'Enquiry alerts on this device'}</div>
          <div className="alerts-box-sub">
            {on ? 'New website enquiries and chats pop up here, even with the dashboard closed.' : HELP[status] || 'Get a pop-up for every new website enquiry or chat, even with the dashboard closed.'}
          </div>
        </div>
      </div>
      {status === 'off' && (
        <button className="btn-primary alerts-box-btn" onClick={turnOn} disabled={busy}>
          {busy ? 'Turning on…' : 'Turn on alerts'}
        </button>
      )}
      {on && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            className="btn-secondary alerts-box-btn"
            disabled={busy}
            onClick={() => sendTestAlert().then(() => toast.success('Test alert sent.')).catch((e) => toast.error(e.message))}
          >
            Send test
          </button>
          <button className="btn-secondary alerts-box-btn" onClick={turnOff} disabled={busy}>
            Turn off
          </button>
        </div>
      )}
    </div>
  );
}
