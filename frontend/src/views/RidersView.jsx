import React, { useState } from 'react';
import { Search, Eye, Pencil, Trash2, UserPlus, MessageCircle, CheckCheck, Megaphone, Send } from 'lucide-react';
import AnnounceRiders from '../components/AnnounceRiders';
import WhatsAppApiSend from '../components/WhatsAppApiSend';
import { ConfirmDialog } from '../components/CampaignModals';
import { WhatsAppBulkInvite, WhatsAppInviteButton, invitedLabel } from '../components/WhatsAppInvite';
import { RiderAvatar } from '../components/AdminCrud';
import { useCityName } from '../components/CitySwitcher';
import { VEHICLE_TYPES, vehicleLabel } from '../components/CampaignShared';

const STATUS_TABS = [
  ['ALL', 'All Riders'],
  ['PENDING', 'Pending'],
  ['APPROVED', 'Approved'],
  ['ACTIVE', 'Active'],
  ['SUSPENDED', 'Suspended'],
  ['REJECTED', 'Rejected'],
  ['ARCHIVED', 'Archived'],
];

export default function RidersView({
  riders = [],
  archivedRiders = [],
  filterStatus = 'ALL',
  setFilterStatus,
  onViewRider,
  onApproveRider,
  onApproveRiders,
  onRejectRider,
  onAddNewRider,
  onAssignBrand,
  onEditRider,
  onDeleteRider,
  onRestoreRider,
  onWhatsappInvited,
  canAnnounce = false,
  showTabs = true,
}) {
  const [bulkInvite, setBulkInvite] = useState(false);
  const [approvingAll, setApprovingAll] = useState(false);
  const [announcing, setAnnouncing] = useState(false);
  const [waApi, setWaApi] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const cityName = useCityName(); // City is chosen in the top bar
  const [vehicleFilter, setVehicleFilter] = useState('ALL');
  const archivedTab = filterStatus === 'ARCHIVED';
  const source = archivedTab ? archivedRiders : riders;
  const term = searchTerm.trim().toLowerCase();

  const filteredRiders = source.filter((r) => {
    const matchesStatus = archivedTab || filterStatus === 'ALL' || r.status === filterStatus;
    const matchesSearch =
      !term ||
      [r.full_name, r.rider_id, r.mobile_number, r.current_company, r.vehicle_number, r.email, r.upi_id].some((v) =>
        (v || '').toLowerCase().includes(term)
      );
    const matchesVehicle = vehicleFilter === 'ALL' || (vehicleFilter === 'NONE' ? !r.vehicle_category : r.vehicle_category === vehicleFilter);
    return matchesStatus && matchesSearch && matchesVehicle;
  });
  // Approve all: the pending riders the current search and filters show.
  const approvable = filterStatus === 'PENDING' && onApproveRiders ? filteredRiders.filter((r) => r.status === 'PENDING' && !r.archived_at) : [];

  return (
    <div className="page-container">
      {/* Header */}
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Riders Management</h1>
          <p className="page-subtitle">Review applications, assign brands, and manage rider fleet</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {approvable.length > 0 ? (
            <button className="btn-approve-all" onClick={() => setApprovingAll(true)} title="Approve every pending rider shown below">
              <CheckCheck size={16} />
              <span>Approve All ({approvable.length})</span>
            </button>
          ) : null}
          {canAnnounce ? (
            <button className="btn-secondary" onClick={() => setAnnouncing(true)} title="Send a message to every rider in the app" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Megaphone size={16} />
              <span>Send to All Riders</span>
            </button>
          ) : null}
          {canAnnounce ? (
            <button className="btn-secondary" onClick={() => setWaApi(true)} title="Send an approved message to riders on WhatsApp (official WhatsApp Business API)" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Send size={16} />
              <span>Send on WhatsApp</span>
            </button>
          ) : null}
          <button className="btn-whatsapp" onClick={() => setBulkInvite(true)} title="Send the WhatsApp community invite to many riders">
            <MessageCircle size={16} />
            <span>WhatsApp Invites</span>
          </button>
          <button className="btn-primary" onClick={onAddNewRider}>
            <UserPlus size={16} />
            <span>Add New Rider</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}>
          {/* Status Tabs */}
          {showTabs ? (
            <div className="tabs-header-bar" style={{ flexWrap: 'wrap' }}>
              {STATUS_TABS.map(([st, label]) => (
                <button key={st} className={`tab-btn ${filterStatus === st ? 'active' : ''}`} onClick={() => setFilterStatus(st)}>
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}

          {/* Search & vehicle filter (city: top bar) */}
          <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="search-container" style={{ width: '260px', maxWidth: '100%' }}>
              <Search size={15} color="#94A3B8" />
              <input
                type="text"
                className="search-input"
                placeholder="Name, ID, phone, vehicle no…"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            <select
              className="form-input"
              style={{ padding: '7px 12px', fontSize: '0.82rem' }}
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
              aria-label="Vehicle type"
            >
              <option value="ALL">All vehicles</option>
              {VEHICLE_TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="NONE">Type not set</option>
            </select>
          </div>
        </div>
      </div>

      {/* Riders Table Card */}
      <div className="card">
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rider ID</th>
                <th>Rider Profile</th>
                <th>Company / Role</th>
                <th>Vehicle & Location</th>
                <th>Payment Info</th>
                <th>Assigned Brand</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRiders.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong style={{ color: '#2563EB', fontSize: '0.82rem', fontFamily: 'monospace' }}>
                      {r.rider_id}
                    </strong>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <RiderAvatar rider={r} />
                      <div>
                        <div style={{ fontWeight: 600 }}>{r.full_name}</div>
                        <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>{r.mobile_number}</div>
                        {r.whatsapp_invited_at ? <div className="wa-invited">{invitedLabel(r.whatsapp_invited_at)}</div> : null}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div>{r.current_company || '—'}</div>
                    <div style={{ fontSize: '0.72rem', color: '#94A3B8' }}>{r.current_role}</div>
                  </td>
                  <td>
                    <div>
                      {r.vehicle_category ? vehicleLabel(r.vehicle_category) : 'Type not set'}
                      {r.vehicle_type ? ` · ${r.vehicle_type}` : ''}
                    </div>
                    {r.vehicle_number ? <div style={{ fontSize: '0.72rem', fontWeight: 600 }}>{r.vehicle_number}</div> : null}
                    <div style={{ fontSize: '0.72rem', color: '#64748B' }}>{cityName(r.city_id) || r.primary_city}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: '0.78rem' }}>{r.upi_id || 'Not set'}</div>
                  </td>
                  <td>
                    {r.current_brand ? (
                      <span style={{ fontWeight: 600, color: '#2563EB' }}>{r.current_brand}</span>
                    ) : (
                      <span style={{ color: '#94A3B8', fontSize: '0.76rem', fontStyle: 'italic' }}>Unassigned</span>
                    )}
                  </td>
                  <td>
                    <span className={`status-pill pill-${r.status?.toLowerCase()}`}>{r.status}</span>
                    {r.archived_at ? (
                      <div style={{ fontSize: '0.7rem', color: '#64748B', marginTop: 4 }} title={r.archive_reason}>
                        Archived {new Date(r.archived_at).toLocaleDateString()}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button className="btn-sm-view" onClick={() => onViewRider(r)} title="View full profile">
                        <Eye size={13} style={{ marginRight: '3px', verticalAlign: 'middle' }} />
                        View
                      </button>
                      {r.archived_at ? (
                        <button className="btn-sm-approve" onClick={() => onRestoreRider(r)}>
                          Restore
                        </button>
                      ) : (
                        <>
                          <WhatsAppInviteButton rider={r} onInvited={onWhatsappInvited} compact />
                          <button className="btn-sm-view" onClick={() => onEditRider(r)} title="Edit rider" aria-label={`Edit ${r.full_name}`}>
                            <Pencil size={13} />
                          </button>
                          <button className="btn-sm-reject" onClick={() => onDeleteRider(r)} title="Delete or archive rider" aria-label={`Delete ${r.full_name}`}>
                            <Trash2 size={13} />
                          </button>
                        </>
                      )}
                      {!r.archived_at && (r.status === 'APPROVED' || r.status === 'ACTIVE') && onAssignBrand && (
                        <button className="btn-sm-approve" onClick={() => onAssignBrand(r)} title="Assign this rider to a brand">
                          {r.current_brand ? 'Change Brand' : 'Assign Brand'}
                        </button>
                      )}
                      {!r.archived_at && r.status === 'PENDING' && (
                        <>
                          <button
                            className="btn-sm-approve"
                            onClick={() => onApproveRider(r.id)}
                            title="Approve rider application"
                          >
                            Approve
                          </button>
                          <button
                            className="btn-sm-reject"
                            onClick={() => onRejectRider(r)}
                            title="Reject rider application"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filteredRiders.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '36px', color: '#94A3B8' }}>
                    {source.length === 0
                      ? archivedTab
                        ? 'No archived riders.'
                        : 'No riders yet. Riders appear here when they register in the app or when you add one.'
                      : 'No riders match the current filter or search criteria.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      {announcing ? <AnnounceRiders onClose={() => setAnnouncing(false)} /> : null}
      {waApi ? <WhatsAppApiSend onClose={() => setWaApi(false)} /> : null}
      {approvingAll ? (
        <ConfirmDialog
          title="Approve all pending riders"
          message={`Approve ${approvable.length} pending rider${approvable.length === 1 ? '' : 's'}${
            term || vehicleFilter !== 'ALL' ? ' matching your search and filters' : ''
          }? Each one gets the "Registration Approved" notification, the same as approving them one by one.`}
          confirmLabel={`Approve ${approvable.length}`}
          onConfirm={() => onApproveRiders(approvable.map((r) => r.id))}
          onClose={() => setApprovingAll(false)}
        />
      ) : null}
      {bulkInvite ? <WhatsAppBulkInvite riders={riders} onClose={() => setBulkInvite(false)} onInvited={onWhatsappInvited} /> : null}
    </div>
  );
}
