import React, { useState } from 'react';
import { Search, Bell, LogOut, Menu, Volume2, VolumeX } from 'lucide-react';
import { allowSystemPopups, playChime, setSoundOn, soundOn, systemPopupPermission } from '../services/adminAlerts';
import { toast } from './Feedback';
import AlertsToggle from './AlertsToggle';
import CitySwitcher from './CitySwitcher';

export default function Topbar({
  onMenu,
  onSearch,
  searchValue,
  notifications = [],
  adminUser,
  onLogout,
  onViewAllNotifications,
  onOpenNotification,
}) {
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [sound, setSound] = useState(soundOn());
  const [popupPerm, setPopupPerm] = useState(systemPopupPermission());
  const allowPopups = () =>
    allowSystemPopups().then((p) => {
      setPopupPerm(p);
      if (p === 'granted') toast.success('Laptop pop-ups are on while the dashboard is open, even in another tab.');
      else if (p === 'denied') toast.error('Pop-ups are blocked. Allow notifications for this site in the browser settings.');
    });
  const toggleSound = () => {
    setSoundOn(!sound);
    setSound(!sound);
    if (!sound) playChime('notice', { force: true });
  };
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <header className="topbar">
      <button className="menu-btn" onClick={onMenu} aria-label="Open menu">
        <Menu size={20} />
      </button>
      {/* Global Search Bar */}
      <div className="search-container">
        <Search size={16} color="#94A3B8" />
        <input
          type="text"
          className="search-input"
          placeholder="Search riders, brands, campaigns..."
          value={searchValue}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>

      {/* Topbar Actions */}
      <div className="topbar-actions">
        <CitySwitcher />
        <AlertsToggle compact />

        {/* Notifications Icon with Dropdown */}
        <div style={{ position: 'relative' }}>
          <button
            className="icon-btn-round"
            onClick={() => setShowNotifDropdown(!showNotifDropdown)}
            title="Notifications"
          >
            <Bell size={18} />
            {unreadCount > 0 && <span className="notification-dot" />}
          </button>

          {showNotifDropdown && (
            <div
              style={{
                position: 'absolute',
                top: '46px',
                right: '0',
                width: 'min(320px, calc(100vw - 24px))',
                backgroundColor: '#ffffff',
                border: '1px solid #E2E8F0',
                borderRadius: '12px',
                boxShadow: '0 10px 25px -5px rgba(0,0,0,0.1)',
                padding: '16px',
                zIndex: 50,
              }}
            >
              <AlertsToggle />
              {popupPerm !== 'unsupported' && (
                <div className={`alerts-box ${popupPerm === 'granted' ? 'on' : ''}`}>
                  <div className="alerts-box-row">
                    <Bell size={16} />
                    <div style={{ flex: 1 }}>
                      <div className="alerts-box-title">{popupPerm === 'granted' ? 'Laptop pop-ups are on' : 'Laptop pop-ups'}</div>
                      <div className="alerts-box-sub">
                        {popupPerm === 'granted'
                          ? 'New notifications also pop up on your screen when you are in another tab or app.'
                          : popupPerm === 'denied'
                          ? 'Blocked. Click the lock icon by the address bar → Notifications → Allow.'
                          : 'Get a pop-up on your screen for new notifications, even while you are in another tab or app.'}
                      </div>
                    </div>
                  </div>
                  {popupPerm === 'default' && (
                    <button className="btn-primary alerts-box-btn" onClick={allowPopups}>
                      Allow pop-ups
                    </button>
                  )}
                </div>
              )}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '12px',
                }}
              >
                <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Recent Notifications</span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontSize: '0.75rem', color: '#2563EB', fontWeight: 600 }}>{unreadCount} unread</span>
                  <button
                    className="sound-toggle"
                    onClick={toggleSound}
                    title={sound ? 'Sound on: click to mute' : 'Sound off: click to turn on'}
                    aria-label={sound ? 'Mute notification sound' : 'Turn on notification sound'}
                  >
                    {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
                    <span>{sound ? 'Sound on' : 'Muted'}</span>
                  </button>
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '280px', overflowY: 'auto' }}>
                {notifications.length === 0 ? <div style={{ fontSize: '0.8rem', color: '#94A3B8' }}>No notifications.</div> : null}
                {notifications.slice(0, 5).map((n) => (
                  <button
                    type="button"
                    key={n.id}
                    className="notif-open"
                    title="Open"
                    onClick={() => {
                      setShowNotifDropdown(false);
                      onOpenNotification && onOpenNotification(n);
                    }}
                    style={{ fontSize: '0.8rem', padding: '6px 4px', borderBottom: '1px solid #F1F5F9' }}
                  >
                    <div style={{ fontWeight: 600, color: '#0F172A' }}>{n.title}</div>
                    <div style={{ color: '#64748B', fontSize: '0.74rem' }}>{n.message}</div>
                  </button>
                ))}
              </div>
              <button
                className="card-action-link"
                style={{ marginTop: 10, fontSize: '0.8rem' }}
                onClick={() => {
                  setShowNotifDropdown(false);
                  onViewAllNotifications && onViewAllNotifications();
                }}
              >
                View all notifications
              </button>
            </div>
          )}
        </div>

        {/* Admin Profile Pill */}
        <div className="user-profile-badge">
          <div className="user-avatar-circle">{(adminUser?.email || 'A').charAt(0).toUpperCase()}</div>
          <div className="user-info-text">
            <span className="user-name-text">{adminUser?.email || 'Admin'}</span>
            <span className="user-role-text">{(adminUser?.role || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}</span>
          </div>
        </div>
        <button className="icon-btn-round" onClick={onLogout} title="Log out" aria-label="Log out">
          <LogOut size={17} />
        </button>
      </div>
    </header>
  );
}
