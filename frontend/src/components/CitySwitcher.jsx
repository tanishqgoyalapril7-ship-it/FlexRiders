import React, { useEffect, useState } from 'react';
import { MapPin, Settings2, Trash2 } from 'lucide-react';
import { api, getAdminCity, setAdminCity } from '../services/api';
import { toast } from './Feedback';

const STATUS_LABEL = { LIVE: 'Live', COMING_SOON: 'Coming soon' };

/** Cities for pickers, shared so the top bar, the manager and the record pickers stay in step. */
let cache = null;
const listeners = new Set();
export function loadCities(force = false) {
  if (cache && !force) return Promise.resolve(cache);
  return api.getCities().then((data) => {
    cache = data;
    listeners.forEach((fn) => fn(data));
    return data;
  });
}
function useCities() {
  const [data, setData] = useState(cache);
  useEffect(() => {
    listeners.add(setData);
    loadCities().catch(() => {});
    return () => listeners.delete(setData);
  }, []);
  return data;
}

/** Top-bar switcher: All cities / one city / No city. The whole admin panel follows it. */
export default function CitySwitcher() {
  const data = useCities();
  const [city, setCity] = useState(getAdminCity());
  const [managing, setManaging] = useState(false);
  const cities = data?.cities || [];
  const noCity = data?.no_city || {};
  const hasNoCity = (noCity.riders || 0) + (noCity.brands || 0) + (noCity.campaigns || 0) > 0;

  useEffect(() => {
    // A remembered city that was removed falls back to All cities.
    if (data && city && city !== 'none' && !cities.some((c) => String(c.id) === city)) choose('');
  }, [data]);

  const choose = (value) => {
    setCity(value);
    setAdminCity(value);
  };

  return (
    <div className="city-switcher">
      <MapPin size={16} color="#2563EB" />
      <select value={city} onChange={(e) => choose(e.target.value)} aria-label="City" title="Show this city's riders, brands, campaigns and payments">
        <option value="">All cities</option>
        {cities.map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.name}
            {c.status === 'COMING_SOON' ? ' (coming soon)' : ''}
          </option>
        ))}
        {hasNoCity || city === 'none' ? <option value="none">No city set</option> : null}
      </select>
      <button className="city-manage" onClick={() => setManaging(true)} title="Add or edit cities" aria-label="Manage cities">
        <Settings2 size={15} />
      </button>
      {managing ? <CityManager onClose={() => setManaging(false)} /> : null}
    </div>
  );
}

function CityManager({ onClose }) {
  const data = useCities();
  const [form, setForm] = useState({ name: '', state: '', status: 'LIVE' });
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // { id, name, state }

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      await loadCities(true);
      if (ok) toast.success(ok);
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const add = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    if (await run(() => api.addCity({ ...form, name }), `${name} added`)) setForm({ name: '', state: '', status: 'LIVE' });
  };
  const saveEdit = () =>
    run(() => api.updateCity(editing.id, { name: editing.name, state: editing.state }), 'City saved').then((ok) => ok && setEditing(null));

  const no = data?.no_city || {};
  return (
    <div className="modal-overlay" onClick={() => !busy && onClose()}>
      <div className="modal-dialog" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">Cities</span>
        </div>
        <div className="modal-body">
          <p className="form-hint" style={{ marginTop: 0 }}>
            Pick a city at the top to see only its riders, brands, campaigns, photos and payments. Anything you add while a city is picked goes into that
            city.
          </p>
          <table className="city-table">
            <thead>
              <tr>
                <th>City</th>
                <th>Status</th>
                <th>Riders</th>
                <th>Brands</th>
                <th>Campaigns</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(data?.cities || []).map((c) => (
                <tr key={c.id}>
                  <td>
                    {editing?.id === c.id ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input className="form-input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus />
                        <input className="form-input" value={editing.state || ''} placeholder="State" onChange={(e) => setEditing({ ...editing, state: e.target.value })} />
                      </div>
                    ) : (
                      <button className="city-name" onClick={() => setEditing({ id: c.id, name: c.name, state: c.state || '' })} title="Rename">
                        <strong>{c.name}</strong>
                        {c.state ? <span>{c.state}</span> : null}
                      </button>
                    )}
                  </td>
                  <td>
                    <select
                      className={`city-status ${c.status === 'LIVE' ? 'live' : 'soon'}`}
                      value={c.status}
                      disabled={busy}
                      onChange={(e) => run(() => api.updateCity(c.id, { status: e.target.value }), `${c.name} is now ${STATUS_LABEL[e.target.value]}`)}
                    >
                      <option value="LIVE">Live</option>
                      <option value="COMING_SOON">Coming soon</option>
                    </select>
                  </td>
                  <td>{c.riders}</td>
                  <td>{c.brands}</td>
                  <td>{c.campaigns}</td>
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    {editing?.id === c.id ? (
                      <>
                        <button className="btn-secondary" disabled={busy} onClick={() => setEditing(null)}>
                          Cancel
                        </button>{' '}
                        <button className="btn-primary" disabled={busy} onClick={saveEdit}>
                          Save
                        </button>
                      </>
                    ) : (
                      <button
                        className="city-remove"
                        disabled={busy || c.riders + c.brands + c.campaigns > 0}
                        title={c.riders + c.brands + c.campaigns > 0 ? 'Move its riders, brands and campaigns to another city first' : 'Remove'}
                        onClick={() => window.confirm(`Remove ${c.name}?`) && run(() => api.deleteCity(c.id), `${c.name} removed`)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {(no.riders || 0) + (no.brands || 0) + (no.campaigns || 0) > 0 ? (
                <tr className="city-none">
                  <td>
                    <strong>No city set</strong>
                  </td>
                  <td />
                  <td>{no.riders || 0}</td>
                  <td>{no.brands || 0}</td>
                  <td>{no.campaigns || 0}</td>
                  <td />
                </tr>
              ) : null}
            </tbody>
          </table>

          <form className="city-add" onSubmit={add}>
            <input className="form-input" placeholder="New city, e.g. Rewari" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className="form-input" placeholder="State" value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            <select className="form-input" style={{ fontWeight: 500, color: "#0F172A" }} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="LIVE">Live</option>
              <option value="COMING_SOON">Coming soon</option>
            </select>
            <button className="btn-primary" disabled={busy || !form.name.trim()}>
              Add city
            </button>
          </form>
        </div>
        <div className="modal-footer">
          <button className="btn-secondary" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/** "City" dropdown on a rider, brand or campaign page: moves that record to another city. */
export function CityPicker({ kind, id, value, onChanged }) {
  const data = useCities();
  const [current, setCurrent] = useState(value ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => setCurrent(value ?? ''), [value]);

  const change = async (next) => {
    setBusy(true);
    try {
      const res = await api.setRecordCity(kind, id, next);
      setCurrent(res.city_id ?? '');
      toast.success(res.city ? `Moved to ${res.city}` : 'City removed');
      loadCities(true).catch(() => {});
      onChanged && onChanged(res);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <label className="city-picker" title="Which city this belongs to">
      <MapPin size={14} />
      <select value={String(current ?? '')} disabled={busy || !data} onChange={(e) => change(e.target.value)}>
        <option value="">No city</option>
        {(data?.cities || []).map((c) => (
          <option key={c.id} value={String(c.id)}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The name of a city id (for list rows), or ''. */
export function useCityName() {
  const data = useCities();
  const names = Object.fromEntries((data?.cities || []).map((c) => [c.id, c.name]));
  return (id) => (id ? names[id] || '' : '');
}
