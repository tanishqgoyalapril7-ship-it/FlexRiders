import React from 'react';
import { Bell, X } from 'lucide-react';

// Which dashboard page each kind of notification opens.
export const NOTIFICATION_VIEW = {
  ENQUIRY: 'enquiries',
  SUPPORT: 'support',
  REGISTRATION: 'join-requests',
  RIDER: 'riders',
  DOCUMENT: 'riders',
  PAYMENT: 'payments',
  CAMPAIGN: 'campaign-requests',
  BRAND: 'brands',
  OFFER: 'offers',
  SALES: 'sales',
};

const LABEL = {
  ENQUIRY: 'Website enquiry',
  SUPPORT: 'Support',
  REGISTRATION: 'New rider',
  RIDER: 'Rider',
  DOCUMENT: 'Documents',
  PAYMENT: 'Payment',
  CAMPAIGN: 'Campaign',
  BRAND: 'Brand',
  OFFER: 'Offer',
  SALES: 'Sales',
};

/** Big pop-up cards (top right) for new notifications. They stay until closed or opened. */
export default function NotificationPopups({ items, onOpen, onClose, onCloseAll }) {
  if (!items.length) return null;
  const shown = items.slice(0, 3);
  return (
    <div className="notif-popups" role="region" aria-label="New notifications" aria-live="polite">
      {shown.map((n) => (
        <div key={n.id} className={`notif-popup ${n.category === 'ENQUIRY' ? 'enquiry' : ''}`}>
          <div className="notif-popup-icon">
            <Bell size={18} />
          </div>
          <div className="notif-popup-body">
            <div className="notif-popup-kind">{LABEL[n.category] || 'Notification'}</div>
            <div className="notif-popup-title">{n.title}</div>
            <div className="notif-popup-msg">{n.message}</div>
            <div className="notif-popup-actions">
              <button className="btn-primary" onClick={() => onOpen(n)}>
                View
              </button>
              <button className="btn-secondary" onClick={() => onClose(n.id)}>
                Dismiss
              </button>
            </div>
          </div>
          <button className="notif-popup-x" onClick={() => onClose(n.id)} aria-label="Close">
            <X size={16} />
          </button>
        </div>
      ))}
      {items.length > 1 && (
        <button className="notif-popups-all" onClick={onCloseAll}>
          {items.length > 3 ? `+${items.length - 3} more · ` : ''}Dismiss all
        </button>
      )}
    </div>
  );
}
