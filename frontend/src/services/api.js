const API_BASE = '/api/v1';

let authToken = localStorage.getItem('sr_admin_token') || '';

export const setAuthToken = (token) => {
  authToken = token;
  if (token) {
    localStorage.setItem('sr_admin_token', token);
  } else {
    localStorage.removeItem('sr_admin_token');
  }
};

export const getAuthToken = () => authToken;

// The city chosen in the top bar ('' = all cities, a city id, or 'none' = no city yet). Sent with every admin
// request as X-City-Id: admin lists and the dashboard show only that city, and new records default to it.
const CITY_KEY = 'fr_admin_city';
let adminCity = localStorage.getItem(CITY_KEY) || '';
export const getAdminCity = () => adminCity;
export const setAdminCity = (city) => {
  adminCity = city ? String(city) : '';
  if (adminCity) localStorage.setItem(CITY_KEY, adminCity);
  else localStorage.removeItem(CITY_KEY);
  window.dispatchEvent(new Event('fr-city-changed'));
};
const cityHeader = () => (adminCity ? { 'X-City-Id': adminCity } : {});

const fetchWithAuth = async (endpoint, options = {}) => {
  const headers = {
    'Content-Type': 'application/json',
    ...cityHeader(),
    ...(options.headers || {}),
  };

  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && !endpoint.startsWith('/auth/login')) {
    // Session missing or expired: App shows the login screen.
    setAuthToken('');
    window.dispatchEvent(new Event('sr-auth-expired'));
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.detail || `Request failed with status ${response.status}`);
  }

  return response.json();
};

