import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import { toast } from '../components/Feedback';
import SpinStudio from '../components/studio/SpinStudio';
import BrandPreviewView from './BrandPreviewView';

const TABS = [
  ['3d', '3D'],
  ['spin', '360° spin'],
];

/** Admin-only Brand Studio: the 3D rider / auto (on a Gurugram road or in the studio) and real 360° photo
 *  spins. Only admin accounts can open the admin portal, and every studio file is private (admins only). */
export default function BrandStudioView() {
  const [tab, setTab] = useState('3d');
  const [studio, setStudio] = useState(null);

  const reload = useCallback(() => {
    api
      .getStudio()
      .then(setStudio)
      .catch((err) => toast.error(err.message));
  }, []);
  useEffect(() => {
    if (tab === 'spin') reload();
  }, [tab, reload]);

  return (
    <div className="page-container">
      <div className="page-header">
        <div>
          <h1 className="page-title">Brand Studio</h1>
          <p className="page-subtitle">Realistic previews of a brand on our riders and autos, for pitching to brands. Admins only.</p>
        </div>
        <div className="tab-chips">
          {TABS.map(([key, label]) => (
            <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === '3d' ? (
        <BrandPreviewView embedded />
      ) : !studio ? (
        <div className="card" style={{ color: '#94A3B8' }}>Loading the studio…</div>
      ) : (
        <SpinStudio spins={studio.spins || { rider: [], vehicle: [] }} needsAuth={studio.photos_need_auth} onSaved={reload} />
      )}
    </div>
  );
}
