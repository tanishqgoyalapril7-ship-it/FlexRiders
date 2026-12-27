// Alerts for new website enquiries and chat messages.
// - Push: this phone or laptop gets a system notification from the server even when the dashboard is
//   closed (service worker at <base>/sw.js). iPhone/iPad: only after "Add to Home Screen" (iOS 16.4+).
// - While the dashboard is open: a short chime (playChime).
import { api } from './api';

const BASE = import.meta.env.BASE_URL || '/';

const b64ToBytes = (b64) => {
  const raw = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

const registration = async () => {
  const reg = await navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE });
  await navigator.serviceWorker.ready;
  return reg;
};

// 'on' | 'off' | 'blocked' | 'server-off' | 'ios-home-screen' | 'unsupported'
export async function alertStatus() {
  if (!pushSupported()) return isIOS() && !isStandalone() ? 'ios-home-screen' : 'unsupported';
  const config = await api.getPushConfig().catch(() => null);
  if (!config?.available) return 'server-off';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration(BASE);
  const sub = reg && (await reg.pushManager.getSubscription());
  if (sub && Notification.permission === 'granted') {
    api.pushSubscribe(sub.toJSON()).catch(() => {}); // Keeps the server copy fresh (and tied to this admin)
    return 'on';
  }
  return 'off';
}

export async function enableAlerts() {
  const config = await api.getPushConfig();
  if (!config?.available) throw new Error("Alerts aren't set up on the server yet.");
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings, then try again.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  const key = b64ToBytes(config.public_key);
  if (sub) {
    const current = sub.options?.applicationServerKey && new Uint8Array(sub.options.applicationServerKey);
    if (current && current.join() !== key.join()) {
      await sub.unsubscribe();
      sub = null;
    }
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api.pushSubscribe(sub.toJSON());
}

export async function disableAlerts() {
  const reg = await navigator.serviceWorker.getRegistration(BASE);
  const sub = reg && (await reg.pushManager.getSubscription());
  if (!sub) return;
  await api.pushUnsubscribe(sub.endpoint).catch(() => {});
  await sub.unsubscribe();
}

export const sendTestAlert = () => api.pushTest();

// Clicking an alert while the dashboard is already open: the service worker asks this page to navigate.
export function onAlertClick(handler) {
  if (!('serviceWorker' in navigator)) return () => {};
  const listener = (event) => event.data?.type === 'open-url' && handler(event.data.url);
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}

// Sounds while the dashboard is open. Browsers block sound until the page has been clicked or a key
// pressed once, so a chime asked for before that plays on the first click/key instead of being lost.
let audio;
let pending = null;
const SOUND_KEY = 'fr_admin_sound';
const TONES = {
  enquiry: [784, 988, 1319], // Rising three notes: a website enquiry or chat
  notice: [880, 1320], // Two notes: any other notification
};

export const soundOn = () => localStorage.getItem(SOUND_KEY) !== 'off';
export const setSoundOn = (on) => localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');

const context = () => {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  return audio;
};

const play = (kind) => {
  const ctx = context();
  const t = ctx.currentTime + 0.02;
  (TONES[kind] || TONES.notice).forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const at = t + i * 0.15;
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.5);
  });
};

export function playChime(kind = 'notice', { force = false } = {}) {
  if (!force && !soundOn()) return;
  try {
    const ctx = context();
    if (ctx.state === 'running') {
      play(kind);
      setTimeout(() => play(kind), 750); // Twice, so it's hard to miss
      return;
    }
    pending = kind === 'enquiry' || pending === 'enquiry' ? 'enquiry' : kind;
    ctx.resume().then(() => {
      if (ctx.state === 'running' && pending) {
        const k = pending;
        pending = null;
        play(k);
        setTimeout(() => play(k), 750);
      }
    }).catch(() => {});
  } catch (e) {
    // No sound available; the bell, toast and tab title still show it.
  }
}

export function unlockChimeOnFirstClick() {
  const unlock = () => {
    try {
      context().resume().then(() => {
        if (pending) {
          const k = pending;
          pending = null;
          play(k);
          setTimeout(() => play(k), 750);
        }
      });
    } catch (e) {
      /* ignore */
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

// Laptop pop-ups while the dashboard is open in another tab or behind another app (the browser's own
// notifications; no server setup needed). Allowed once from the bell menu.
export const systemPopupsSupported = () => typeof window !== 'undefined' && 'Notification' in window;
export const systemPopupPermission = () => (systemPopupsSupported() ? Notification.permission : 'unsupported');
export const allowSystemPopups = () => (systemPopupsSupported() ? Notification.requestPermission() : Promise.resolve('unsupported'));

export function showSystemPopup(n, onClick) {
  if (!systemPopupsSupported() || Notification.permission !== 'granted') return;
  try {
    const popup = new Notification(n.title || 'FlexRiders', {
      body: n.message || '',
      tag: `fr-${n.id}`,
      icon: `${BASE}app-icon-192.png`,
      requireInteraction: n.category === 'ENQUIRY',
    });
    popup.onclick = () => {
      window.focus();
      popup.close();
      onClick && onClick();
    };
  } catch (e) {
    // Some mobile browsers only allow this from a service worker; the in-page card still shows.
  }
}
