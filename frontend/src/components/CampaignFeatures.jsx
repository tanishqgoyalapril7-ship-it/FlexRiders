import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Save, SlidersHorizontal, Camera, MapPin, Users, BarChart3, Settings2 } from 'lucide-react';
import { api } from '../services/api';
import { toast } from './Feedback';
import { ConfirmDialog, SLOT_LABELS, SLOT_ORDER } from './CampaignModals';

// Campaign Features & Tracking Configuration: what this one campaign collects from riders and shows its
// brand. Every switch is enforced by the server; nothing here changes any other campaign.

const GROUP_ICONS = { rider_info: Users, photo_proof: Camera, location: MapPin, performance: BarChart3 };
const INTERVAL_LABEL = (s) => (s < 60 ? `Every ${s} seconds` : `Every ${s / 60} minute${s === 60 ? '' : 's'}`);

export function toDraft(cfg) {
  const flags = {};
  cfg.groups.forEach((g) => g.features.forEach((f) => (flags[f.key] = f.enabled)));
  const slots = {};
  cfg.photo_slots.forEach((s) => {
    const fallback = cfg.default_windows[s.slot];
    slots[s.slot] = { enabled: s.enabled, start: s.start || fallback[0], end: s.end || fallback[1] };
  });
  return { flags, slots, interval: cfg.tracking_interval_sec };
}

export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const enabledSlotsOf = (draft) => SLOT_ORDER.filter((s) => draft.slots[s].enabled);

/** Checks the slots: at least one, each ends after it starts, no overlaps. Returns a message or ''. */
export function validateDraft(draft) {
  const enabledSlots = enabledSlotsOf(draft);
  if (!enabledSlots.length) return 'Choose at least one photo slot: riders need at least one photo a day for a day to count.';
  for (const [i, slot] of enabledSlots.entries()) {
    const { start, end } = draft.slots[slot];
    if (!start || !end || start >= end) return `The ${SLOT_LABELS[slot]} slot must end after it starts.`;
    if (i > 0 && start < draft.slots[enabledSlots[i - 1]].end)
      return `Photo slots can’t overlap: ${enabledSlots.map((s) => SLOT_LABELS[s]).join(', then ')}.`;
  }
  return '';
}

/** The API body for saving a draft. */
export function draftPayload(draft) {
  const slots = enabledSlotsOf(draft);
  return {
    features: draft.flags,
    photo_slots: slots,
    photo_slot_windows: Object.fromEntries(slots.map((s) => [s, [draft.slots[s].start, draft.slots[s].end]])),
    tracking_interval_sec: draft.interval,
  };
}

// A switch whose required switch is off can't be on (the server applies the same rule).
function makeEffective(draft, byKey) {
  const effective = (key) => draft.flags[key] && (!byKey[key].requires || effective(byKey[key].requires));
  return effective;
}

/** Enabled / total, counting photo slots too. */
export function draftCounts(cfg, draft) {
  const features = cfg.groups.flatMap((g) => g.features);
  const effective = makeEffective(draft, Object.fromEntries(features.map((f) => [f.key, f])));
  return { enabled: features.filter((f) => effective(f.key)).length + enabledSlotsOf(draft).length, total: features.length + SLOT_ORDER.length };
}

