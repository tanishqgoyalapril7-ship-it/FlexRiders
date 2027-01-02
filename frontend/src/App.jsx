import React, { useState, useEffect, useRef } from 'react';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import { onAlertClick, playChime, showSystemPopup, unlockChimeOnFirstClick } from './services/adminAlerts';
import NotificationPopups, { viewFor } from './components/NotificationPopups';
import { DashboardView } from './views/DashboardView';
import RidersView from './views/RidersView';
import BrandsView from './views/BrandsView';
import PaymentsView from './views/PaymentsView';
import AuditLogsView from './views/AuditLogsView';
import ReportsView from './views/ReportsView';
import CampaignsView from './views/CampaignsView';
import CampaignDetailView from './views/CampaignDetailView';
import CustomerDetailView from './views/CustomerDetailView';
import DeletionRequestsView from './views/DeletionRequestsView';
import SupportView from './views/SupportView';
import EnquiriesView from './views/EnquiriesView';
import SalesView from './views/SalesView';
import CampaignRequestsView from './views/CampaignRequestsView';
import PhotoVerificationView from './views/PhotoVerificationView';
import OfferRequestsView from './views/OfferRequestsView';
const BrandStudioView = React.lazy(() => import('./views/BrandStudioView'));
import TrackingView from './views/TrackingView';
import { JoinRequestsView } from './components/JoinRequests';
import { AdminsView, LoginView, NotificationsView, SettingsView } from './views/AdminPages';
import { RiderDetailModal, CreatePaymentModal } from './components/Modals';
import { AssignBrandModal, BrandDetailModal, BrandFormModal } from './components/BrandModals';
import { ConfirmDialog } from './components/CampaignModals';
import { AddToCampaignModal, PaymentEditModal, RiderFormModal } from './components/AdminCrud';
import { DangerDialog, Toaster, toast } from './components/Feedback';
import { api, getAdminCity, getAuthToken } from './services/api';
import { subscribeCampaignSignals, subscribeSignals } from './services/realtime';

const REFRESH_MS = 15000;

