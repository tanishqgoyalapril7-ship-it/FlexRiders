import logoDark from '../assets/fr-mark-dark.png';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ArrowLeft, CalendarDays, Camera, Hash, IndianRupee, LifeBuoy, LogOut, MapPin, Send, Ticket, Users } from 'lucide-react';
import { subscribeSignals } from '../services/realtime';
import { phoneOrEmail } from '../phone';

/** Brand web portal (/brand, /brand/campaign/<id>): the brand app's campaign view in the browser, so a brand
 *  on an iPhone (or a computer) sees its campaigns, riders, approved photos and rider routes. It uses the same
 *  brand (customer) API and login as the Android app, and its own login, separate from the admin dashboard. */

const API = '/api/v1';
const TOKEN_KEY = 'fr_brand_token';
const TILE_URL = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
// Clean, light base map for the per-rider activity cards (like a fitness app's activity map).
const CARD_TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const CARD_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';
const ACTIVITY_ORANGE = '#FC4C02';
const ROUTE_COLORS = ['#2563EB', '#16A34A', '#DC2626', '#9333EA', '#EA580C', '#0891B2', '#DB2777', '#65A30D'];
const STATUS_TONE = { LIVE: 'pub-pill-live', APPROVED: 'pub-pill-open', REQUESTED: 'bp-pill-wait', CHANGES_REQUESTED: 'bp-pill-wait' };

const readToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
};
const saveToken = (token) => {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Private browsing: the login lasts for this page only.
  }
};

class SignedOut extends Error {}

async function brandGet(path, token) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401 || res.status === 403) throw new SignedOut('Please log in again.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong. Please try again.');
  return data;
}

async function brandPost(path, token, body) {
  const res = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.status === 401 || res.status === 403) throw new SignedOut('Please log in again.');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Something went wrong. Please try again.');
  return data;
}