export function FeatureConfigPanel({ campaign, onChanged }) {
  const [cfg, setCfg] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [error, setError] = useState('');

  const apply = (data) => {
    setCfg(data);
    setDraft(toDraft(data));
  };
  useEffect(() => {
    api.getCampaignFeatures(campaign.id).then(apply).catch((e) => setError(e.message));
  }, [campaign.id]);

  if (error && !cfg) return <div className="card" style={{ color: '#B91C1C' }}>{error}</div>;
  if (!cfg || !draft) return <div className="card">Loading features…</div>;

  const saved = toDraft(cfg);
  const dirty = !same(saved, draft);
  const features = cfg.groups.flatMap((g) => g.features);
  const { enabled: enabledCount, total: totalCount } = draftCounts(cfg, draft);
  const setAll = (keys, value) =>
    setDraft((d) => ({ ...d, flags: { ...d.flags, ...Object.fromEntries(keys.map((k) => [k, value])) } }));
  const validate = () => validateDraft(draft);

  const save = async () => {
    const message = validate();
    if (message) return toast.error(message);
    setSaving(true);
    try {
      const data = await api.saveCampaignFeatures(campaign.id, draftPayload(draft));
      apply(data);
      toast.success('Feature configuration saved for this campaign.');
      onChanged && onChanged();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  };

  // Turning off tracking that riders are already sending needs a confirmation first.
  const requestSave = () => {
    const stopping = features.filter((f) => f.tracking && saved.flags[f.key] && !draft.flags[f.key]);
    if (stopping.length) {
      setConfirm({
        title: 'Turn off tracking?',
        message: `${stopping.map((f) => f.label).join(', ')} will stop for this campaign's riders as soon as their app refreshes. Data already recorded is kept. Other campaigns are not affected.`,
        confirmLabel: 'Turn off and save',
        onConfirm: save,
      });
    } else {
      save();
    }
  };

  const requestReset = () =>
    setConfirm({
      title: 'Reset to the default features?',
      message:
        'This campaign goes back to the standard set: Morning, Evening and Night photos, admin approval, camera-only photos and route tracking, with the brand seeing rider names, IDs, photos and routes. Other campaigns are not affected.',
      confirmLabel: 'Reset features',
      onConfirm: async () => {
        apply(await api.resetCampaignFeatures(campaign.id));
        toast.success('Features reset to the defaults for this campaign.');
        onChanged && onChanged();
      },
    });

  const allKeys = features.map((f) => f.key);

  return (
    <div className="feat-wrap">
      <div className="card feat-head">
        <div className="feat-head-text">
          <div className="feat-title">
            <SlidersHorizontal size={18} /> Campaign Features & Tracking Configuration
          </div>
          <p className="feat-sub">
            Choose what this campaign collects from riders and what its brand sees. Changes apply only to <strong>{campaign.name}</strong>; the rider app
            shows riders only the features switched on here. Admins always see everything.
          </p>
        </div>
        <div className="feat-count" aria-live="polite">
          <strong>{enabledCount}</strong>
          <span>of {totalCount} enabled</span>
        </div>
        <div className="feat-actions">
          <button className="btn-secondary" onClick={() => setAll(allKeys, true)}>Select all</button>
          <button className="btn-secondary" onClick={() => setAll(allKeys, false)}>Deselect all</button>
          <button className="btn-secondary" onClick={requestReset} disabled={!cfg.configured || saving} title="Back to the default features">
            <RotateCcw size={15} /> Reset
          </button>
          <button className="btn-secondary" onClick={() => setDraft(saved)} disabled={!dirty || saving}>
            Discard changes
          </button>
          <button className="btn-primary" onClick={requestSave} disabled={!dirty || saving}>
            <Save size={15} /> {saving ? 'Saving…' : 'Save configuration'}
          </button>
        </div>
        {dirty && <div className="feat-dirty">You have unsaved changes.</div>}
        {!cfg.configured && !dirty && (
          <div className="feat-note">This campaign uses the default features. Change anything and save to give it its own configuration.</div>
        )}
      </div>

      <FeatureSummary summary={cfg.summary} />

      <FeatureEditor cfg={cfg} draft={draft} setDraft={setDraft} />

      {confirm && <ConfirmDialog {...confirm} danger onClose={() => setConfirm(null)} />}
    </div>
  );
}


/** The feature groups (with photo slots and update frequency): used by the Features tab and Create Campaign. */
export function FeatureEditor({ cfg, draft, setDraft, compact = false }) {
  // In Create Campaign only the photo group starts open (its slots matter most there); the tab opens all.
  const [open, setOpen] = useState(() => Object.fromEntries(cfg.groups.map((g) => [g.key, !compact || g.key === 'photo_proof'])));
  const features = cfg.groups.flatMap((g) => g.features);
  const byKey = Object.fromEntries(features.map((f) => [f.key, f]));
  const effective = makeEffective(draft, byKey);
  const enabledSlots = enabledSlotsOf(draft);
  const setFlag = (key, value) => setDraft((d) => ({ ...d, flags: { ...d.flags, [key]: value } }));
  const setAll = (keys, value) =>
    setDraft((d) => ({ ...d, flags: { ...d.flags, ...Object.fromEntries(keys.map((k) => [k, value])) } }));
  const setSlot = (slot, patch) =>
    setDraft((d) => {
      const slots = { ...d.slots, [slot]: { ...d.slots[slot], ...patch } };
      // Ticking Afternoon while the times are still the original three-slot defaults (Evening 12–3 PM would
      // overlap it): move every slot to the four-slot defaults instead of showing an overlap error.
      const legacy = { MORNING: ['06:00', '11:00'], EVENING: ['12:00', '15:00'], NIGHT: ['17:00', '21:00'] };
      const untouched = Object.entries(legacy).every(([k, [a, b]]) => d.slots[k].start === a && d.slots[k].end === b);
      if (slot === 'AFTERNOON' && patch.enabled && untouched) {
        Object.entries(cfg.default_windows).forEach(([k, [a, b]]) => (slots[k] = { ...slots[k], start: a, end: b }));
      }
      return { ...d, slots };
    });
  // Brand package: worked out from the ticked "brand sees" boxes (as the server does), never stored.
  const brandKeys = features.filter((f) => f.key.startsWith('brand_')).map((f) => f.key);
  const shown = brandKeys.filter((k) => effective(k)).sort().join(',');
  const defaultShown = features.filter((f) => f.key.startsWith('brand_') && f.default).map((f) => f.key).sort().join(',');
  const packages = cfg.packages || [];
  const current = (packages.find((p) => [...p.brand].sort().join(',') === shown) || {}).key || (shown === defaultShown ? 'DEFAULT' : 'CUSTOM');
  const applyPackage = (pkg) =>
    setDraft((d) => ({
      ...d,
      flags: {
        ...d.flags,
        ...Object.fromEntries(brandKeys.map((k) => [k, pkg.brand.includes(k)])),
        ...Object.fromEntries(pkg.needs.map((k) => [k, true])),
        ...Object.fromEntries((pkg.off || []).map((k) => [k, false])),
      },
    }));
  return (
    <>
      {packages.length ? (
        <div className="card feat-packages">
          <div className="feat-packages-head">
            <span className="feat-group-title">Brand package</span>
            <span className="feat-packages-now">
              {current === 'DEFAULT' ? 'Default (standard set)' : current === 'CUSTOM' ? 'Custom' : packages.find((p) => p.key === current).label}
            </span>
          </div>
          <div className="feat-packages-row">
            {packages.map((pkg) => (
              <button key={pkg.key} type="button" className={`feat-package ${current === pkg.key ? 'on' : ''}`} onClick={() => applyPackage(pkg)}>
                <strong>{pkg.label}</strong>
                <span>{pkg.description}</span>
              </button>
            ))}
          </div>
          <span className="form-hint">
            Picks what the brand sees. You can still tick or untick boxes below; the package then shows as Custom. Only admins see the
            package name.
          </span>
        </div>
      ) : null}
      {cfg.groups.map((g) => {
        const Icon = GROUP_ICONS[g.key] || Settings2;
        const keys = g.features.map((f) => f.key);
        const on = g.features.filter((f) => effective(f.key)).length + (g.key === 'photo_proof' ? enabledSlots.length : 0);
        const total = g.features.length + (g.key === 'photo_proof' ? SLOT_ORDER.length : 0);
        const isOpen = open[g.key];
        return (
          <section key={g.key} className="card feat-group">
            <button className="feat-group-head" onClick={() => setOpen((o) => ({ ...o, [g.key]: !o[g.key] }))} aria-expanded={isOpen}>
              {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
              <span className="feat-group-icon"><Icon size={16} /></span>
              <span className="feat-group-title">{g.label}</span>
              <span className="feat-group-count">{on}/{total}</span>
            </button>
            {isOpen && (
              <div className="feat-group-body">
                <div className="feat-group-desc">
                  <span>{g.description}</span>
                  <span className="feat-group-links">
                    <button onClick={() => setAll(keys, true)}>Select all</button>
                    <button onClick={() => setAll(keys, false)}>Deselect all</button>
                  </span>
                </div>

                {g.key === 'photo_proof' && (
                  <div className="feat-slots">
                    <div className="feat-slots-label">Photo submission slots (IST): one photo per slot; all chosen slots approved = 1 completed day</div>
                    {SLOT_ORDER.map((slot) => {
                      const s = draft.slots[slot];
                      return (
                        <div key={slot} className={`feat-slot ${s.enabled ? 'on' : ''}`}>
                          <label className="feat-check">
                            <input type="checkbox" checked={s.enabled} onChange={(e) => setSlot(slot, { enabled: e.target.checked })} />
                            <span className="feat-check-label">{SLOT_LABELS[slot]} photo</span>
                          </label>
                          <input type="time" className="form-input" value={s.start} disabled={!s.enabled} aria-label={`${SLOT_LABELS[slot]} start`}
                            onChange={(e) => setSlot(slot, { start: e.target.value })} />
                          <span className="feat-to">to</span>
                          <input type="time" className="form-input" value={s.end} disabled={!s.enabled} aria-label={`${SLOT_LABELS[slot]} end`}
                            onChange={(e) => setSlot(slot, { end: e.target.value })} />
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="feat-list">
                  {g.features.map((f) => {
                    const blocked = f.requires && !effective(f.requires);
                    return (
                      <label key={f.key} className={`feat-item ${effective(f.key) ? 'on' : ''} ${blocked ? 'blocked' : ''}`}>
                        <input type="checkbox" checked={!!draft.flags[f.key] && !blocked} disabled={blocked} onChange={(e) => setFlag(f.key, e.target.checked)} />
                        <span>
                          <span className="feat-check-label">{f.label}</span>
                          <span className="feat-desc">
                            {f.description}
                            {blocked ? ` Turn on “${byKey[f.requires].label}” first.` : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>

                {g.key === 'location' && (
                  <div className="feat-interval">
                    <label className="form-label" htmlFor="feat-interval">Location update frequency</label>
                    <select id="feat-interval" className="form-input" value={draft.interval} disabled={!effective('route_tracking')}
                      onChange={(e) => setDraft((d) => ({ ...d, interval: Number(e.target.value) }))}>
                      {cfg.tracking_intervals.map((s) => (
                        <option key={s} value={s}>{INTERVAL_LABEL(s)}</option>
                      ))}
                    </select>
                    <span className="form-hint">
                      How often the app asks the phone for a position during a route. Android and iOS may deliver updates less often,
                      especially with the screen off or in battery saver. More often = a more detailed route and more battery use.
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}

    </>
  );
}

function FeatureSummary({ summary, onOpen }) {
  return (
    <div className="card feat-summary">
      <div className="feat-summary-grid">
        {summary.package ? (
          <div>
            <span className="feat-summary-label">Brand package</span>
            <span className="feat-summary-value">{summary.package}</span>
          </div>
        ) : null}
        <div>
          <span className="feat-summary-label">Photo submission</span>
          <span className="feat-summary-value">{summary.photo_proof}</span>
        </div>
        <div>
          <span className="feat-summary-label">Photo location</span>
          <span className="feat-summary-value">{summary.photo_location}</span>
        </div>
        <div>
          <span className="feat-summary-label">Location tracking</span>
          <span className="feat-summary-value">{summary.route_tracking}</span>
        </div>
        <div>
          <span className="feat-summary-label">Brand sees</span>
          <span className="feat-summary-value">{summary.brand_view.length ? summary.brand_view.join(', ') : 'Campaign progress only'}</span>
        </div>
      </div>
      {onOpen && (
        <button className="btn-secondary" style={{ marginTop: 12 }} onClick={onOpen}>
          <SlidersHorizontal size={15} /> Review or change features
        </button>
      )}
    </div>
  );
}

// Compact version for the campaign's Delivery tab.
export function FeatureSummaryCard({ campaignId, onOpen }) {
  const [summary, setSummary] = useState(null);
  useEffect(() => {
    api.getCampaignFeatures(campaignId).then((d) => setSummary(d.summary)).catch(() => setSummary(null));
  }, [campaignId]);
  if (!summary) return null;
  return (
    <div>
      <div className="card-title-text" style={{ margin: '4px 0 10px' }}>Enabled features & tracking</div>
      <FeatureSummary summary={summary} onOpen={onOpen} />
    </div>
  );
}