export const api = {
  // Public brand page (no login)
  getPublicCampaign: async (slug) => {
    const response = await fetch(`${API_BASE}/public/campaigns/${encodeURIComponent(slug)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'This campaign page is not available.');
    return data;
  },
  getPublicCampaignPhotos: async (slug, beforeId) => {
    const response = await fetch(`${API_BASE}/public/campaigns/${encodeURIComponent(slug)}/photos${beforeId ? `?before_id=${beforeId}` : ''}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Unable to load photos.');
    return data;
  },
  // Auth
  login: async (phone, password) => {
    const data = await fetchWithAuth('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone, password }),
    });
    if (!['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN', 'OPERATIONS_ADMIN'].includes(data.role)) {
      throw new Error('This account does not have admin access. Riders use the mobile app.');
    }
    setAuthToken(data.access_token);
    return data;
  },

  logout: () => setAuthToken(''),

  // Admin accounts & system
  getCurrentAdmin: () => fetchWithAuth('/admin/users/me'),
  getAdminUsers: () => fetchWithAuth('/admin/users'),
  getAdminRoles: () => fetchWithAuth('/admin/users/roles'),
  createAdminUser: (data) => fetchWithAuth('/admin/users', { method: 'POST', body: JSON.stringify(data) }),
  updateAdminUser: (id, data) => fetchWithAuth(`/admin/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deactivateAdminUser: (id) => fetchWithAuth(`/admin/users/${id}`, { method: 'DELETE' }),
  getSystemSettings: () => fetchWithAuth('/admin/system/settings'),
  getWhatsappCommunity: () => fetchWithAuth('/admin/system/whatsapp-community'),
  saveWhatsappCommunity: (data) => fetchWithAuth('/admin/system/whatsapp-community', { method: 'PUT', body: JSON.stringify(data) }),
  announceRiders: (data) => fetchWithAuth('/admin/system/announce-riders', { method: 'POST', body: JSON.stringify(data) }),
  getWhatsappApi: () => fetchWithAuth('/admin/system/whatsapp-api'),
  saveWhatsappApi: (data) => fetchWithAuth('/admin/system/whatsapp-api', { method: 'PUT', body: JSON.stringify(data) }),
  whatsappApiTest: (data) => fetchWithAuth('/admin/system/whatsapp-api/test', { method: 'POST', body: JSON.stringify(data) }),
  whatsappApiBroadcast: (data) => fetchWithAuth('/admin/system/whatsapp-api/broadcast', { method: 'POST', body: JSON.stringify(data) }),
  whatsappApiCancel: () => fetchWithAuth('/admin/system/whatsapp-api/cancel', { method: 'POST' }),
  whatsappApiResume: () => fetchWithAuth('/admin/system/whatsapp-api/resume', { method: 'POST' }),
  bulkApproveRiders: (ids) => fetchWithAuth('/admin/riders/bulk-approve', { method: 'POST', body: JSON.stringify({ ids }) }),
  markWhatsappInvited: (riderId) => fetchWithAuth(`/admin/riders/${riderId}/whatsapp-invite`, { method: 'POST' }),
  getResetPreview: () => fetchWithAuth('/admin/system/reset-preview'),
  resetData: (scope, confirmation) =>
    fetchWithAuth('/admin/system/reset', { method: 'POST', body: JSON.stringify({ scope, confirmation }) }),

  getCurrentUser: () => fetchWithAuth('/auth/me'),

  registerRider: (regData) =>
    fetchWithAuth('/auth/register', {
      method: 'POST',
      body: JSON.stringify(regData),
    }),

  // Dashboard Analytics
  getDashboard: () => fetchWithAuth('/reports/dashboard'),

  // Riders
  getRiders: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/admin/riders${query ? `?${query}` : ''}`);
  },

  getRiderDetail: (id) => fetchWithAuth(`/admin/riders/${id}`),
  createRider: (data) => fetchWithAuth('/admin/riders', { method: 'POST', body: JSON.stringify(data) }),
  updateRider: (id, data) => fetchWithAuth(`/admin/riders/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  getRiderDeleteImpact: (id) => fetchWithAuth(`/admin/riders/${id}/delete-impact`),
  deleteRider: (id) => fetchWithAuth(`/admin/riders/${id}`, { method: 'DELETE' }),
  archiveRider: (id, reason) => fetchWithAuth(`/admin/riders/${id}/archive`, { method: 'POST', body: JSON.stringify({ reason }) }),
  restoreRider: (id) => fetchWithAuth(`/admin/riders/${id}/restore`, { method: 'POST' }),

  approveRider: (id) =>
    fetchWithAuth(`/admin/riders/${id}/approve`, {
      method: 'PATCH',
    }),

  rejectRider: (id, reason) =>
    fetchWithAuth(`/admin/riders/${id}/reject`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'REJECTED', reason }),
    }),

  suspendRider: (id, reason) =>
    fetchWithAuth(`/admin/riders/${id}/suspend`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'SUSPENDED', reason }),
    }),

  reactivateRider: (id) =>
    fetchWithAuth(`/admin/riders/${id}/reactivate`, {
      method: 'PATCH',
    }),

  // Brands
  getBrands: (activeOnly = false) => fetchWithAuth(`/brands${activeOnly ? '?active_only=true' : ''}`),

  getBrandDetail: (id) => fetchWithAuth(`/brands/${id}`),
  searchBrands: (search) => fetchWithAuth(`/brands?search=${encodeURIComponent(search)}`),
  getBrandDashboard: (id, params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return fetchWithAuth(`/brands/${id}/dashboard${query ? `?${query}` : ''}`);
  },
  getBrandDeleteImpact: (id) => fetchWithAuth(`/brands/${id}/delete-impact`),
  deleteBrand: (id) => fetchWithAuth(`/brands/${id}`, { method: 'DELETE' }),

  updateBrand: (id, brandData) =>
    fetchWithAuth(`/brands/${id}`, {
      method: 'PUT',
      body: JSON.stringify(brandData),
    }),

  getBrandPaymentAccount: (brandId) => fetchWithAuth(`/brands/${brandId}/payments`),
  getBrandPaymentSummary: (brandId) => fetchWithAuth(`/brands/${brandId}/payment-summary`),
  recordBrandPayment: (brandId, data) =>
    fetchWithAuth(`/brands/${brandId}/payments`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  cancelBrandPaymentRecord: (brandId, paymentId, reason) =>
    fetchWithAuth(`/brands/${brandId}/payments/${paymentId}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  createBrand: (brandData) =>
    fetchWithAuth('/brands', {
      method: 'POST',
      body: JSON.stringify(brandData),
    }),

  assignBrand: (riderId, brandId, { assignmentDate, notes } = {}) =>
    fetchWithAuth(`/brands/assign/${riderId}`, {
      method: 'POST',
      body: JSON.stringify({ brand_id: Number(brandId), assignment_date: assignmentDate || null, notes: notes || null }),
    }),

  unassignBrand: (riderId) =>
    fetchWithAuth(`/brands/unassign/${riderId}`, {
      method: 'DELETE',
    }),

  // Payments
  getPayments: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/payments${query ? `?${query}` : ''}`);
  },

  createPayment: (paymentData) =>
    fetchWithAuth('/payments', {
      method: 'POST',
      body: JSON.stringify(paymentData),
    }),

  editPayment: (id, data) => fetchWithAuth(`/payments/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  cancelPayment: (id, reason) => fetchWithAuth(`/payments/${id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),

  processPayment: (id, action = 'PAID') =>
    fetchWithAuth(`/payments/${id}/process?action=${action}`, {
      method: 'POST',
    }),

  // Notifications
  getNotifications: () => fetchWithAuth('/notifications'),
  getPushConfig: () => fetchWithAuth('/admin/push/config'),
  getNotificationRealtime: () => fetchWithAuth('/admin/push/realtime'),
  pushSubscribe: (sub) => fetchWithAuth('/admin/push/subscribe', { method: 'POST', body: JSON.stringify(sub) }),
  pushUnsubscribe: (endpoint) => fetchWithAuth('/admin/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) }),
  pushTest: () => fetchWithAuth('/admin/push/test', { method: 'POST' }),
  markAllNotificationsRead: () =>
    fetchWithAuth('/notifications/read-all', {
      method: 'PATCH',
    }),
  markNotificationRead: (id) => fetchWithAuth(`/notifications/${id}/read`, { method: 'PATCH' }),
  deleteNotification: (id) => fetchWithAuth(`/notifications/${id}`, { method: 'DELETE' }),
  clearNotifications: (readOnly = false) => fetchWithAuth(`/notifications${readOnly ? '?read_only=true' : ''}`, { method: 'DELETE' }),

  // Audit Logs
  getAuditLogs: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return fetchWithAuth(`/audit-logs${query ? `?${query}` : ''}`);
  },

  // Campaigns
  getCampaigns: (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return fetchWithAuth(`/campaigns${query ? `?${query}` : ''}`);
  },
  getCampaignSummary: () => fetchWithAuth('/campaigns/summary'),
  getOperationsOverview: () => fetchWithAuth('/reports/operations'),
  getCampaign: (id) => fetchWithAuth(`/campaigns/${id}`),
  createCampaign: (data) => fetchWithAuth('/campaigns', { method: 'POST', body: JSON.stringify(data) }),
  updateCampaign: (id, data) => fetchWithAuth(`/campaigns/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  // Brand requests, geo-targeting and photo verification
  reviewCampaign: (id, action, note) => fetchWithAuth(`/campaigns/${id}/review`, { method: 'POST', body: JSON.stringify({ action, note }) }),
  campaignGeoAction: (id, action, radiusKm) =>
    fetchWithAuth(`/campaigns/${id}/geo`, { method: 'POST', body: JSON.stringify({ action, radius_km: radiusKm ?? null }) }),
  getCampaignMatching: (id) => fetchWithAuth(`/campaigns/${id}/matching`),
  getPhotoQueue: (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
    return fetchWithAuth(`/campaigns/photo-queue${query ? `?${query}` : ''}`);
  },
  searchAreas: (q) => fetchWithAuth(`/geo/search?q=${encodeURIComponent(q)}`),
  getGeoDefaults: () => fetchWithAuth('/geo/defaults'),
  getCampaignRealtime: () => fetchWithAuth('/campaigns/realtime'),
  getRouteDates: (id, assignmentId) => fetchWithAuth(`/campaigns/${id}/route-dates${assignmentId ? `?assignment_id=${assignmentId}` : ''}`),
  getRoutes: (id, date, assignmentId) =>
    fetchWithAuth(`/campaigns/${id}/routes?date=${date}${assignmentId ? `&assignment_id=${assignmentId}` : ''}`),
  getCampaignRiderVisibility: (id) => fetchWithAuth(`/campaigns/${id}/rider-visibility`),
  getCampaignDeleteImpact: (id) => fetchWithAuth(`/campaigns/${id}/delete-impact`),
  deleteCampaign: (id) => fetchWithAuth(`/campaigns/${id}`, { method: 'DELETE' }),
  addRiderToCampaign: (id, data) => fetchWithAuth(`/campaigns/${id}/riders`, { method: 'POST', body: JSON.stringify(data) }),
  // action: publish | unpublish | pause | resume | complete | cancel
  changeCampaignStatus: (id, action) => fetchWithAuth(`/campaigns/${id}/${action}`, { method: 'POST' }),
  uploadCampaignImage: async (id, file) => {
    const form = new FormData();
    form.append('image', file);
    const response = await fetch(`${API_BASE}/campaigns/${id}/image`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      body: form,
    });
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.detail || 'Image upload failed');
    }
    return response.json();
  },
  getCampaignApplications: (id, status = 'ALL') => fetchWithAuth(`/campaigns/${id}/applications?status=${status}`),
  getJoinRequests: (status = 'REQUESTED', campaignId = '') =>
    fetchWithAuth(`/campaigns/join-requests?status=${status}${campaignId ? `&campaign_id=${campaignId}` : ''}`),
  setRequestKit: (id, applicationId, data) =>
    fetchWithAuth(`/campaigns/${id}/applications/${applicationId}/kit`, { method: 'POST', body: JSON.stringify(data) }),
  approveCampaignApplication: (id, applicationId, replacementForAssignmentId = null) =>
    fetchWithAuth(`/campaigns/${id}/applications/${applicationId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ replacement_for_assignment_id: replacementForAssignmentId }),
    }),
  rejectCampaignApplication: (id, applicationId, reason) =>
    fetchWithAuth(`/campaigns/${id}/applications/${applicationId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  getCampaignRiders: (id) => fetchWithAuth(`/campaigns/${id}/riders`),
  getCampaignRiderActivity: (id, assignmentId) => fetchWithAuth(`/campaigns/${id}/riders/${assignmentId}/activity`),
  removeCampaignRider: (id, assignmentId, reason) =>
    fetchWithAuth(`/campaigns/${id}/riders/${assignmentId}/remove`, { method: 'POST', body: JSON.stringify({ reason }) }),
  getCampaignPhotos: (id, status = 'ALL') => fetchWithAuth(`/campaigns/${id}/photos?status=${status}`),
  approveCampaignActivity: (id, activityId) => fetchWithAuth(`/campaigns/${id}/activities/${activityId}/approve`, { method: 'POST' }),
  rejectCampaignActivity: (id, activityId, reason) =>
    fetchWithAuth(`/campaigns/${id}/activities/${activityId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  approveCampaignPhoto: (id, photoId) => fetchWithAuth(`/campaigns/${id}/photos/${photoId}/approve`, { method: 'POST' }),
  rejectCampaignPhoto: (id, photoId, reason) =>
    fetchWithAuth(`/campaigns/${id}/photos/${photoId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  getCampaignPayouts: (id) => fetchWithAuth(`/campaigns/${id}/payouts`),
  getCampaignBonuses: (id) => fetchWithAuth(`/campaigns/${id}/bonuses`),
  addCampaignBonus: (id, body) => fetchWithAuth(`/campaigns/${id}/bonuses`, { method: 'POST', body: JSON.stringify(body) }),
  cancelCampaignBonus: (id, bonusId, reason) =>
    fetchWithAuth(`/campaigns/${id}/bonuses/${bonusId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  approveCampaignPayout: (id, payoutId) => fetchWithAuth(`/campaigns/${id}/payouts/${payoutId}/approve`, { method: 'POST' }),
  payCampaignPayout: (id, payoutId) => fetchWithAuth(`/campaigns/${id}/payouts/${payoutId}/pay`, { method: 'POST' }),
  // Campaign fulfilment, recovery and money
  getCampaignFulfillment: (id, ridersAvailable) =>
    fetchWithAuth(`/campaigns/${id}/fulfillment${ridersAvailable != null && ridersAvailable !== '' ? `?riders_available=${ridersAvailable}` : ''}`),
  setReplacementSlots: (id, count) =>
    fetchWithAuth(`/campaigns/${id}/replacement-slots`, { method: 'POST', body: JSON.stringify({ extra_replacement_slots: Number(count) }) }),
  addCampaignExtension: (id, data) => fetchWithAuth(`/campaigns/${id}/extensions`, { method: 'POST', body: JSON.stringify(data) }),
  getBrandPayments: (id) => fetchWithAuth(`/campaigns/${id}/brand-payments`),
  addBrandPayment: (id, data) => fetchWithAuth(`/campaigns/${id}/brand-payments`, { method: 'POST', body: JSON.stringify(data) }),
  cancelBrandPayment: (id, recordId, reason) =>
    fetchWithAuth(`/campaigns/${id}/brand-payments/${recordId}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) }),
  // Campaign video: a link, or a file uploaded straight to private storage (then confirmed).
  getCampaignVideo: (id) => fetchWithAuth(`/campaigns/${id}/video`),
  setCampaignVideoLink: (id, videoUrl) => fetchWithAuth(`/campaigns/${id}/video/link`, { method: 'PUT', body: JSON.stringify({ video_url: videoUrl }) }),
  removeCampaignVideo: (id) => fetchWithAuth(`/campaigns/${id}/video`, { method: 'DELETE' }),
  uploadCampaignVideo: async (id, file, onProgress) => {
    const ticket = await fetchWithAuth(`/campaigns/${id}/video/upload-url`, {
      method: 'POST',
      body: JSON.stringify({ content_type: file.type, size: file.size }),
    });
    if (ticket.mode === 'DIRECT') {
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', ticket.upload_url);
        xhr.setRequestHeader('Content-Type', file.type);
        xhr.setRequestHeader('x-upsert', 'false');
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(Math.round((e.loaded / e.total) * 100));
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Video upload failed (${xhr.status}). Please try again.`)));
        xhr.onerror = () => reject(new Error('Video upload failed. Check your connection and try again.'));
        xhr.send(file);
      });
      return fetchWithAuth(`/campaigns/${id}/video/confirm`, { method: 'POST', body: JSON.stringify({ path: ticket.path }) });
    }
    const form = new FormData();
    form.append('video', file);
    const response = await fetch(`${API_BASE}/campaigns/${id}/video/file`, {
      method: 'POST',
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      body: form,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Video upload failed');
    return data;
  },
  // 3D Brand Studio (admin only): GLB models in private storage.
  getStudio: () => fetchWithAuth('/admin/studio'),
  getStudioModelBlob: async (kind) => {
    const response = await fetch(`${API_BASE}/admin/studio/${kind}/file`, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}, cache: 'no-store' });
    if (!response.ok) throw new Error('Could not load the 3D model');
    return response.blob();
  },
  uploadStudioModel: async (kind, file, onProgress) => {
    const ticket = await fetchWithAuth(`/admin/studio/${kind}/upload-url`, { method: 'POST', body: JSON.stringify({ filename: file.name, size: file.size }) });
    if (ticket.mode === 'DIRECT') {
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', ticket.upload_url);
        xhr.setRequestHeader('Content-Type', 'model/gltf-binary');
        xhr.setRequestHeader('x-upsert', 'false');
        xhr.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(Math.round((e.loaded / e.total) * 100));
        xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(`Model upload failed (${xhr.status}). Please try again.`)));
        xhr.onerror = () => reject(new Error('Model upload failed. Check your connection and try again.'));
        xhr.send(file);
      });
      return fetchWithAuth(`/admin/studio/${kind}/confirm`, { method: 'POST', body: JSON.stringify({ path: ticket.path, filename: file.name, size: file.size }) });
    }
    const form = new FormData();
    form.append('model', file);
    const response = await fetch(`${API_BASE}/admin/studio/${kind}/file`, { method: 'POST', headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}, body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Model upload failed');
    return data;
  },
  /** Upload one (already resized) JPEG to the private studio folder; returns its stored path. */
  uploadStudioPhoto: async (blob) => {
    const ticket = await fetchWithAuth('/admin/studio/photos/upload-url', { method: 'POST', body: JSON.stringify({ size: blob.size }) });
    if (ticket.mode === 'DIRECT') {
      const res = await fetch(ticket.upload_url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'false' }, body: blob });
      if (!res.ok) throw new Error(`Photo upload failed (${res.status}). Please try again.`);
      return ticket.path;
    }
    const form = new FormData();
    form.append('photo', blob, 'photo.jpg');
    const response = await fetch(`${API_BASE}/admin/studio/photos/file`, { method: 'POST', headers: authToken ? { Authorization: `Bearer ${authToken}` } : {}, body: form });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || 'Photo upload failed');
    return data.path;
  },
  /** A studio photo as a local object URL (local development, where photos need the admin token). */
  getStudioPhotoObjectUrl: async (url) => {
    const response = await fetch(url, { headers: authToken ? { Authorization: `Bearer ${authToken}` } : {} });
    if (!response.ok) throw new Error('Could not load the photo');
    return URL.createObjectURL(await response.blob());
  },
  saveStudioSpin: (kind, frames) => fetchWithAuth(`/admin/studio/spins/${kind}`, { method: 'PUT', body: JSON.stringify({ frames }) }),
  saveStudioPlacement: (kind, placement) => fetchWithAuth(`/admin/studio/${kind}/placement`, { method: 'PUT', body: JSON.stringify(placement) }),
  removeStudioModel: (kind) => fetchWithAuth(`/admin/studio/${kind}`, { method: 'DELETE' }),
  getAdjustments: (id) => fetchWithAuth(`/campaigns/${id}/adjustments`),
  resolveAdjustment: (id, adjustmentId, status, note) =>
    fetchWithAuth(`/campaigns/${id}/adjustments/${adjustmentId}/resolve`, { method: 'POST', body: JSON.stringify({ status, note }) }),
  // Campaign Features & Tracking Configuration (one per campaign).
  getFeatureCatalog: () => fetchWithAuth('/campaigns/feature-catalog'),
  getCampaignFeatures: (id) => fetchWithAuth(`/campaigns/${id}/features`),
  saveCampaignFeatures: (id, data) => fetchWithAuth(`/campaigns/${id}/features`, { method: 'PUT', body: JSON.stringify(data) }),
  resetCampaignFeatures: (id) => fetchWithAuth(`/campaigns/${id}/features`, { method: 'DELETE' }),
  getBrandKit: (id) => fetchWithAuth(`/campaigns/${id}/brand-kit`),
  updateBrandKit: (id, data) => fetchWithAuth(`/campaigns/${id}/brand-kit`, { method: 'PUT', body: JSON.stringify(data) }),
  addPickupLocation: (id, data) => fetchWithAuth(`/campaigns/${id}/pickup-locations`, { method: 'POST', body: JSON.stringify(data) }),
  updatePickupLocation: (id, locationId, data) =>
    fetchWithAuth(`/campaigns/${id}/pickup-locations/${locationId}`, { method: 'PUT', body: JSON.stringify(data) }),
  deletePickupLocation: (id, locationId) => fetchWithAuth(`/campaigns/${id}/pickup-locations/${locationId}`, { method: 'DELETE' }),
  updateRiderKit: (id, kitId, data) =>
    fetchWithAuth(`/campaigns/${id}/brand-kit/riders/${kitId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  excuseRiderDay: (id, assignmentId, day, reason, paid = false) =>
    fetchWithAuth(`/campaigns/${id}/riders/${assignmentId}/excuse`, { method: 'POST', body: JSON.stringify({ day, reason, paid }) }),
  getCampaignTerms: (id) => fetchWithAuth(`/campaigns/${id}/terms`),
  getStandardTerms: () => fetchWithAuth('/campaigns/standard-terms'),
  publishCampaignTerms: (id, data) => fetchWithAuth(`/campaigns/${id}/terms`, { method: 'POST', body: JSON.stringify(data) }),
  markKitReturned: (id, kitId) => fetchWithAuth(`/campaigns/${id}/brand-kit/riders/${kitId}/return`, { method: 'POST' }),
  shareCampaign: (id, enabled) => fetchWithAuth(`/campaigns/${id}/share`, { method: 'POST', body: JSON.stringify({ enabled }) }),
  getActivityLog: (id) => fetchWithAuth(`/campaigns/${id}/activity-log`),
  getCampaignSnapshot: (id) => fetchWithAuth(`/campaigns/${id}/snapshot`),

  // AI sales command centre (admins). The AI never sees or quotes prices.
  salesOverview: () => fetchWithAuth('/admin/sales/overview'),
  salesUpdateLead: (id, changes) => fetchWithAuth(`/admin/sales/leads/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ changes }) }),
  salesAddLead: (lead) => fetchWithAuth('/admin/sales/leads', { method: 'POST', body: JSON.stringify(lead) }),
  salesImport: (leads) => fetchWithAuth('/admin/sales/import', { method: 'POST', body: JSON.stringify({ leads }) }),
  salesStartConvo: (body) => fetchWithAuth('/admin/sales/convos', { method: 'POST', body: JSON.stringify(body) }),
  salesBrandMessage: (id, text, sender) => fetchWithAuth(`/admin/sales/convos/${encodeURIComponent(id)}/brand-message`, { method: 'POST', body: JSON.stringify({ text, sender }) }),
  salesLogSent: (id, text) => fetchWithAuth(`/admin/sales/convos/${encodeURIComponent(id)}/sent`, { method: 'POST', body: JSON.stringify({ text }) }),
  salesRedraft: (id, sender) => fetchWithAuth(`/admin/sales/convos/${encodeURIComponent(id)}/draft`, { method: 'POST', body: JSON.stringify({ sender }) }),
  salesUpdateConvo: (id, patch) => fetchWithAuth(`/admin/sales/convos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  salesCreateBrief: (convoId) => fetchWithAuth('/admin/sales/briefs', { method: 'POST', body: JSON.stringify({ convoId }) }),
  salesUpdateBrief: (id, patch) => fetchWithAuth(`/admin/sales/briefs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  salesSaveKnowledge: (kb) => fetchWithAuth('/admin/sales/knowledge', { method: 'PUT', body: JSON.stringify(kb) }),
  // Website enquiries (leads)
  // Redeem Offer: guests' rider photos (private), approval creates the brand voucher.
  getOfferSubmissions: (params = {}) => {
    const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null && v !== false)).toString();
    return fetchWithAuth(`/admin/offers/submissions${q ? `?${q}` : ''}`);
  },
  getOfferSubmission: (id) => fetchWithAuth(`/admin/offers/submissions/${id}`),
  getOfferPhotoUrl: async (id, stamped = false) => {
    const response = await fetch(`${API_BASE}/admin/offers/submissions/${id}/photo${stamped ? '?stamped=true' : ''}`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Could not load the photo');
    return URL.createObjectURL(await response.blob());
  },
  approveOfferSubmission: (id, campaignId, riderId) =>
    fetchWithAuth(`/admin/offers/submissions/${id}/approve`, { method: 'POST', body: JSON.stringify({ campaign_id: campaignId, rider_id: riderId || null }) }),
  rejectOfferSubmission: (id, reason) => fetchWithAuth(`/admin/offers/submissions/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }),
  flagOfferSubmission: (id, suspicious, note) =>
    fetchWithAuth(`/admin/offers/submissions/${id}/flag`, { method: 'POST', body: JSON.stringify({ suspicious, note: note || null }) }),
  getCampaignOffer: (campaignId) => fetchWithAuth(`/admin/offers/campaigns/${campaignId}`),
  saveCampaignOffer: (campaignId, offer) => fetchWithAuth(`/admin/offers/campaigns/${campaignId}`, { method: 'PUT', body: JSON.stringify(offer) }),

  getEnquiries: (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return fetchWithAuth(`/admin/enquiries${query ? `?${query}` : ''}`);
  },
  updateEnquiry: (id, changes) => fetchWithAuth(`/admin/enquiries/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),
  getEnquiryChat: (id) => fetchWithAuth(`/admin/enquiries/${id}/messages`),
  replyEnquiryChat: (id, body) => fetchWithAuth(`/admin/enquiries/${id}/messages`, { method: 'POST', body: JSON.stringify({ body }) }),
  convertEnquiry: (id, brandId) => fetchWithAuth(`/admin/enquiries/${id}/convert`, { method: 'POST', body: JSON.stringify({ brand_id: brandId || null }) }),

  // Support chat (admin inbox)
  getSupportRealtime: () => fetchWithAuth('/admin/support/realtime'),
  getSupportAgents: () => fetchWithAuth('/admin/support/agents'),
  getSupportConversations: (params = {}) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
    return fetchWithAuth(`/admin/support/conversations${query ? `?${query}` : ''}`);
  },
  getSupportMessages: (id, beforeId) => fetchWithAuth(`/admin/support/conversations/${id}/messages${beforeId ? `?before_id=${beforeId}` : ''}`),
  sendSupportMessage: (id, message) => fetchWithAuth(`/admin/support/conversations/${id}/messages`, { method: 'POST', body: JSON.stringify({ message }) }),
  markSupportRead: (id) => fetchWithAuth(`/admin/support/conversations/${id}/read`, { method: 'POST' }),
  updateSupportConversation: (id, changes) => fetchWithAuth(`/admin/support/conversations/${id}`, { method: 'PATCH', body: JSON.stringify(changes) }),

  getDeletionRequests: (status) => fetchWithAuth(`/admin/deletion-requests${status && status !== 'ALL' ? `?status=${status}` : ''}`),
  completeDeletionRequest: (id, note) =>
    fetchWithAuth(`/admin/deletion-requests/${id}/complete`, { method: 'POST', body: JSON.stringify({ note: note || null }) }),
  rejectDeletionRequest: (id, note) =>
    fetchWithAuth(`/admin/deletion-requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }),

  // Driver selfies are private: loaded with the admin token into a local object URL (the caller revokes it).
  getRiderConsents: (id) => fetchWithAuth(`/admin/riders/${id}/consents`),
  resetRiderPassword: (riderId) => fetchWithAuth(`/admin/riders/${riderId}/reset-password`, { method: 'POST' }),
  getRiderDocuments: (riderId) => fetchWithAuth(`/admin/riders/${riderId}/documents`),
  getRiderDocumentFile: async (riderId, docId) => {
    const response = await fetch(`${API_BASE}/admin/riders/${riderId}/documents/${docId}/file`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('Could not load the document');
    return response.blob();
  },
  reviewRiderDocument: (riderId, docId, approve, note) =>
    fetchWithAuth(`/admin/riders/${riderId}/documents/${docId}/${approve ? 'verify' : 'reject'}`, {
      method: 'POST',
      body: approve ? undefined : JSON.stringify({ note }),
    }),
  getRiderSelfieUrl: async (riderId) => {
    const response = await fetch(`${API_BASE}/admin/riders/${riderId}/selfie`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      cache: 'no-store',
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Could not load the selfie');
    return URL.createObjectURL(await response.blob());
  },

  // Export endpoints require the admin token, so download through fetch instead of opening the URL.
  downloadCampaignReport: async (id) => {
    const response = await fetch(`${API_BASE}/campaigns/${id}/export`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    });
    if (!response.ok) throw new Error('Could not export the campaign report');
    const disposition = response.headers.get('Content-Disposition') || '';
    const filename = (disposition.match(/filename=([^;]+)/) || [])[1] || `campaign_${id}.csv`;
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  },

  // Cities (top-bar city switcher)
  getCities: () => fetchWithAuth('/admin/cities'),
  addCity: (data) => fetchWithAuth('/admin/cities', { method: 'POST', body: JSON.stringify(data) }),
  updateCity: (id, data) => fetchWithAuth(`/admin/cities/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteCity: (id) => fetchWithAuth(`/admin/cities/${id}`, { method: 'DELETE' }),
  setRecordCity: (kind, id, cityId) =>
    fetchWithAuth('/admin/cities/assign', { method: 'PUT', body: JSON.stringify({ kind, id, city_id: cityId ? Number(cityId) : null }) }),

  // CSV exports need the admin token, so they download through fetch.
  downloadRidersExport: () => downloadFile('/reports/export/riders', 'riders.csv'),
  downloadPaymentsExport: () => downloadFile('/reports/export/payments', 'payments.csv'),
};

async function downloadFile(endpoint, fallbackName) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: { ...cityHeader(), ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) },
  });
  if (!response.ok) throw new Error('Could not download the export');
  const disposition = response.headers.get('Content-Disposition') || '';
  const filename = (disposition.match(/filename=\"?([^;"]+)/) || [])[1] || fallbackName;
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