const fmtDate = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '');
const inr = (n) => (n == null ? '–' : `₹${Number(n).toLocaleString('en-IN')}`);
const go = (path) => {
  window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

export default function BrandPortal() {
  const [token, setToken] = useState(readToken);
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const logout = useCallback(() => {
    saveToken('');
    setToken('');
  }, []);
  const campaignId = Number((path.match(/^\/brand\/campaign\/(\d+)/) || [])[1]) || null;
  const vouchers = /^\/brand\/vouchers\/?$/.test(path);
  const support = /^\/brand\/support\/?$/.test(path);

  return (
    <div className="pub-page">
      <header className="pub-top">
        <img className="pub-logo-img" src={logoDark} alt="FlexRiders" />
        <span className="pub-brandline">FlexRiders · Brand</span>
        {token ? (
          <button className="bp-link bp-logout" onClick={logout}>
            <LogOut size={15} /> Log out
          </button>
        ) : null}
      </header>
      {!token ? (
        <Login
          onLoggedIn={(t) => {
            saveToken(t);
            setToken(t);
          }}
        />
      ) : support ? (
        <SupportPage token={token} onSignedOut={logout} />
      ) : vouchers ? (
        <VouchersView token={token} onSignedOut={logout} />
      ) : campaignId ? (
        <CampaignView id={campaignId} token={token} onSignedOut={logout} />
      ) : (
        <CampaignList token={token} onSignedOut={logout} />
      )}
      <footer className="pub-footer">Powered by FlexRiders</footer>
    </div>
  );
}

function Login({ onLoggedIn }) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const id = identifier.trim();
    if (!id || !password) return setError('Enter your mobile number or email and your password.');
    setBusy(true);
    try {
      const isEmail = id.includes('@');
      const res = await fetch(`${API}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...(isEmail ? { email: id } : { phone: id.replace(/[\s+]/g, '') }), password, role_requested: 'CUSTOMER' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Invalid mobile / email or password.');
      if (data.role !== 'CUSTOMER') throw new Error('This is not a brand account. Riders use the FlexRiders app.');
      onLoggedIn(data.access_token);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="pub-card bp-login" onSubmit={submit}>
      <h1 className="pub-title">Brand login</h1>
      <p className="pub-muted">See your campaigns, the riders taking part, approved photos and rider routes, live.</p>
      <label className="bp-label">
        Mobile number or email
        <input className="bp-input" value={identifier} onChange={(e) => setIdentifier(phoneOrEmail(e.target.value))} autoComplete="username" placeholder="98765 43210 or name@company.com" />
      </label>
      <label className="bp-label">
        Password
        <input className="bp-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      </label>
      {error ? <p className="bp-error">{error}</p> : null}
      <button className="pub-cta bp-submit" type="submit" disabled={busy}>
        {busy ? 'Logging in…' : 'Log in'}
      </button>
      <p className="pub-muted">Use the same login as the FlexRiders brand app. New brand? Sign up in the FlexRiders app.</p>
    </form>
  );
}

/** Reloads when FlexRiders signals a change to this brand's campaigns (status, riders, photos). */
function useBrandSignals(token, onChange) {
  const handler = useRef(onChange);
  handler.current = onChange;
  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    brandGet('/customer/realtime', token)
      .then((config) => {
        if (!cancelled) stop = subscribeSignals(config, (payload) => handler.current(payload));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, [token]);
}

function CampaignList({ token, onSignedOut }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    brandGet('/customer/campaigns', token)
      .then(setRows)
      .catch((err) => (err instanceof SignedOut ? onSignedOut() : setError(err.message)));
  }, [token, onSignedOut]);
  useEffect(load, [load]);
  useBrandSignals(token, load);

  if (error) return <div className="pub-card pub-empty">{error}</div>;
  if (!rows) return <div className="pub-card pub-empty">Loading your campaigns…</div>;
  return (
    <main className="pub-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1 className="pub-title" style={{ flex: 1 }}>Your campaigns</h1>
        <button className="bp-link" onClick={() => go('/brand/vouchers')}>
          <Ticket size={15} /> Vouchers
        </button>
        <button className="bp-link" onClick={() => go('/brand/support')}>
          <LifeBuoy size={15} /> Help & Support
        </button>
      </div>
      {!rows.length ? <p className="pub-muted">No campaigns yet. Create one in the FlexRiders brand app.</p> : null}
      <div className="bp-list">
        {rows.map((c) => (
          <button key={c.id} className="bp-row" onClick={() => go(`/brand/campaign/${c.id}`)}>
            {c.image_url ? <img src={c.image_url} alt="" className="bp-thumb" /> : <span className="bp-thumb bp-thumb-empty">{(c.name || '?').charAt(0)}</span>}
            <span className="bp-row-main">
              <strong>{c.name}</strong>
              <span className="pub-muted bp-row-meta">
                {c.campaign_code} · {fmtDate(c.start_date)} – {fmtDate(c.end_date)}
              </span>
              <span className="pub-muted bp-row-meta">
                {c.joined_riders} / {c.required_riders} riders · {c.approved_photos} approved photos
              </span>
            </span>
            <span className={`pub-pill ${STATUS_TONE[c.brand_status] || ''}`}>{c.status_label}</span>
          </button>
        ))}
      </div>
    </main>
  );
}

function CampaignView({ id, token, onSignedOut }) {
  const [c, setC] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('overview');
  const [version, setVersion] = useState(0); // Bumped by realtime signals so the open tab reloads too
  const load = useCallback(() => {
    brandGet(`/customer/campaigns/${id}`, token)
      .then((d) => {
        setC(d);
        document.title = `${d.name} · FlexRiders`;
      })
      .catch((err) => (err instanceof SignedOut ? onSignedOut() : setError(err.message)));
  }, [id, token, onSignedOut]);
  useEffect(load, [load]);
  useBrandSignals(token, (payload) => {
    if (!payload.campaign_id || Number(payload.campaign_id) === id) {
      load();
      setVersion((v) => v + 1);
    }
  });

  if (error) {
    return (
      <div className="pub-card pub-empty">
        <h1>Campaign not available</h1>
        <p>{error}</p>
        <button className="bp-link" onClick={() => go('/brand')}>
          <ArrowLeft size={15} /> All campaigns
        </button>
      </div>
    );
  }
  if (!c) return <div className="pub-card pub-empty">Loading campaign…</div>;
  const facts = [
    [Hash, 'Campaign ID', c.campaign_code],
    [Users, 'Riders', `${c.joined_riders} / ${c.required_riders}`],
    [CalendarDays, 'Campaign dates', `${fmtDate(c.start_date)} – ${fmtDate(c.end_date)}`],
    c.location_area ? [MapPin, 'Location / area', c.location_area] : null,
    [Camera, 'Approved photos', String(c.approved_photos)],
    c.daily_rate ? [IndianRupee, 'Rider payout', `${inr(c.daily_rate)} / day`] : null,
  ].filter(Boolean);

  return (
    <main className="pub-card">
      <button className="bp-link" onClick={() => go('/brand')}>
        <ArrowLeft size={15} /> All campaigns
      </button>
      {c.image_url ? <img className="pub-banner bp-banner" src={c.image_url} alt="" /> : null}
      <div className="pub-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="pub-brand-name">{c.brand_name}</div>
          <h1 className="pub-title">{c.name}</h1>
        </div>
        <span className={`pub-pill ${STATUS_TONE[c.brand_status] || ''}`}>{c.status_label}</span>
      </div>
      {c.admin_feedback && ['CHANGES_REQUESTED', 'REJECTED'].includes(c.brand_status) ? (
        <div className="bp-feedback">
          <strong>FlexRiders feedback</strong>
          <p>{c.admin_feedback}</p>
        </div>
      ) : null}

      <div className="bp-tabs" role="tablist">
        {[
          ['overview', 'Overview'],
          ['riders', 'Riders'],
          ['photos', 'Photos'],
          ['map', 'Map'],
        ].map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' ? (
        <>
          <div className="pub-facts">
            {facts.map(([Icon, label, value]) => (
              <div key={label} className="pub-fact">
                <Icon size={18} />
                <div>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              </div>
            ))}
          </div>
          {c.description ? <p className="pub-desc">{c.description}</p> : null}
          {c.contract_amount ? (
            <section className="pub-section">
              <h2>Payments</h2>
              <p className="pub-muted">
                Contract {inr(c.contract_amount)} · Paid {inr(c.total_paid)} · Remaining {inr(c.remaining_amount)}
              </p>
            </section>
          ) : null}
        </>
      ) : null}
      {tab === 'riders' ? <RidersTab id={id} token={token} version={version} onSignedOut={onSignedOut} /> : null}
      {tab === 'photos' ? <PhotosTab id={id} token={token} version={version} onSignedOut={onSignedOut} /> : null}
      {tab === 'map' ? <MapTab id={id} token={token} version={version} onSignedOut={onSignedOut} /> : null}
    </main>
  );
}

/** Loads `path` (again whenever `version` changes); handles sign-out and errors the same way for every tab. */
function useTabData(path, token, version, onSignedOut) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    brandGet(path, token)
      .then((d) => live && (setData(d), setError('')))
      .catch((err) => live && (err instanceof SignedOut ? onSignedOut() : setError(err.message)));
    return () => {
      live = false;
    };
  }, [path, token, version, onSignedOut]);
  return [data, error];
}

function RidersTab({ id, token, version, onSignedOut }) {
  const [data, error] = useTabData(`/customer/campaigns/${id}/riders`, token, version, onSignedOut);
  if (error) return <p className="bp-error">{error}</p>;
  if (!data) return <p className="pub-muted">Loading riders…</p>;
  if (!data.riders.length) return <p className="pub-muted">No riders have joined yet. Riders appear here as soon as they join.</p>;
  // FlexRiders sets per campaign what is shared here; columns that aren't shared are left out.
  const show = data.brand_view || {};
  const activity = show.brand_rider_activity !== false;
  const vehicle = show.brand_vehicle_type || show.brand_vehicle_number;
  return (
    <div className="bp-table-wrap">
      <table className="bp-table">
        <thead>
          <tr>
            <th>Rider</th>
            {vehicle ? <th>Vehicle</th> : null}
            {activity ? <th>Status</th> : null}
            <th>Joined</th>
            {activity ? <th>Approved days</th> : null}
            {activity ? <th>Approved photos</th> : null}
          </tr>
        </thead>
        <tbody>
          {data.riders.map((r) => (
            <tr key={r.assignment_id}>
              <td>
                <strong>{r.name}</strong>
                {r.rider_id ? <span className="pub-muted bp-row-meta">{r.rider_id}</span> : null}
              </td>
              {vehicle ? <td>{[r.vehicle_type, r.vehicle_number].filter(Boolean).join(' · ') || '—'}</td> : null}
              {activity ? <td>{r.status_label}</td> : null}
              <td>{fmtDate(r.joined_at)}</td>
              {activity ? <td>{r.approved_days}</td> : null}
              {activity ? <td>{r.approved_photos}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PhotosTab({ id, token, version, onSignedOut }) {
  const [days] = useTabData(`/customer/campaigns/${id}/photos`, token, version, onSignedOut);
  const [day, setDay] = useState(null);
  const chosen = day || (days && days.days.length ? days.days[0].date : null);
  const [photos, error] = useTabData(chosen ? `/customer/campaigns/${id}/photos?date=${chosen}` : `/customer/campaigns/${id}/photos`, token, version, onSignedOut);
  if (!days) return <p className="pub-muted">Loading photos…</p>;
  const shown = days.brand_view || {};
  if (shown.brand_photos === false && shown.brand_daily_report === false)
    return <p className="pub-muted">Photos aren't shared in the Brand Portal for this campaign. Contact FlexRiders for a report.</p>;
  if (!days.days.length) return <p className="pub-muted">Approved campaign photos appear here once riders' photos are reviewed by FlexRiders.</p>;
  return (
    <>
      <div className="bp-chips">
        {days.days.map((d) => (
          <button key={d.date} className={d.date === chosen ? 'active' : ''} onClick={() => setDay(d.date)}>
            {fmtDate(d.date)} · {d.approved_photos}
          </button>
        ))}
      </div>
      {error ? <p className="bp-error">{error}</p> : null}
      {shown.brand_photos === false ? (
        <p className="pub-muted">Approved photo counts per day are shown above. The photos themselves aren't shared for this campaign.</p>
      ) : photos && photos.photos ? (
        <div className="pub-photos">
          {photos.photos.map((p) => (
            <figure key={p.id}>
              <a href={p.photo_url} target="_blank" rel="noreferrer">
                <img src={p.photo_url} alt={`${p.rider_name || 'Rider'} · ${p.slot_label || ''}`} loading="lazy" />
              </a>
              <figcaption>
                {p.rider_name}
                {p.slot_label ? ` · ${p.slot_label}` : ''}
                {p.uploaded_at ? ` · ${fmtTime(p.uploaded_at)}` : ''}
                {p.location ? (
                  <>
                    {' · '}
                    <a href={`https://www.google.com/maps?q=${p.location.lat},${p.location.lng}`} target="_blank" rel="noreferrer">
                      Where taken
                    </a>
                  </>
                ) : null}
              </figcaption>
            </figure>
          ))}
        </div>
      ) : (
        <p className="pub-muted">Loading photos…</p>
      )}
    </>
  );
}

