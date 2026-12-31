import React, { useEffect, useState } from 'react';
import { Gift, Plus } from 'lucide-react';
import { api } from '../services/api';
import { toast } from './Feedback';
import { ConfirmDialog } from './CampaignModals';
import { EmptyState, StatusPill, formatDate, formatINR } from './CampaignShared';

const REASONS = ['Best photos this week', 'Extra effort / long route', 'Worked in bad weather', 'Brand appreciation'];

/** Payouts tab → Bonuses: add a bonus for a rider on this campaign. It goes straight into the rider's wallet
 *  (pending, paid with Mark paid) or is recorded as already paid outside the app. Brands never see bonuses. */
export default function RiderBonuses({ campaign, riders, onChanged }) {
  const [bonuses, setBonuses] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ assignment_id: '', amount: '', reason: '', already_paid: false, reference: '' });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);

  const load = () =>
    api
      .getCampaignBonuses(campaign.id)
      .then(setBonuses)
      .catch((err) => toast.error(err.message));
  useEffect(() => {
    load();
  }, [campaign.id]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const changed = () => {
    load();
    onChanged && onChanged();
  };
  const rider = riders.find((r) => String(r.assignment_id) === String(form.assignment_id));

  const save = async () => {
    if (!form.assignment_id) return toast.error('Choose a rider.');
    if (!(Number(form.amount) > 0)) return toast.error('Enter the bonus amount.');
    if (form.reason.trim().length < 3) return toast.error('Write a short reason the rider will see.');
    setBusy(true);
    try {
      await api.addCampaignBonus(campaign.id, {
        assignment_id: Number(form.assignment_id),
        amount: Number(form.amount),
        reason: form.reason.trim(),
        already_paid: form.already_paid,
        reference: form.already_paid ? form.reference.trim() || null : null,
      });
      toast.success(
        form.already_paid
          ? `Bonus of ${formatINR(Number(form.amount))} recorded as paid to ${rider ? rider.rider.full_name : 'the rider'}.`
          : `Bonus of ${formatINR(Number(form.amount))} added to ${rider ? rider.rider.full_name : 'the rider'}'s wallet.`
      );
      setForm({ assignment_id: '', amount: '', reason: '', already_paid: false, reference: '' });
      setAdding(false);
      changed();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const live = bonuses.filter((b) => b.status !== 'CANCELLED');
  const total = live.reduce((s, b) => s + b.amount, 0);
  const unpaid = live.filter((b) => b.status !== 'PAID').reduce((s, b) => s + b.amount, 0);

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="card-header-bar">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="card-title-text" style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <Gift size={17} color="#7C3AED" /> Bonuses
            {live.length ? (
              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#6D28D9', background: '#F5F3FF', padding: '2px 10px', borderRadius: 999 }}>
                {formatINR(total)} in {live.length} bonus{live.length === 1 ? '' : 'es'}
                {unpaid ? ` · ${formatINR(unpaid)} unpaid` : ''}
              </span>
            ) : null}
          </span>
          <span style={{ fontSize: '0.8rem', color: '#64748B' }}>
            A bonus goes straight into the rider's wallet and shows in their app. Brands never see bonuses.
          </span>
        </div>
        {!adding ? (
          <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={() => setAdding(true)} disabled={!riders.length}>
            <Plus size={15} /> Add bonus
          </button>
        ) : null}
      </div>

      {adding ? (
        <div className="bonus-form">
          <div className="form-group">
            <label className="form-label">Rider *</label>
            <select className="form-input" value={form.assignment_id} onChange={set('assignment_id')}>
              <option value="">Choose a rider</option>
              {riders.map((r) => (
                <option key={r.assignment_id} value={r.assignment_id}>
                  {r.rider.full_name} ({r.rider.rider_id}){r.status !== 'ACTIVE' ? ` · ${String(r.status).toLowerCase()}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Amount (₹) *</label>
            <input className="form-input" type="number" min="1" step="1" value={form.amount} onChange={set('amount')} placeholder="e.g. 30" />
          </div>
          <div className="form-group bonus-reason">
            <label className="form-label">Reason (the rider sees this) *</label>
            <input className="form-input" maxLength={200} value={form.reason} onChange={set('reason')} placeholder="e.g. Best photos this week" />
            <div className="bonus-presets">
              {REASONS.map((r) => (
                <button key={r} type="button" className="chip" onClick={() => setForm((f) => ({ ...f, reason: r }))}>
                  {r}
                </button>
              ))}
            </div>
          </div>
          <label className="bonus-paid">
            <input type="checkbox" checked={form.already_paid} onChange={set('already_paid')} />
            <span>
              <strong>Already paid to the rider</strong> (e.g. sent by UPI outside the app). It's recorded as paid, so it isn't paid twice.
            </span>
          </label>
          {form.already_paid ? (
            <div className="form-group">
              <label className="form-label">UPI / payment reference (optional)</label>
              <input className="form-input" maxLength={100} value={form.reference} onChange={set('reference')} placeholder="e.g. UTR or UPI transaction ID" />
            </div>
          ) : null}
          <div className="bonus-actions">
            <span className="form-hint">
              {rider && !form.already_paid
                ? `Adds to ${rider.rider.full_name}'s pending earnings now; pay it from Payments (Mark paid) with their next payout.`
                : ''}
            </span>
            <button className="btn btn-secondary" onClick={() => setAdding(false)} disabled={busy}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : form.already_paid ? 'Record bonus' : 'Add to wallet'}
            </button>
          </div>
        </div>
      ) : null}

      <div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th>Rider</th>
              <th>Amount</th>
              <th>Reason</th>
              <th>Date</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {bonuses.map((b) => (
              <tr key={b.id} style={b.status === 'CANCELLED' ? { opacity: 0.55 } : undefined}>
                <td>
                  <strong>{b.rider ? b.rider.full_name : '—'}</strong>
                  <div style={{ fontSize: '0.72rem', color: '#2563EB', fontWeight: 600 }}>{b.rider ? b.rider.rider_id : ''}</div>
                </td>
                <td>
                  <strong>{formatINR(b.amount)}</strong>
                </td>
                <td style={{ fontSize: '0.84rem', maxWidth: 280 }}>
                  {b.reason}
                  {b.cancel_reason ? <div style={{ fontSize: '0.74rem', color: '#B45309' }}>Cancelled: {b.cancel_reason}</div> : null}
                </td>
                <td style={{ fontSize: '0.8rem' }}>
                  {formatDate(b.date)}
                  {b.added_by ? <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>by {b.added_by}</div> : null}
                </td>
                <td>
                  <StatusPill status={b.status} />
                  {b.status === 'PAID' && b.reference ? <div style={{ fontSize: '0.72rem', color: '#94A3B8', marginTop: 4 }}>{b.reference}</div> : null}
                </td>
                <td>
                  <div className="row-actions">
                    {b.status === 'PENDING' || b.status === 'FAILED' ? (
                      <>
                        <button
                          className="btn-sm-approve"
                          onClick={() =>
                            setConfirm({
                              title: 'Mark bonus as paid',
                              message: `Record a UPI payment of ${formatINR(b.amount)} to ${b.rider.full_name} (${b.rider.upi_id || 'no UPI ID on file'})?`,
                              confirmLabel: 'Mark as Paid',
                              onConfirm: () => api.processPayment(b.id).then(changed),
                            })
                          }
                        >
                          Mark Paid
                        </button>
                        <button
                          className="btn-sm-reject"
                          onClick={() =>
                            setConfirm({
                              title: 'Cancel this bonus?',
                              message: `${formatINR(b.amount)} for ${b.rider.full_name} is removed from their wallet. The record stays in the history.`,
                              confirmLabel: 'Cancel bonus',
                              danger: true,
                              reasonLabel: 'Reason (the rider sees this)',
                              reasonPresets: ['Added by mistake', 'Wrong amount', 'Wrong rider'],
                              onConfirm: (reason) => api.cancelCampaignBonus(campaign.id, b.id, reason).then(changed),
                            })
                          }
                        >
                          Cancel
                        </button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {bonuses.length === 0 && (
              <tr>
                <td colSpan={6}>
                  <EmptyState icon={Gift}>No bonuses yet. Use “Add bonus” to reward a rider; it shows in their app straight away.</EmptyState>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {confirm ? <ConfirmDialog {...confirm} onClose={() => setConfirm(null)} /> : null}
    </div>
  );
}