export default function App() {
  const [authed, setAuthed] = useState(Boolean(getAuthToken()));
  const [currentAdmin, setCurrentAdmin] = useState(null);
  // An enquiry alert opens the dashboard at ?view=enquiries (see public/sw.js).
  const [activeView, setActiveView] = useState(() =>
    new URLSearchParams(window.location.search).get('view') === 'enquiries' ? 'enquiries' : 'dashboard'
  );
  const [navOpen, setNavOpen] = useState(false);
  const [riderFilter, setRiderFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [globalSearch, setGlobalSearch] = useState('');

  // Data states
  const [dashboardData, setDashboardData] = useState(null);
  const [riders, setRiders] = useState([]);
  const [archivedRiders, setArchivedRiders] = useState([]);
  const [brands, setBrands] = useState([]);
  const [payments, setPayments] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [campaignSummary, setCampaignSummary] = useState(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);

  // Modals
  const [inspectedRider, setInspectedRider] = useState(null);
  const [riderForm, setRiderForm] = useState(null); // {} = new rider, rider = edit
  const [campaignFor, setCampaignFor] = useState(null);
  const [showCreateBrandModal, setShowCreateBrandModal] = useState(false);
  const [editingBrand, setEditingBrand] = useState(null);
  const [viewingBrandId, setViewingBrandId] = useState(null);
  // Customer (brand) dashboard page, and where "Back" on a campaign page returns to.
  const [customerId, setCustomerId] = useState(null);
  const [campaignBackView, setCampaignBackView] = useState('campaigns');
  useEffect(() => {
    // Leaving the customer page any other way: campaign pages go back to the campaign list again.
    if (activeView !== 'campaign-detail' && activeView !== 'customer' && activeView !== 'campaign-requests') setCampaignBackView('campaigns');
  }, [activeView]);
  const [assignTarget, setAssignTarget] = useState(null); // { rider } or { brand }
  const [confirmAction, setConfirmAction] = useState(null);
  const [danger, setDanger] = useState(null);
  const [brandRefreshKey, setBrandRefreshKey] = useState(0);
  const [showCreatePaymentModal, setShowCreatePaymentModal] = useState(false);
  const [editingPayment, setEditingPayment] = useState(null);
  const loadingRef = useRef(false);
  const riderFilterRef = useRef(riderFilter);
  const activeViewRef = useRef(activeView);
  activeViewRef.current = activeView;
  riderFilterRef.current = riderFilter;

  // Session: a 401 from any call returns to the login screen.
  useEffect(() => {
    const expired = () => {
      setAuthed(false);
      setCurrentAdmin(null);
    };
    window.addEventListener('sr-auth-expired', expired);
    return () => window.removeEventListener('sr-auth-expired', expired);
  }, []);

  // Polling skips a tick while a refresh is running; a refresh requested after a user action
  // (force) is queued instead, so the UI always reflects the change.
  const rerunRef = useRef(false);
  const refreshAllData = async (force = true) => {
    if (loadingRef.current) {
      if (force) rerunRef.current = true;
      return;
    }
    loadingRef.current = true;
    try {
      // Only what the current page shows (each request is a remote database round trip), plus the
      // small shared data: notifications for the bell, riders and campaign counts for the sidebar.
      const view = activeViewRef.current;
      const needs = (...views) => views.includes(view);
      const skip = Promise.resolve(null);
      const [dash, rList, archived, bList, pList, nList, aList, cSummary] = await Promise.all([
        needs('reports') ? api.getDashboard().catch(() => null) : skip,
        api.getRiders().catch(() => null),
        needs('riders') && riderFilterRef.current === 'ARCHIVED' ? api.getRiders({ archived: 'only' }).catch(() => null) : skip,
        needs('brands', 'riders', 'assignments', 'campaigns', 'campaign-detail', 'payments', 'enquiries') ? api.getBrands().catch(() => null) : skip,
        needs('payments') ? api.getPayments().catch(() => null) : skip,
        api.getNotifications().catch(() => null),
        needs('audit') ? api.getAuditLogs().catch(() => null) : skip,
        api.getCampaignSummary().catch(() => null),
      ]);
      if (dash) setDashboardData(dash);
      if (rList) setRiders(rList);
      if (archived) setArchivedRiders(archived);
      if (bList) setBrands(bList);
      if (pList) setPayments(pList);
      if (nList) setNotifications(nList);
      if (aList) setAuditLogs(aList);
      if (cSummary) setCampaignSummary(cSummary);
    } finally {
      loadingRef.current = false;
      if (rerunRef.current) {
        rerunRef.current = false;
        refreshAllData();
      }
    }
  };

  // Switching city in the top bar reloads every list and remounts the open page (it fetches its own data).
  const [cityKey, setCityKey] = useState(getAdminCity());
  useEffect(() => {
    const onCity = () => {
      setCityKey(getAdminCity());
      refreshAllData();
      if (riderFilterRef.current === 'ARCHIVED') api.getRiders({ archived: 'only' }).then(setArchivedRiders).catch(() => {});
    };
    window.addEventListener('fr-city-changed', onCity);
    return () => window.removeEventListener('fr-city-changed', onCity);
  }, []);

  useEffect(() => {
    if (authed && riderFilter === 'ARCHIVED') api.getRiders({ archived: 'only' }).then(setArchivedRiders).catch(() => {});
  }, [riderFilter, authed]);

  useEffect(() => {
    if (!authed) return undefined;
    api
      .getCurrentAdmin()
      .then(setCurrentAdmin)
      .catch(() => {});
    refreshAllData();
    // Background refresh every 15 s, paused while the browser tab is hidden.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refreshAllData(false);
    }, REFRESH_MS);
    const onVisible = () => document.visibilityState === 'visible' && refreshAllData(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authed]);

  // Campaign requests, slot and status changes refresh counts and lists as they happen (GPS route
  // batches are handled by the route map itself).
  useEffect(() => {
    if (!authed) return undefined;
    return subscribeCampaignSignals((p) => {
      if (p.event_type !== 'route_points') refreshAllData(false);
    });
  }, [authed]);

  // Sounds: on opening the dashboard with unread notifications, and for every new notification while it's
  // open (a stronger chime for website enquiries/chats), with a toast and the unread count in the tab title.
  const seenNotifRef = useRef(null);
  const [popups, setPopups] = useState([]);
  // Opens the record a notification is about: the rider (with documents), the campaign, or the brand.
  // Kinds without a single record (enquiries, support, offers, photos, payments…) open their page.
  const openNotification = async (n) => {
    setPopups((list) => list.filter((p) => p.id !== n.id));
    const ids = (n.ids || [n.id]).filter((id) => typeof id === 'number');
    ids.forEach((id) => api.markNotificationRead(id).catch(() => {}));
    if (ids.length) setNotifications((list) => list.map((x) => (ids.includes(x.id) ? { ...x, is_read: true } : x)));
    const view = viewFor(n);
    const ref = n.reference_id == null ? '' : String(n.reference_id);
    const numeric = /^\d+$/.test(ref);
    if (view === 'riders' && ref) {
      // New-rider alerts carry the rider code (SR-000048); document and vehicle alerts carry the rider's id.
      const known = riders.find((r) => r.rider_id === ref || String(r.id) === ref);
      const id = known ? known.id : numeric ? Number(ref) : null;
      setRiderFilter('ALL');
      setActiveView('riders');
      if (id == null) return toast.error('This rider could not be found. They may have been deleted.');
      try {
        setInspectedRider(await api.getRiderDetail(id));
      } catch (e) {
        toast.error(e.message || 'This rider could not be opened.');
      }
      return;
    }
    if (view === 'campaign-requests' && numeric) {
      setSelectedCampaignId(Number(ref));
      setCampaignBackView(activeViewRef.current === 'notifications' ? 'notifications' : 'campaign-requests');
      setActiveView('campaign-detail');
      return;
    }
    if (view === 'brands' && numeric) {
      setCustomerId(Number(ref));
      setActiveView('customer');
      return;
    }
    setActiveView(view);
  };
  const openRef = useRef(openNotification);
  openRef.current = openNotification;
  useEffect(() => {
    const maxId = notifications.reduce((m, n) => Math.max(m, n.id), 0);
    const unread = notifications.filter((n) => !n.is_read);
    if (seenNotifRef.current === null) {
      if (!notifications.length) return;
      seenNotifRef.current = maxId;
      if (unread.length) {
        playChime(unread.some((n) => n.category === 'ENQUIRY') ? 'enquiry' : 'notice');
        setPopups([{
          id: 'unread-summary',
          category: 'SUMMARY',
          title: `You have ${unread.length} unread notification${unread.length === 1 ? '' : 's'}`,
          message: unread.slice(0, 2).map((n) => n.title).join(' · ') + (unread.length > 2 ? ' …' : ''),
        }]);
      }
    } else if (maxId > seenNotifRef.current) {
      const fresh = unread.filter((n) => n.id > seenNotifRef.current).sort((a, b) => b.id - a.id);
      seenNotifRef.current = maxId;
      if (fresh.length) {
        playChime(fresh.some((n) => n.category === 'ENQUIRY') ? 'enquiry' : 'notice');
        // Rider photo uploads come often, so they share one summary card that keeps counting up.
        const photos = fresh.filter((n) => n.category === 'PHOTO');
        const others = fresh.filter((n) => n.category !== 'PHOTO');
        let photoCard = null;
        setPopups((list) => {
          const prev = list.find((p) => p.id === 'photo-summary');
          const rest = list.filter((p) => p.id !== 'photo-summary' && !others.some((f) => f.id === p.id));
          if (!photos.length) return [...others, ...(prev ? [prev] : []), ...rest];
          const ids = [...(prev?.ids || []), ...photos.map((n) => n.id)];
          const names = [...new Set([...photos.map((n) => n.title.replace(/^Photo uploaded:\s*/, '')), ...(prev?.names || [])])];
          photoCard = {
            id: 'photo-summary',
            category: 'PHOTO',
            ids,
            names,
            title: `${ids.length} new photo${ids.length === 1 ? '' : 's'} waiting for verification`,
            message: `From ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`,
          };
          return [...others, photoCard, ...rest];
        });
        // In another tab or app: the laptop's own pop-up too (needs "Laptop pop-ups" allowed in the bell menu)
        if (document.visibilityState !== 'visible') {
          others.slice(0, 3).forEach((n) => showSystemPopup(n, () => openRef.current(n)));
          if (photos.length) {
            const summary = {
              id: 'photo-summary',
              category: 'PHOTO',
              title: `${photos.length} new photo${photos.length === 1 ? '' : 's'} waiting for verification`,
              message: photos.map((n) => n.title.replace(/^Photo uploaded:\s*/, '')).slice(0, 3).join(', '),
            };
            showSystemPopup(summary, () => openRef.current(photoCard || summary));
          }
        }
      }
    }
    document.title = `${unread.length ? `(${unread.length}) ` : ''}FlexRiders — Admin Dashboard`;
  }, [notifications]);

  // Looking at Enquiries counts as having seen its alerts.
  useEffect(() => {
    if (activeView !== 'enquiries') return;
    const unread = notifications.filter((n) => n.category === 'ENQUIRY' && !n.is_read);
    if (!unread.length) return;
    Promise.all(unread.map((n) => api.markNotificationRead(n.id).catch(() => null))).then(() =>
      setNotifications((list) => list.map((n) => (n.category === 'ENQUIRY' ? { ...n, is_read: true } : n)))
    );
  }, [activeView, notifications]);

  useEffect(() => {
    unlockChimeOnFirstClick();
    if (window.location.search.includes('view=')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.hash);
    }
    return onAlertClick((url) => {
      if (url.includes('view=enquiries')) setActiveView('enquiries');
    });
  }, []);

  // Notifications in real time: the server signals every new admin notification on a live channel, so the
  // bell, sound and toast update within a second. A light check every 15 s, also while the tab is in the
  // background, covers a dropped connection.
  useEffect(() => {
    if (!authed) return undefined;
    const fetchNotifications = () => api.getNotifications().then((list) => list && setNotifications(list)).catch(() => {});
    let stop = () => {};
    let cancelled = false;
    api
      .getNotificationRealtime()
      .then((config) => {
        if (!cancelled) stop = subscribeSignals(config, fetchNotifications);
      })
      .catch(() => {});
    const timer = setInterval(fetchNotifications, REFRESH_MS);
    return () => {
      cancelled = true;
      stop();
      clearInterval(timer);
    };
  }, [authed]);

  // Opening a page loads its data straight away.
  useEffect(() => {
    activeViewRef.current = activeView;
    if (authed) refreshAllData();
  }, [activeView]);

  const logout = () => {
    api.logout();
    setAuthed(false);
    setCurrentAdmin(null);
    setActiveView('dashboard');
  };

  // Re-fetch the open rider profile so it reflects the latest changes.
  const refreshInspectedRider = async (riderId) => {
    if (inspectedRider?.id === riderId) {
      setInspectedRider(await api.getRiderDetail(riderId).catch(() => null));
    }
  };

  const afterRiderChange = async (riderId) => {
    await refreshAllData();
    if (riderId) await refreshInspectedRider(riderId);
  };

  const riderById = (idOrRider) => (typeof idOrRider === 'object' ? idOrRider : riders.find((r) => r.id === idOrRider) || { id: idOrRider, full_name: 'this rider' });

  // --- Rider status -------------------------------------------------------

  const handleApproveRider = async (id) => {
    try {
      const res = await api.approveRider(id);
      toast.success(res.message || 'Rider approved.');
      await afterRiderChange(id);
    } catch (err) {
      toast.error(`Could not approve: ${err.message}`);
    }
  };

  // Pending Approval → Approve all (one request for the whole list).
  const handleApproveRiders = async (ids) => {
    const res = await api.bulkApproveRiders(ids);
    const skipped = res.skipped ? ` ${res.skipped} were no longer pending.` : '';
    toast.success(`${res.approved} rider${res.approved === 1 ? '' : 's'} approved.${skipped}`);
    await refreshAllData();
  };

  const handleRejectRider = (idOrRider, presetReason) => {
    const rider = riderById(idOrRider);
    if (presetReason) {
      // The detail modal collects the reason itself.
      return api
        .rejectRider(rider.id, presetReason)
        .then(() => {
          toast.success(`${rider.full_name}'s application was rejected.`);
          setInspectedRider(null);
          return refreshAllData();
        })
        .catch((err) => toast.error(err.message));
    }
    setDanger({
      title: 'Reject application',
      message: `Reject ${rider.full_name}'s registration? The rider is notified with your reason.`,
      getAction: () => ({
        label: 'Reject Application',
        tone: 'danger',
        reasonLabel: 'Reason (shown to the rider)',
        reasonRequired: true,
        run: async (reason) => {
          await api.rejectRider(rider.id, reason);
          return `${rider.full_name}'s application was rejected.`;
        },
      }),
      onDone: () => afterRiderChange(rider.id),
    });
  };

  const handleSuspendRider = (rider) =>
    setDanger({
      title: 'Suspend rider',
      message: `${rider.full_name} will be suspended and notified. You can reactivate them later.`,
      getAction: () => ({
        label: 'Suspend Rider',
        tone: 'danger',
        reasonLabel: 'Reason (shown to the rider)',
        reasonRequired: true,
        run: async (reason) => {
          await api.suspendRider(rider.id, reason);
          return `${rider.full_name} was suspended.`;
        },
      }),
      onDone: () => afterRiderChange(rider.id),
    });

  const handleReactivateRider = async (id) => {
    try {
      await api.reactivateRider(id);
      toast.success('Rider reactivated.');
      await afterRiderChange(id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  // --- Rider delete / archive / restore -----------------------------------

  const handleDeleteRider = (rider) =>
    setDanger({
      title: `Delete ${rider.full_name}`,
      message: 'Checking what is linked to this rider before anything is removed.',
      loadImpact: () => api.getRiderDeleteImpact(rider.id),
      renderDetails: (impact) =>
        impact.current_brand || impact.current_campaign ? (
          <div className="impact-subject">
            {impact.current_brand ? (
              <div>
                Current brand: <strong>{impact.current_brand}</strong> (will be ended)
              </div>
            ) : null}
            {impact.current_campaign ? (
              <div>
                Current campaign: <strong>{impact.current_campaign}</strong> (rider will be removed; earnings are kept)
              </div>
            ) : null}
          </div>
        ) : null,
      getAction: (impact) =>
        impact.can_hard_delete
          ? {
              label: 'Delete Permanently',
              tone: 'danger',
              typeToConfirm: 'DELETE',
              note: 'This rider has no payments, brand or campaign history. Their login, profile, documents and notifications are permanently removed.',
              run: async () => {
                await api.deleteRider(rider.id);
                setInspectedRider(null);
                return `${rider.full_name} was permanently deleted.`;
              },
            }
          : {
              label: 'Archive Rider',
              tone: 'danger',
              reasonLabel: 'Reason for archiving',
              reasonRequired: true,
              note: 'This rider has payment, brand or campaign history, so they can’t be permanently deleted. Archiving hides them, blocks their login and ends any current brand or campaign. All history stays in reports, and you can restore them later.',
              run: async (reason) => {
                await api.archiveRider(rider.id, reason);
                return `${rider.full_name} was archived.`;
              },
            },
      onDone: () => afterRiderChange(rider.id),
    });

  const handleRestoreRider = async (rider) => {
    try {
      await api.restoreRider(rider.id);
      toast.success(`${rider.full_name} was restored and can log in again.`);
      await afterRiderChange(rider.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  // --- Brands -------------------------------------------------------------

  const handleBrandAssigned = async (result) => {
    const riderId = assignTarget?.rider?.id;
    setAssignTarget(null);
    setBrandRefreshKey((k) => k + 1);
    toast.success(result.message);
    await afterRiderChange(riderId);
  };

  const handleEndAssignment = (rider) =>
    setConfirmAction({
      title: 'End brand assignment',
      message: `End ${rider.full_name}'s assignment to ${rider.current_brand}? The rider goes back to "approved, waiting for a brand". The brand and the assignment history are kept.`,
      confirmLabel: 'End Assignment',
      danger: true,
      onConfirm: async () => {
        await api.unassignBrand(rider.id);
        toast.success('Brand assignment ended.');
        await afterRiderChange(rider.id);
      },
    });

  const handleToggleBrandActive = (brand) => {
    const activate = !brand.is_active;
    const update = async () => {
      await api.updateBrand(brand.id, { is_active: activate });
      setBrandRefreshKey((k) => k + 1);
      await refreshAllData();
      return `${brand.name} was ${activate ? 'activated' : 'deactivated'}.`;
    };
    if (activate) {
      return update()
        .then(toast.success)
        .catch((err) => toast.error(err.message));
    }
    setDanger({
      title: 'Deactivate brand',
      message: `Deactivate ${brand.name}? It will no longer be available for new rider assignments or campaigns. Current and past assignments are kept.`,
      getAction: () => ({ label: 'Deactivate', tone: 'danger', run: update }),
    });
  };

  const handleDeleteBrand = (brand) =>
    setDanger({
      title: `Delete ${brand.name}`,
      message: 'Checking campaigns, riders and payments linked to this brand.',
      loadImpact: () => api.getBrandDeleteImpact(brand.id),
      renderDetails: (impact) => (
        <>
          {impact.campaigns.length ? (
            <div className="impact-subject">
              <div className="impact-heading" style={{ marginTop: 6 }}>Campaigns</div>
              {impact.campaigns.map((c) => (
                <div key={c.id}>
                  {c.name} · {c.status.toLowerCase()}
                </div>
              ))}
            </div>
          ) : null}
          {impact.riders.length ? (
            <div className="impact-subject">
              <div className="impact-heading" style={{ marginTop: 6 }}>Riders currently assigned</div>
              {impact.riders.map((r) => (
                <div key={r.id}>
                  {r.name} ({r.rider_id})
                </div>
              ))}
            </div>
          ) : null}
        </>
      ),
      getAction: (impact) =>
        impact.can_hard_delete
          ? {
              label: 'Delete Permanently',
              tone: 'danger',
              typeToConfirm: 'DELETE',
              note: 'This brand has no campaigns, assignments or payments. It will be permanently removed.',
              run: async () => {
                await api.deleteBrand(brand.id);
                setViewingBrandId(null);
                return `${brand.name} was deleted.`;
              },
            }
          : impact.is_active
          ? {
              label: 'Deactivate Instead',
              tone: 'danger',
              note: 'This brand has campaigns, rider assignments or payments, so deleting it would break that history. Deactivate it instead: it can’t be used for new assignments or campaigns, and all history stays.',
              run: async () => {
                await api.updateBrand(brand.id, { is_active: false });
                return `${brand.name} was deactivated.`;
              },
            }
          : null,
      onDone: async () => {
        setBrandRefreshKey((k) => k + 1);
        await refreshAllData();
      },
    });

  const handleBrandSaved = async (saved) => {
    setShowCreateBrandModal(false);
    setEditingBrand(null);
    setBrandRefreshKey((k) => k + 1);
    toast.success(`${saved.name} was saved.`);
    await refreshAllData();
  };

  // --- Payments -----------------------------------------------------------

  const handleCreatePayment = async (paymentData) => {
    try {
      await api.createPayment(paymentData);
      setShowCreatePaymentModal(false);
      toast.success('Payment record created.');
      refreshAllData();
    } catch (err) {
      toast.error(`Could not create payment: ${err.message}`);
    }
  };

  const handleProcessPayment = async (id, action) => {
    try {
      await api.processPayment(id, action);
      toast.success(action === 'PAID' ? 'Payment marked as paid.' : 'Payment marked as failed.');
      refreshAllData();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleCancelPayment = (payment) =>
    setDanger({
      title: 'Cancel payment',
      message: `Cancel the ₹${payment.amount.toLocaleString('en-IN')} payment to ${payment.rider_name}? The record stays in the ledger as Cancelled and no longer counts towards earnings.`,
      getAction: () => ({
        label: 'Cancel Payment',
        tone: 'danger',
        reasonLabel: 'Reason',
        reasonRequired: true,
        run: async (reason) => {
          await api.cancelPayment(payment.id, reason);
          return 'Payment cancelled.';
        },
      }),
      onDone: refreshAllData,
    });

  const handleQuickAction = (action) => {
    if (action === 'pending_riders') {
      setActiveView('riders');
      setRiderFilter('PENDING');
    } else if (action === 'all_riders') {
      setActiveView('riders');
      setRiderFilter('ALL');
    } else if (action === 'add_rider') {
      setRiderForm({});
    } else if (action === 'create_brand') {
      setShowCreateBrandModal(true);
    } else if (action === 'payments') {
      setActiveView('payments');
      setPaymentFilter('ALL');
    } else if (action === 'reports') {
      setActiveView('reports');
    } else if (action === 'notifications') {
      setActiveView('notifications');
    } else if (action === 'campaigns') {
      setActiveView('campaigns');
    } else if (action === 'join_requests') {
      setActiveView('join-requests');
    } else if (action === 'campaign_requests') {
      setActiveView('campaign-requests');
    }
  };

  // A WhatsApp invite was opened: show "Invited <date>" at once, without reloading the rider list.
  const markWhatsappInvited = (id, at) => {
    setRiders((list) => list.map((r) => (r.id === id ? { ...r, whatsapp_invited_at: at } : r)));
    setInspectedRider((r) => (r && r.id === id ? { ...r, whatsapp_invited_at: at } : r));
  };

  const handleViewRiderFull = async (r) => {
    try {
      setInspectedRider(await api.getRiderDetail(r.id));
    } catch (e) {
      setInspectedRider(r);
    }
  };

  if (!authed) {
    return (
      <>
        <LoginView onLoggedIn={() => setAuthed(true)} />
        <Toaster />
      </>
    );
  }

  const pendingApprovalsCount = riders.filter((r) => r.status === 'PENDING').length || dashboardData?.stats?.pending_approvals || 0;
  const riderViewProps = {
    archivedRiders,
    onViewRider: handleViewRiderFull,
    onApproveRider: handleApproveRider,
    onApproveRiders: handleApproveRiders,
    canAnnounce: currentAdmin?.role === 'SUPER_ADMIN',
    onRejectRider: handleRejectRider,
    onAddNewRider: () => setRiderForm({}),
    onAssignBrand: (r) => setAssignTarget({ rider: r }),
    onEditRider: setRiderForm,
    onDeleteRider: handleDeleteRider,
    onRestoreRider: handleRestoreRider,
    onWhatsappInvited: markWhatsappInvited,
  };

  return (
    <div className="app-container">
      {/* Phones and tablets: the sidebar slides in over the page (opened from the top bar's menu button). */}
      {navOpen ? <div className="sidebar-overlay" onClick={() => setNavOpen(false)} aria-hidden="true" /> : null}
      <Sidebar
        open={navOpen}
        onClose={() => setNavOpen(false)}
        activeView={activeView}
        setActiveView={(view) => {
          setActiveView(view);
          setNavOpen(false);
        }}
        riderFilter={riderFilter}
        setRiderFilter={setRiderFilter}
        paymentFilter={paymentFilter}
        setPaymentFilter={setPaymentFilter}
        pendingCount={pendingApprovalsCount}
        campaignRequestCount={campaignSummary?.pending_requests || 0}
        brandRequestCount={campaignSummary?.brand_requests || 0}
      />

      <div className="main-wrapper">
        <Topbar
          onMenu={() => setNavOpen(true)}
          searchValue={globalSearch}
          onSearch={setGlobalSearch}
          notifications={notifications}
          adminUser={currentAdmin}
          onLogout={logout}
          onViewAllNotifications={() => setActiveView('notifications')}
          onOpenNotification={openNotification}
        />
        <React.Fragment key={cityKey}>

        {activeView === 'dashboard' && (
          <DashboardView
            dashboardData={dashboardData}
            notifications={notifications}
            onViewRider={handleViewRiderFull}
            onApproveRider={handleApproveRider}
            onRejectRider={(id) => handleRejectRider(id)}
            onQuickAction={handleQuickAction}
            onDownloadReport={() => api.downloadPaymentsExport().catch((err) => toast.error(err.message))}
            onOpenCampaign={(id) => {
              setSelectedCampaignId(id);
              setActiveView('campaign-detail');
            }}
          />
        )}

        {activeView === 'riders' && <RidersView riders={riders} filterStatus={riderFilter} setFilterStatus={setRiderFilter} {...riderViewProps} />}

        {activeView === 'brands' && (
          <BrandsView
            brands={brands}
            onCreateBrand={() => setShowCreateBrandModal(true)}
            onViewBrand={(b) => {
              setCustomerId(b.id);
              setActiveView('customer');
            }}
            onShowRiders={(b) => setViewingBrandId(b.id)}
            onEditBrand={setEditingBrand}
            onAssignRider={(b) => setAssignTarget({ brand: b })}
            onToggleActive={handleToggleBrandActive}
            onDeleteBrand={handleDeleteBrand}
          />
        )}

        {activeView === 'assignments' && (
          <RidersView
            riders={riders.filter((r) => r.status === 'ACTIVE' || r.status === 'APPROVED')}
            filterStatus="ALL"
            setFilterStatus={setRiderFilter}
            showTabs={false}
            {...riderViewProps}
          />
        )}

        {activeView === 'payments' && (
          <PaymentsView
            payments={payments}
            filterStatus={paymentFilter}
            setFilterStatus={setPaymentFilter}
            onCreatePayment={() => setShowCreatePaymentModal(true)}
            onProcessPayment={handleProcessPayment}
            onEditPayment={setEditingPayment}
            onCancelPayment={handleCancelPayment}
            onDownloadCsv={() => api.downloadPaymentsExport().catch((err) => toast.error(err.message))}
          />
        )}

        {activeView === 'notifications' && <NotificationsView notifications={notifications} onChanged={refreshAllData} onOpen={openNotification} />}

        {activeView === 'campaigns' && (
          <CampaignsView
            brands={brands}
            summary={campaignSummary}
            initialSearch={globalSearch}
            onChanged={refreshAllData}
            onCreateBrand={() => setShowCreateBrandModal(true)}
            onOpenCampaign={(id) => {
              setSelectedCampaignId(id);
              setActiveView('campaign-detail');
            }}
          />
        )}
        {activeView === 'campaign-detail' && selectedCampaignId && (
          <CampaignDetailView
            key={selectedCampaignId}
            campaignId={selectedCampaignId}
            brands={brands}
            backLabel={{ notifications: 'Notifications', customer: 'Brand', 'campaign-requests': 'Campaign requests' }[campaignBackView] || 'All campaigns'}
            onBack={() => {
              setActiveView(campaignBackView);
              setCampaignBackView('campaigns');
            }}
            onViewRider={handleViewRiderFull}
            onChanged={refreshAllData}
          />
        )}
        {activeView === 'customer' && customerId && (
          <CustomerDetailView
            key={`${customerId}-${brandRefreshKey}`}
            brandId={customerId}
            onBack={() => setActiveView('brands')}
            onOpenCampaign={(id) => {
              setSelectedCampaignId(id);
              setCampaignBackView('customer');
              setActiveView('campaign-detail');
            }}
            onEditBrand={setEditingBrand}
            onShowRiders={(b) => setViewingBrandId(b.id)}
          />
        )}
        {activeView === 'join-requests' && <JoinRequestsView onChanged={refreshAllData} />}
        {activeView === 'campaign-requests' && (
          <CampaignRequestsView
            onChanged={refreshAllData}
            onOpenCampaign={(id) => {
              setSelectedCampaignId(id);
              setCampaignBackView('campaign-requests');
              setActiveView('campaign-detail');
            }}
          />
        )}
        {activeView === 'photos' && <PhotoVerificationView onChanged={refreshAllData} />}
        {activeView === 'offers' && <OfferRequestsView onChanged={refreshAllData} />}
        {activeView === 'brand-3d' && (
          <React.Suspense fallback={<div className="card" style={{ color: '#94A3B8' }}>Loading the studio…</div>}>
            <BrandStudioView />
          </React.Suspense>
        )}
        {activeView === 'tracking' && <TrackingView />}

        {activeView === 'reports' && <ReportsView dashboardData={dashboardData} />}

        {activeView === 'audit' && <AuditLogsView auditLogs={auditLogs} />}

        {activeView === 'admins' && <AdminsView currentAdmin={currentAdmin} />}

        {activeView === 'deletion-requests' && <DeletionRequestsView />}

        {activeView === 'support' && <SupportView />}

        {activeView === 'enquiries' && <EnquiriesView brands={brands} onChanged={refreshAllData} />}

        {activeView === 'sales' && <SalesView />}

        {activeView === 'settings' && <SettingsView currentAdmin={currentAdmin} onDataReset={refreshAllData} />}
        </React.Fragment>
      </div>

      {inspectedRider && (
        <RiderDetailModal
          rider={inspectedRider}
          brands={brands}
          onClose={() => setInspectedRider(null)}
          onApprove={handleApproveRider}
          onReject={handleRejectRider}
          onSuspend={handleSuspendRider}
          onReactivate={handleReactivateRider}
          onOpenAssign={(r) => setAssignTarget({ rider: r })}
          onEndAssignment={handleEndAssignment}
          onEdit={setRiderForm}
          onDelete={handleDeleteRider}
          onRestore={handleRestoreRider}
          onAddToCampaign={setCampaignFor}
          onWhatsappInvited={markWhatsappInvited}
        />
      )}

      {riderForm && (
        <RiderFormModal
          rider={riderForm.id ? riderForm : null}
          onClose={() => setRiderForm(null)}
          onSaved={(saved) => {
            setRiderForm(null);
            afterRiderChange(saved.id);
          }}
        />
      )}

      {campaignFor && (
        <AddToCampaignModal
          rider={campaignFor}
          onClose={() => setCampaignFor(null)}
          onSaved={() => {
            const id = campaignFor.id;
            setCampaignFor(null);
            afterRiderChange(id);
          }}
        />
      )}

      {(showCreateBrandModal || editingBrand) && (
        <BrandFormModal
          brand={editingBrand}
          onClose={() => {
            setShowCreateBrandModal(false);
            setEditingBrand(null);
          }}
          onSaved={handleBrandSaved}
        />
      )}

      {viewingBrandId && (
        <BrandDetailModal
          brandId={viewingBrandId}
          refreshKey={brandRefreshKey}
          onClose={() => setViewingBrandId(null)}
          onEdit={(b) => setEditingBrand(b)}
          onAssign={(b) => setAssignTarget({ brand: b })}
          onToggleActive={handleToggleBrandActive}
        />
      )}

      {assignTarget && (
        <AssignBrandModal
          rider={assignTarget.rider}
          brand={assignTarget.brand}
          riders={riders}
          brands={brands}
          onClose={() => setAssignTarget(null)}
          onAssigned={handleBrandAssigned}
          onCreateBrand={() => {
            setAssignTarget(null);
            setShowCreateBrandModal(true);
          }}
        />
      )}

      <NotificationPopups
        items={popups}
        onOpen={(n) => (n.id === 'unread-summary' ? (setPopups((l) => l.filter((p) => p.id !== n.id)), setActiveView('notifications')) : openNotification(n))}
        onClose={(id) => setPopups((l) => l.filter((p) => p.id !== id))}
        onCloseAll={() => setPopups([])}
      />
      {confirmAction && <ConfirmDialog {...confirmAction} onClose={() => setConfirmAction(null)} />}
      {danger && <DangerDialog {...danger} onClose={() => setDanger(null)} />}

      {showCreatePaymentModal && (
        <CreatePaymentModal riders={riders} brands={brands} onClose={() => setShowCreatePaymentModal(false)} onSubmit={handleCreatePayment} />
      )}

      {editingPayment && (
        <PaymentEditModal
          payment={editingPayment}
          onClose={() => setEditingPayment(null)}
          onSaved={() => {
            setEditingPayment(null);
            refreshAllData();
          }}
        />
      )}

      <Toaster />
    </div>
  );
}