function MapTab({ id, token, version, onSignedOut }) {
  const [day, setDay] = useState(null);
  const [data, error] = useTabData(`/customer/campaigns/${id}/map${day ? `?date=${day}` : ''}`, token, version, onSignedOut);
  // Open on the latest day with recorded routes.
  useEffect(() => {
    if (!day && data && data.route_dates.length) setDay(data.route_dates[data.route_dates.length - 1]);
  }, [day, data]);
  if (error) return <p className="bp-error">{error}</p>;
  if (!data) return <p className="pub-muted">Loading map…</p>;
  const g = data.geo || {};
  if (data.brand_view && data.brand_view.brand_routes === false && !g.targeted)
    return <p className="pub-muted">Rider routes aren't shared in the Brand Portal for this campaign.</p>;
  if (!g.targeted && !data.route_dates.length) return <p className="pub-muted">Rider routes appear here once riders record them during the campaign.</p>;
  return (
    <>
      {data.route_dates.length ? (
        <div className="bp-chips">
          {[...data.route_dates].reverse().map((d) => (
            <button key={d} className={d === day ? 'active' : ''} onClick={() => setDay(d)}>
              {fmtDate(d)}
            </button>
          ))}
        </div>
      ) : (
        <p className="pub-muted">No rider routes recorded yet. The circle shows the campaign area.</p>
      )}
      <RoutesMap geo={g} routes={data.routes || []} />
      {data.routes && data.routes.length ? (
        <section className="pub-section">
          <h2>Rider activities · {fmtDate(day)}</h2>
          <div className="bp-activities">
            {data.routes.map((r, i) => (
              <ActivityCard key={`${r.rider_code || r.rider_name}-${i}`} route={r} day={day} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

const fmtDuration = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` : `${min}m`);

/** One rider's day, like a fitness app activity: who and when, the measured stats, and the route alone. */
function ActivityCard({ route: r, day }) {
  return (
    <article className="bp-activity">
      <header className="bp-activity-head">
        <span className="bp-avatar">{(r.rider_name || '?').charAt(0).toUpperCase()}</span>
        <div className="bp-activity-who">
          <strong>{r.rider_name}</strong>
          <span>
            {fmtDate(day)}
            {r.started_at ? ` · ${fmtTime(r.started_at)} – ${fmtTime(r.ended_at)}` : ''}
          </span>
        </div>
        {r.in_progress ? <span className="bp-live">● Today, in progress</span> : null}
      </header>
      {r.distance_km != null || r.approved_photos != null ? (
        <div className="bp-stats">
          {r.distance_km != null ? (
            <div>
              <span>Distance</span>
              <strong>{Number(r.distance_km).toFixed(1)} km</strong>
            </div>
          ) : null}
          {r.duration_min != null ? (
            <div>
              <span>Time on road</span>
              <strong>{fmtDuration(r.duration_min)}</strong>
            </div>
          ) : null}
          {r.approved_photos != null ? (
            <div>
              <span>Approved photos</span>
              <strong>{r.approved_photos}</strong>
            </div>
          ) : null}
        </div>
      ) : null}
      <ActivityMap points={r.points} />
    </article>
  );
}

/** Just this rider's route on a light map: orange line, green start, dark end. Not draggable, like a card. */
function ActivityMap({ points }) {
  const el = useRef(null);
  useEffect(() => {
    if (!points.length) return undefined;
    const map = L.map(el.current, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false });
    L.tileLayer(CARD_TILE_URL, { maxZoom: 19, attribution: CARD_ATTRIBUTION, subdomains: 'abcd' }).addTo(map);
    map.fitBounds(L.latLngBounds(points), { padding: [24, 24], maxZoom: 16 });
    L.polyline(points, { color: '#FFFFFF', weight: 7, opacity: 0.9 }).addTo(map); // Light edge so the line stands out
    L.polyline(points, { color: ACTIVITY_ORANGE, weight: 4 }).addTo(map);
    L.circleMarker(points[0], { radius: 6, color: '#FFFFFF', weight: 2, fillColor: '#16A34A', fillOpacity: 1 }).bindTooltip('Start').addTo(map);
    L.circleMarker(points[points.length - 1], { radius: 6, color: '#FFFFFF', weight: 2, fillColor: '#0F172A', fillOpacity: 1 }).bindTooltip('End').addTo(map);
    return () => map.remove();
  }, [points]);
  return <div ref={el} className="bp-activity-map" />;
}

/** Campaign area and each rider's route for the chosen day (start in green, end in red), like the brand app. */
function RoutesMap({ geo, routes }) {
  const el = useRef(null);
  useEffect(() => {
    const points = [...(geo.targeted ? [[geo.target_lat, geo.target_lng]] : []), ...routes.flatMap((r) => r.points)];
    if (!points.length) return undefined;
    const map = L.map(el.current, { scrollWheelZoom: false });
    L.tileLayer(TILE_URL, { maxZoom: 18, attribution: TILE_ATTRIBUTION }).addTo(map);
    let bounds = L.latLngBounds(points);
    if (geo.targeted) {
      const area = L.latLng(geo.target_lat, geo.target_lng).toBounds(geo.current_radius_km * 2000);
      bounds = routes.length ? bounds.extend(area) : area;
    }
    map.fitBounds(bounds, { padding: [20, 20] });
    if (geo.targeted) {
      L.circle([geo.target_lat, geo.target_lng], { radius: geo.current_radius_km * 1000, color: '#2563EB', weight: 2, fillOpacity: 0.08 })
        .bindTooltip(geo.target_label || 'Campaign area')
        .addTo(map);
    }
    routes.forEach((r, i) => {
      if (!r.points.length) return;
      L.polyline(r.points, { color: ROUTE_COLORS[i % ROUTE_COLORS.length], weight: 4 }).bindTooltip(r.rider_name || 'Rider').addTo(map);
      L.circleMarker(r.points[0], { radius: 7, color: '#FFFFFF', weight: 2, fillColor: '#16A34A', fillOpacity: 1 }).bindTooltip(`Start · ${r.rider_name}`).addTo(map);
      L.circleMarker(r.points[r.points.length - 1], { radius: 7, color: '#FFFFFF', weight: 2, fillColor: '#DC2626', fillOpacity: 1 })
        .bindTooltip(`End · ${r.rider_name}`)
        .addTo(map);
    });
    return () => map.remove();
  }, [geo, routes]);
  return <div ref={el} className="pub-map bp-map" />;
}


const VOUCHER_TONE = { ACTIVE: 'pub-pill-live', REDEEMED: 'pub-pill-open', EXPIRED: '', CANCELLED: '' };
const VOUCHER_LABEL = { ACTIVE: 'Active', REDEEMED: 'Redeemed', EXPIRED: 'Expired', CANCELLED: 'Cancelled' };
const fmtStamp = (iso) => (iso ? `${fmtDate(iso)}, ${fmtTime(iso)}` : '–');

/** Redeem Offer vouchers for this brand: customers who photographed its riders and were approved by
 *  FlexRiders. Outlet staff check a code here and mark it redeemed (once; the server enforces it). */
/** A private customer photo: fetched with the brand's login (the image URL alone shows nothing). */
function PrivateImage({ url, token, alt }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let objectUrl = '';
    let live = true;
    fetch(`${API}${url}`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob && live) {
          objectUrl = URL.createObjectURL(blob);
          setSrc(objectUrl);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token]);
  return src ? (
    <a href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={alt} />
    </a>
  ) : (
    <div style={{ aspectRatio: '1', background: '#EEF2F7', borderRadius: 8 }} />
  );
}

/** Customer photos of this brand's ads that FlexRiders approved (first name only, like riders' photos). */
function CustomerPhotos({ token, onSignedOut, version }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    brandGet('/customer/vouchers/photos', token)
      .then(setData)
      .catch((err) => (err instanceof SignedOut ? onSignedOut() : setData({ photos: [] })));
  }, [token, onSignedOut, version]);
  return (
    <section className="pub-section">
      <h2>Customer photos</h2>
      {!data ? (
        <p className="pub-muted">Loading photos…</p>
      ) : !data.photos.length ? (
        <p className="pub-muted">When customers photograph your ad on a FlexRiders rider or auto and our team approves it, the photo shows here.</p>
      ) : (
        <div className="pub-photos">
          {data.photos.map((p) => (
            <figure key={p.id}>
              <PrivateImage url={p.photo_url} token={token} alt={`${p.customer} · ${p.campaign_name || ''}`} />
              <figcaption>
                {p.customer} · {fmtStamp(p.captured_at)}
                {p.voucher_status ? ` · ${VOUCHER_LABEL[p.voucher_status] || p.voucher_status}` : ''}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </section>
  );
}

function VouchersView({ token, onSignedOut }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [version, setVersion] = useState(0);
  const load = useCallback(() => {
    setVersion((v) => v + 1);
    brandGet(`/customer/vouchers?status=${filter}`, token)
      .then(setData)
      .catch((err) => (err instanceof SignedOut ? onSignedOut() : setError(err.message)));
  }, [token, filter, onSignedOut]);
  useEffect(load, [load]);
  useEffect(() => {
    document.title = 'Vouchers · FlexRiders';
  }, []);

  return (
    <main className="pub-card">
      <button className="bp-link" onClick={() => go('/brand')}>
        <ArrowLeft size={15} /> All campaigns
      </button>
      <h1 className="pub-title">Vouchers</h1>
      <p className="pub-muted" style={{ margin: 0 }}>
        Customers who photographed your FlexRiders riders and were verified by our team. Each voucher can be redeemed once, at your outlet.
      </p>

      <RedeemBox token={token} onSignedOut={onSignedOut} onRedeemed={load} />

      <CustomerPhotos token={token} onSignedOut={onSignedOut} version={version} />

      {error ? <p className="bp-error">{error}</p> : null}
      {!data ? (
        <p className="pub-muted">Loading vouchers…</p>
      ) : (
        <>
          <div className="pub-facts" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))' }}>
            {[
              ['Activated', data.counts.activated],
              ['Active', data.counts.active],
              ['Redeemed', data.counts.redeemed],
              ['Expired', data.counts.expired],
            ].map(([label, n]) => (
              <div key={label} className="pub-fact">
                <Ticket size={18} />
                <div>
                  <span>{label}</span>
                  <strong>{n}</strong>
                </div>
              </div>
            ))}
          </div>

          {data.offers.length ? (
            <section className="pub-section">
              <h2>Your offers</h2>
              {data.offers.map((o) => (
                <p key={o.campaign_id} className="pub-muted" style={{ margin: '0 0 4px' }}>
                  <strong style={{ color: '#0F172A' }}>{o.campaign_name}</strong>: {o.title} ({o.discount}) · valid {o.validity_days} days
                  {o.enabled ? '' : ' · paused'}
                </p>
              ))}
            </section>
          ) : (
            <p className="pub-muted">No Redeem Offer is set up for your campaigns yet. Ask FlexRiders to add one.</p>
          )}

          <div className="bp-chips">
            {[
              ['all', 'All'],
              ['active', 'Active'],
              ['redeemed', 'Redeemed'],
              ['expired', 'Expired'],
            ].map(([key, label]) => (
              <button key={key} className={filter === key ? 'active' : ''} onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>

          {!data.vouchers.length ? (
            <p className="pub-muted">No vouchers here yet.</p>
          ) : (
            <div className="bp-table-wrap">
              <table className="bp-table">
                <thead>
                  <tr>
                    <th>Voucher</th>
                    <th>Customer</th>
                    <th>Photo taken</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.vouchers.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.code}</strong>
                        {v.discount} · {v.campaign_name}
                      </td>
                      <td>
                        <strong>{v.customer}</strong>
                        {v.mobile}
                      </td>
                      <td>{fmtStamp(v.captured_at)}</td>
                      <td>
                        <span className={`pub-pill ${VOUCHER_TONE[v.status] || ''}`}>{VOUCHER_LABEL[v.status] || v.status}</span>
                        <div className="pub-muted" style={{ margin: '4px 0 0', fontSize: '0.76rem' }}>
                          {v.status === 'REDEEMED'
                            ? `${fmtStamp(v.redeemed_at)}${v.redeemed_outlet ? ` · ${v.redeemed_outlet}` : ''}`
                            : `Valid till ${fmtDate(v.expires_at)}`}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </main>
  );
}

function RedeemBox({ token, onSignedOut, onRedeemed }) {
  const [code, setCode] = useState('');
  const [found, setFound] = useState(null);
  const [outlet, setOutlet] = useState('');
  const [bill, setBill] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      if (err instanceof SignedOut) onSignedOut();
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const check = (e) => {
    e.preventDefault();
    setDone('');
    setFound(null);
    if (code.trim().length < 4) return setError('Enter the voucher code the customer shows you.');
    run(async () => setFound(await brandPost('/customer/vouchers/verify', token, { code })));
  };
  const redeem = () =>
    run(async () => {
      const v = await brandPost('/customer/vouchers/redeem', token, { code: found.code, outlet: outlet.trim() || null, bill_amount: bill ? Number(bill) : null });
      setDone(`${v.code} redeemed. Give the customer ${v.discount}.`);
      setFound(null);
      setCode('');
      setBill('');
      onRedeemed();
    });

  return (
    <section className="pub-section" style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: 16 }}>
      <h2>Redeem a voucher</h2>
      <form onSubmit={check} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          className="bp-input"
          style={{ flex: '1 1 220px', textTransform: 'uppercase', letterSpacing: '0.04em' }}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setFound(null);
          }}
          placeholder="FR-XXXX-XXXXXX"
          aria-label="Voucher code"
          autoComplete="off"
        />
        <button className="pub-cta bp-submit" type="submit" disabled={busy}>
          Check code
        </button>
      </form>
      {error ? <p className="bp-error" style={{ marginTop: 10 }}>{error}</p> : null}
      {done ? <p style={{ marginTop: 10, color: '#15803D', fontWeight: 700 }}>{done}</p> : null}
      {found ? (
        <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div>
            <span className={`pub-pill ${VOUCHER_TONE[found.status] || ''}`}>{VOUCHER_LABEL[found.status] || found.status}</span>{' '}
            <strong style={{ color: '#0F172A' }}>{found.discount}</strong> · {found.title}
          </div>
          <p className="pub-muted" style={{ margin: 0 }}>
            {found.customer} · {found.mobile} · {found.campaign_name}
            <br />
            {found.status === 'REDEEMED'
              ? `Already redeemed ${fmtStamp(found.redeemed_at)}${found.redeemed_outlet ? ` at ${found.redeemed_outlet}` : ''}.`
              : found.status === 'ACTIVE'
                ? `Valid till ${fmtDate(found.expires_at)}.`
                : 'This voucher can no longer be used.'}
          </p>
          {found.status === 'ACTIVE' ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input className="bp-input" style={{ flex: '1 1 180px' }} value={outlet} onChange={(e) => setOutlet(e.target.value)} placeholder="Outlet (optional)" maxLength={160} />
                <input className="bp-input" style={{ flex: '1 1 140px' }} type="number" min="0" value={bill} onChange={(e) => setBill(e.target.value)} placeholder="Bill ₹ (optional)" />
              </div>
              <button className="pub-cta bp-submit" type="button" disabled={busy} onClick={redeem} style={{ background: '#15803D' }}>
                Mark as redeemed
              </button>
              <p className="pub-muted" style={{ margin: 0, fontSize: '0.78rem' }}>This can't be undone. The voucher stops working everywhere.</p>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

// ------------------------------------------------------------------ Help & Support
// The same chat as the brand app: conversations land in the FlexRiders admin dashboard (Support), and
// replies arrive here live.
const SUPPORT = '/customer/support';
const SUPPORT_LABEL = { WAITING_FOR_ADMIN: 'Waiting for support', WAITING_FOR_RIDER: 'Support replied', OPEN: 'Open', RESOLVED: 'Resolved', CLOSED: 'Closed' };
const SUPPORT_TONE = { WAITING_FOR_ADMIN: 'bp-pill-wait', WAITING_FOR_RIDER: 'pub-pill-open', OPEN: 'pub-pill-open', RESOLVED: 'pub-pill-live' };
const SUPPORT_TOPICS = ['Campaign & Riders', 'Billing & Invoices', 'Offers & Vouchers', 'Account & Login', 'Website & Technical Issues'];

function SupportPage({ token, onSignedOut }) {
  const [rows, setRows] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [composing, setComposing] = useState(null); // { subject } while writing a new conversation
  const [tick, setTick] = useState(0); // Bumped by a realtime signal so the open chat refetches
  const [error, setError] = useState('');
  const fail = useCallback((err) => (err instanceof SignedOut ? onSignedOut() : setError(err.message)), [onSignedOut]);
  const load = useCallback(() => {
    brandGet(`${SUPPORT}/conversations`, token).then((res) => setRows(res.conversations)).catch(fail);
  }, [token, fail]);
  useEffect(load, [load]);

  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    brandGet(`${SUPPORT}/realtime`, token)
      .then((config) => {
        if (!cancelled) stop = subscribeSignals(config, () => {
          loadRef.current();
          setTick((n) => n + 1);
        });
      })
      .catch(() => {});
    const onFocus = () => loadRef.current();
    window.addEventListener('focus', onFocus);
    const slow = setInterval(() => document.visibilityState === 'visible' && loadRef.current(), 60000);
    return () => {
      cancelled = true;
      stop();
      window.removeEventListener('focus', onFocus);
      clearInterval(slow);
    };
  }, [token]);

  const back = () => {
    setOpenId(null);
    setComposing(null);
    setError('');
    load();
  };

  if (openId) return <SupportThread id={openId} token={token} tick={tick} onBack={back} onSignedOut={onSignedOut} />;
  if (composing)
    return (
      <NewSupportConversation
        token={token}
        initialSubject={composing.subject}
        onBack={back}
        onSignedOut={onSignedOut}
        onCreated={(c) => {
          setComposing(null);
          setOpenId(c.id);
        }}
      />
    );

  return (
    <main className="pub-card">
      <button className="bp-link" onClick={() => go('/brand')}>
        <ArrowLeft size={15} /> All campaigns
      </button>
      <h1 className="pub-title">Help & Support</h1>
      <p className="pub-muted">Message the FlexRiders team. Replies appear here and in the FlexRiders brand app.</p>
      <button className="pub-cta bp-submit" style={{ alignSelf: 'flex-start' }} onClick={() => setComposing({ subject: '' })}>
        Start a new conversation
      </button>
      {error ? <p className="bp-error">{error}</p> : null}

      <section className="pub-section">
        <h2>Your conversations</h2>
        {!rows ? (
          <p className="pub-muted">Loading…</p>
        ) : !rows.length ? (
          <p className="pub-muted">No conversations yet. Start one and our team will reply here.</p>
        ) : (
          <div className="bp-list">
            {rows.map((c) => (
              <button key={c.id} className="bp-row" onClick={() => setOpenId(c.id)}>
                <span className="bp-row-main">
                  <strong>{c.subject}</strong>
                  {c.campaign_name ? <span className="pub-muted bp-row-meta">Campaign: {c.campaign_name}</span> : null}
                  <span className="pub-muted bp-row-meta">{c.last_message_preview}</span>
                  <span className="pub-muted bp-row-meta">{fmtStamp(c.last_message_at || c.updated_at)}</span>
                </span>
                {c.unread ? <span className="pub-pill pub-pill-live">{c.unread} new</span> : null}
                <span className={`pub-pill ${SUPPORT_TONE[c.status] || ''}`}>{SUPPORT_LABEL[c.status] || c.status_label}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="pub-section">
        <h2>Common topics</h2>
        <div className="bp-chips" style={{ flexWrap: 'wrap' }}>
          {SUPPORT_TOPICS.map((topic) => (
            <button key={topic} onClick={() => setComposing({ subject: topic })}>
              {topic}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}

function NewSupportConversation({ token, initialSubject, onBack, onCreated, onSignedOut }) {
  const [subject, setSubject] = useState(initialSubject || '');
  const [message, setMessage] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [campaigns, setCampaigns] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    brandGet(`${SUPPORT}/campaign-options`, token).then(setCampaigns).catch(() => {});
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) return setError('Please enter a subject and your message.');
    setBusy(true);
    setError('');
    try {
      onCreated(await brandPost(`${SUPPORT}/conversations`, token, { subject: subject.trim(), message: message.trim(), campaign_id: campaignId ? Number(campaignId) : null }));
    } catch (err) {
      if (err instanceof SignedOut) onSignedOut();
      else setError(err.message);
      setBusy(false);
    }
  };

  return (
    <main className="pub-card">
      <button className="bp-link" onClick={onBack}>
        <ArrowLeft size={15} /> Help & Support
      </button>
      <h1 className="pub-title">New conversation</h1>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label className="bp-label">
          How can we help?
          <input className="bp-input" value={subject} maxLength={150} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" />
        </label>
        {campaigns.length ? (
          <label className="bp-label">
            Related campaign (optional)
            <select className="bp-input" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">None</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="bp-label">
          Message
          <textarea className="bp-input" rows={5} value={message} maxLength={2000} onChange={(e) => setMessage(e.target.value)} placeholder="Describe your question or problem" />
        </label>
        {error ? <p className="bp-error">{error}</p> : null}
        <button className="pub-cta bp-submit" type="submit" disabled={busy} style={{ alignSelf: 'flex-start' }}>
          {busy ? 'Sending…' : 'Send to Support'}
        </button>
      </form>
    </main>
  );
}

function SupportThread({ id, token, tick, onBack, onSignedOut }) {
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  const refresh = useCallback(() => {
    brandGet(`${SUPPORT}/conversations/${id}/messages?limit=100`, token)
      .then((res) => {
        setConv(res.conversation);
        setMessages(res.messages);
        if (res.conversation.unread) brandPost(`${SUPPORT}/conversations/${id}/read`, token, {}).catch(() => {});
      })
      .catch((err) => (err instanceof SignedOut ? onSignedOut() : setError(err.message)));
  }, [id, token, onSignedOut]);
  useEffect(refresh, [refresh, tick]);
  useEffect(() => {
    if (bottomRef.current) bottomRef.current.scrollIntoView({ block: 'nearest' });
  }, [messages.length]);

  const closed = conv && conv.status === 'CLOSED';
  const send = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || closed) return;
    setSending(true);
    setError('');
    try {
      const res = await brandPost(`${SUPPORT}/conversations/${id}/messages`, token, { message: text });
      setDraft('');
      setConv(res.conversation);
      setMessages((prev) => [...prev, res.message]);
    } catch (err) {
      if (err instanceof SignedOut) onSignedOut();
      else setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <main className="pub-card">
      <button className="bp-link" onClick={onBack}>
        <ArrowLeft size={15} /> Help & Support
      </button>
      {!conv ? (
        <p className="pub-muted">{error || 'Loading…'}</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="pub-title" style={{ flex: 1 }}>{conv.subject}</h1>
            <span className={`pub-pill ${SUPPORT_TONE[conv.status] || ''}`}>{SUPPORT_LABEL[conv.status] || conv.status_label}</span>
          </div>
          {conv.campaign_name ? <p className="pub-muted" style={{ margin: 0 }}>Campaign: {conv.campaign_name}</p> : null}
          <div className="chat-messages" style={{ borderRadius: 12, border: '1px solid #E2E8F0', maxHeight: '55vh' }}>
            {messages.map((m) =>
              m.sender_type === 'SYSTEM' ? (
                <div key={m.id} className="chat-system">
                  {m.body} · {fmtStamp(m.created_at)}
                </div>
              ) : (
                <div key={m.id} className={`chat-bubble ${m.sender_type === 'ADMIN' ? 'theirs' : 'mine'}`}>
                  {m.sender_type === 'ADMIN' ? <div className="chat-bubble-name">{m.sender_name || 'FlexRiders Support'}</div> : null}
                  <div className="chat-bubble-body">{m.body}</div>
                  <div className="chat-bubble-time">
                    {fmtStamp(m.created_at)}
                    {m.sender_type !== 'ADMIN' ? (m.id <= conv.other_side_read_id ? ' · Seen' : ' · Sent') : ''}
                  </div>
                </div>
              )
            )}
            <div ref={bottomRef} />
          </div>
          {error ? <p className="bp-error">{error}</p> : null}
          <form onSubmit={send} style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <textarea
              className="bp-input"
              style={{ flex: 1, resize: 'none' }}
              rows={2}
              value={draft}
              maxLength={2000}
              disabled={closed}
              placeholder={closed ? 'This conversation is closed. Start a new one if you still need help.' : 'Type a message…'}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) send(e);
              }}
            />
            <button className="pub-cta bp-submit" type="submit" disabled={closed || sending || !draft.trim()}>
              <Send size={15} /> Send
            </button>
          </form>
        </>
      )}
    </main>
  );
}
