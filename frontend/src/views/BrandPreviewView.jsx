import React, { useEffect, useRef, useState } from 'react';
import { Download, Pause, Play, RotateCcw, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import markLight from '../assets/fr-mark-light.png';
import markDark from '../assets/fr-mark-dark.png';
import { api } from '../services/api';
import { toast } from '../components/Feedback';

const MODES = [
  ['rider', 'Rider Preview'],
  ['vehicle', 'Vehicle Preview'],
];
const VIEWS = [
  ['back', 'Back'],
  ['side', 'Side'],
  ['front', 'Front'],
];
const FLEXRIDERS = 'flexriders';
const isDark = (hex) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 <= 150;
};

const SLIDERS = {
  rider: [
    ['back_size', 'Back print size', 0.08, 0.35, 0.005],
    ['chest_size', 'Chest logo size', 0.02, 0.12, 0.002],
    ['chest_side', 'Chest logos: distance from centre', 0.02, 0.1, 0.002],
    ['back_height', 'Back print height (models without a skeleton)', 0.4, 0.9, 0.005],
    ['chest_height', 'Chest height (models without a skeleton)', 0.4, 0.9, 0.005],
    ['rotate_y', 'Turn person (°)', -180, 180, 1],
  ],
  pose: [
    ['seat_forward', 'Sitting position (back ↔ front)', -0.6, 0.4, 0.01],
    ['seat_lift', 'Sitting height', -0.2, 0.3, 0.005],
    ['lean', 'Lean forward (°)', 0, 45, 1],
    ['grip_forward', 'Hands: forward', 0, 0.9, 0.01],
    ['grip_height', 'Hands: height', 0.7, 1.4, 0.01],
    ['grip_width', 'Hands: apart', 0.4, 1.0, 0.01],
    ['peg_forward', 'Feet: forward', -0.4, 0.4, 0.01],
    ['peg_height', 'Feet: height', 0.15, 0.6, 0.01],
  ],
  bike: [['rotate_y', 'Turn bike (°)', -180, 180, 1]],
  vehicle: [
    ['flex_height', 'Back flex height', 0.2, 0.95, 0.005],
    ['flex_width', 'Back flex width', 0.3, 1.1, 0.005],
    ['flex_aspect', 'Back flex shape (wide ↔ tall)', 0.8, 3, 0.01],
    ['flex_inset', 'Back flex in / out', -0.3, 0.3, 0.005],
    ['side_length', 'Side flex length', 0.1, 0.6, 0.005],
    ['side_height', 'Side flex height', 0.08, 0.4, 0.005],
    ['side_z', 'Side flex position (back ↔ front)', 0.05, 0.6, 0.005],
    ['side_y', 'Side flex height above ground', 0.4, 0.95, 0.005],
    ['rotate_y', 'Turn model (°)', -180, 180, 1],
  ],
};
const TOGGLES = {
  rider: [['back_logo', 'Back'], ['chest_left', 'Left chest'], ['chest_right', 'Right chest'], ['tint_top', 'Colour the top in the T-shirt colour']],
  vehicle: [['flex_back', 'Back flex'], ['flex_left', 'Left side flex'], ['flex_right', 'Right side flex']],
};
const DEFAULTS = {
  rider: {
    facing: 'front', rotate_y: 0, back_logo: true, chest_left: true, chest_right: false,
    back_height: 0.7, back_size: 0.2, chest_height: 0.73, chest_size: 0.055, chest_side: 0.05,
    seat_forward: -0.18, seat_lift: 0, grip_forward: 0.3, grip_height: 1.1, grip_width: 0.68, peg_forward: 0.02, peg_height: 0.34, lean: 22, tint_top: true,
  },
  bike: { facing: 'back', rotate_y: 0 },
  vehicle: {
    facing: 'front', rotate_y: 0, flex_back: true, flex_left: true, flex_right: true,
    flex_height: 0.62, flex_width: 0.8, flex_aspect: 1.78, flex_inset: 0, side_length: 0.25, side_height: 0.2, side_z: 0.25, side_y: 0.7,
  },
};
const SLOTS = { rider: [['rider', 'Person'], ['bike', 'Bike']], vehicle: [['vehicle', 'Auto']] };
const plain = (s) => String(s || '').replace(/\s*\(https?:[^)]*\)/, '');

/** Admin-only 3D Brand Studio: a rider in the brand's T-shirt and a vehicle with the brand's rear flex, both
 *  rotatable 360°. Realistic GLB models are uploaded here (private storage, admins only); until then the
 *  built-in models are shown. The admin portal only opens for admin accounts, and the API refuses others. */
export default function BrandPreviewView({ embedded = false }) {
  const holder = useRef(null);
  const sceneRef = useRef(null);
  const uploadedUrl = useRef(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState('');
  const [brands, setBrands] = useState([]);
  const [brandId, setBrandId] = useState(FLEXRIDERS);
  const [wordmark, setWordmark] = useState('FLEXRIDERS');
  const [logo, setLogo] = useState('');
  const [shirtColor, setShirtColor] = useState('#102a56');
  const [flexColor, setFlexColor] = useState('#ffffff');
  const [tagline, setTagline] = useState('Advertise with us · flexriders.in');
  const [mode, setMode] = useState('rider');
  const [spin, setSpin] = useState(true);
  const [where, setWhere] = useState('road');
  const [driving, setDriving] = useState(true);
  const [off, setOff] = useState(false);
  const [models, setModels] = useState({ rider: null, bike: null, vehicle: null });
  const [placement, setPlacement] = useState(DEFAULTS);
  const [busy, setBusy] = useState('');
  const [credits, setCredits] = useState({ rider: null, bike: null, vehicle: null });

  useEffect(() => {
    api.getBrands().then((list) => setBrands(list || [])).catch(() => setBrands([]));
  }, []);

  // The 3D library loads only when this page opens, so the rest of the dashboard stays fast.
  useEffect(() => {
    let disposed = false;
    import('../components/brand3d/scene')
      .then(({ createBrandScene }) => {
        if (disposed || !holder.current) return;
        sceneRef.current = createBrandScene(holder.current, { assetBase: import.meta.env.BASE_URL });
        sceneRef.current.setAutoRotate(true);
        setReady(true);
      })
      .catch(() => setFailed("The 3D studio couldn't start in this browser."));
    return () => {
      disposed = true;
      if (sceneRef.current) sceneRef.current.dispose();
      sceneRef.current = null;
      if (uploadedUrl.current) URL.revokeObjectURL(uploadedUrl.current);
    };
  }, []);

  const loadKind = async (kind, view) => {
    if (!sceneRef.current) return;
    if (!view) return sceneRef.current.loadModel(kind, null);
    setBusy(`Loading the ${kind} model…`);
    try {
      const blob = view.needs_auth ? await api.getStudioModelBlob(kind) : await (await fetch(view.url)).blob();
      const p = { ...DEFAULTS[kind], ...view.placement };
      setPlacement((prev) => ({ ...prev, [kind]: p }));
      await sceneRef.current.loadModel(kind, await blob.arrayBuffer(), p);
      setCredits((prev) => ({ ...prev, [kind]: sceneRef.current.credit(kind) }));
    } catch (err) {
      toast.error(`The ${kind} model couldn't be shown: ${err.message || 'invalid file'}`);
      await sceneRef.current.loadModel(kind, null);
    } finally {
      setBusy('');
    }
  };

  useEffect(() => {
    if (!ready) return;
    api
      .getStudio()
      .then(async (data) => {
        setModels(data);
        await loadKind('bike', data.bike);
        await loadKind('rider', data.rider);
        await loadKind('vehicle', data.vehicle);
      })
      .catch((err) => toast.error(err.message));
  }, [ready]);

  const flexriders = brandId === FLEXRIDERS;
  useEffect(() => {
    if (!ready) return;
    const shirtLogo = flexriders ? (isDark(shirtColor) ? markLight : markDark) : logo;
    const flexLogo = flexriders ? (isDark(flexColor) ? markLight : markDark) : logo;
    const r = placement.rider;
    const prints = { back: r.back_logo, chestLeft: r.chest_left, chestRight: r.chest_right };
    sceneRef.current.setBrand({ logo: shirtLogo, flexLogo, wordmark: wordmark.trim(), shirtColor, flexColor, tagline, prints, printColor: isDark(shirtColor) ? '#ffffff' : '#111111' });
  }, [ready, flexriders, logo, wordmark, shirtColor, flexColor, tagline, placement.rider.back_logo, placement.rider.chest_left, placement.rider.chest_right]);
  useEffect(() => {
    if (ready) sceneRef.current.setMode(mode);
  }, [ready, mode]);
  useEffect(() => {
    if (ready) sceneRef.current.setAutoRotate(where === 'studio' && spin);
  }, [ready, spin, where]);
  useEffect(() => {
    if (ready) sceneRef.current.setEnvironment(where);
  }, [ready, where]);
  useEffect(() => {
    if (ready) sceneRef.current.setDriving(driving);
  }, [ready, driving]);

  const pickBrand = (id) => {
    setBrandId(id);
    if (id === FLEXRIDERS) {
      setWordmark('FLEXRIDERS');
      setLogo('');
      setShirtColor('#102a56');
      setTagline('Advertise with us · flexriders.in');
      return;
    }
    const brand = brands.find((b) => String(b.id) === id);
    setWordmark(brand ? brand.name.toUpperCase() : 'YOUR BRAND');
    setLogo(brand && brand.logo ? brand.logo : '');
    setTagline('');
  };

  const uploadLogo = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast.error('Choose an image file (PNG with a transparent background works best).');
    if (uploadedUrl.current) URL.revokeObjectURL(uploadedUrl.current);
    uploadedUrl.current = URL.createObjectURL(file);
    if (flexriders) setBrandId('');
    setLogo(uploadedUrl.current);
  };

  const uploadModel = async (kind, e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.glb')) return toast.error('Choose a .glb file. FBX/OBJ models need converting to GLB first.');
    setBusy(`Uploading ${file.name}… 0%`);
    try {
      const view = await api.uploadStudioModel(kind, file, (pct) => setBusy(`Uploading ${file.name}… ${pct}%`));
      setModels((prev) => ({ ...prev, [kind]: view }));
      setMode(kind === 'vehicle' ? 'vehicle' : 'rider');
      await loadKind(kind, view);
      toast.success('Model uploaded. Adjust the logo placement if needed, then save it.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const removeModel = async (kind) => {
    if (!window.confirm(`Remove the uploaded ${kind} model? The built-in model will be shown instead.`)) return;
    try {
      await api.removeStudioModel(kind);
      setModels((prev) => ({ ...prev, [kind]: null }));
      setPlacement((prev) => ({ ...prev, [kind]: DEFAULTS[kind] }));
      await sceneRef.current.loadModel(kind, null);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const changePlacement = (kind, key, value) => {
    const next = { ...placement[kind], [key]: value };
    setPlacement((prev) => ({ ...prev, [kind]: next }));
    sceneRef.current && sceneRef.current.setPlacement(kind, next);
  };
  const savePlacement = async (kind) => {
    try {
      const view = await api.saveStudioPlacement(kind, placement[kind]);
      setModels((prev) => ({ ...prev, [kind]: view }));
      toast.success('Placement saved for every admin.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const download = () => {
    if (!sceneRef.current) return;
    const a = document.createElement('a');
    a.href = sceneRef.current.snapshot();
    a.download = `${(wordmark || 'brand').trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${mode}-preview.png`;
    a.click();
  };

  const label = (text, input) => (
    <label className="form-group">
      <span className="form-label">{text}</span>
      {input}
    </label>
  );

  return (
    <div className={embedded ? '' : 'page-container'}>
      <div className="page-header" style={embedded ? { display: 'none' } : undefined}>
        <div>
          <h1 className="page-title">3D Brand Studio</h1>
          <p className="page-subtitle">
            Inspect a rider in the branded T-shirt and a vehicle with the rear flex. Drag to rotate 360°, scroll or pinch to zoom. Admins only.
          </p>
        </div>
      </div>

      <div className="brand3d-layout">
        <div className="card brand3d-controls">
          {label(
            'Brand',
            <select className="form-input" value={brandId} onChange={(e) => pickBrand(e.target.value)}>
              <option value={FLEXRIDERS}>FlexRiders (our brand)</option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
              <option value="">Custom / not a customer yet</option>
            </select>
          )}
          {label('Text under the logo', <input className="form-input" value={wordmark} maxLength={40} onChange={(e) => setWordmark(e.target.value)} />)}
          <div className="form-group">
            <span className="form-label">Logo</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label className="btn-secondary" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                <Upload size={15} /> {flexriders ? 'Use another logo' : 'Upload logo'}
                <input type="file" accept="image/*" onChange={uploadLogo} style={{ display: 'none' }} />
              </label>
              {!flexriders && logo ? (
                <button className="btn-secondary" onClick={() => setLogo('')}>
                  Remove
                </button>
              ) : null}
            </div>
            <span style={{ fontSize: '0.75rem', color: '#64748B' }}>
              {flexriders ? 'Using the official FlexRiders logo.' : 'A logo you upload here stays on this computer.'}
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {label('T-shirt colour', <input className="form-input brand3d-color" type="color" value={shirtColor} onChange={(e) => setShirtColor(e.target.value)} />)}
            {label('Flex colour', <input className="form-input brand3d-color" type="color" value={flexColor} onChange={(e) => setFlexColor(e.target.value)} />)}
          </div>
          {label('Line on the flex', <input className="form-input" value={tagline} maxLength={60} onChange={(e) => setTagline(e.target.value)} placeholder="Now open in Sector 56" />)}

          <div className="brand3d-model">
            <span className="form-label">{mode === 'rider' ? 'Prints on the T-shirt' : 'Flexes on the auto'}</span>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {TOGGLES[mode].map(([key, text]) => (
                <label key={key} className="brand3d-facing">
                  <input type="checkbox" checked={!!placement[mode][key]} onChange={(e) => changePlacement(mode, key, e.target.checked)} /> {text}
                </label>
              ))}
            </div>
          </div>

          {SLOTS[mode].map(([kind, title]) => {
            const m = models[kind];
            const sliders = kind === 'rider' ? SLIDERS.rider.concat(models.bike ? SLIDERS.pose : []) : SLIDERS[kind];
            return (
              <div key={kind} className="brand3d-model">
                <span className="form-label">Realistic {title.toLowerCase()} (.glb)</span>
                {m ? (
                  <span style={{ fontSize: '0.8rem', color: '#334155' }}>
                    {m.filename} · {(m.size / 1048576).toFixed(1)} MB
                  </span>
                ) : (
                  <span style={{ fontSize: '0.78rem', color: '#64748B' }}>
                    {kind === 'bike' ? 'Upload a bike and the person sits on it.' : 'Showing the built-in model. Upload a realistic .glb (max 50 MB).'}
                  </span>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <label className="btn-secondary" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                    <Upload size={15} /> {m ? 'Replace' : 'Upload .glb'}
                    <input type="file" accept=".glb,model/gltf-binary" onChange={(e) => uploadModel(kind, e)} style={{ display: 'none' }} disabled={!!busy} />
                  </label>
                  {m ? (
                    <button className="btn-secondary" onClick={() => removeModel(kind)} aria-label={`Remove ${title}`} title={`Remove ${title}`}>
                      <Trash2 size={15} />
                    </button>
                  ) : null}
                </div>
                {m ? (
                  <details className="brand3d-sliders">
                    <summary>Adjust {title.toLowerCase()}</summary>
                    <label className="brand3d-facing">
                      <input type="checkbox" checked={placement[kind].facing === 'back'} onChange={(e) => changePlacement(kind, 'facing', e.target.checked ? 'back' : 'front')} />
                      {title} faces the other way
                    </label>
                    {sliders.map(([key, text, min, max, step]) => (
                      <label key={key} className="brand3d-slider">
                        <span>{text}</span>
                        <input type="range" min={min} max={max} step={step} value={placement[kind][key]} onChange={(e) => changePlacement(kind, key, Number(e.target.value))} />
                      </label>
                    ))}
                    <button className="btn-primary" onClick={() => savePlacement(kind)}>
                      Save for every admin
                    </button>
                  </details>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="card brand3d-stage-card">
          <div className="brand3d-toolbar">
            <div className="tab-chips">
              {MODES.map(([key, text]) => (
                <button key={key} className={mode === key ? 'active' : ''} onClick={() => setMode(key)}>
                  {text}
                </button>
              ))}
            </div>
            <div className="tab-chips">
              {[['road', 'On the road'], ['studio', 'Studio']].map(([key, text]) => (
                <button key={key} className={where === key ? 'active' : ''} onClick={() => setWhere(key)}>
                  {text}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
              {VIEWS.map(([key, text]) => (
                <button key={key} className="btn-secondary" onClick={() => sceneRef.current && sceneRef.current.setView(key)}>
                  {text}
                </button>
              ))}
              <button className="btn-secondary" onClick={() => sceneRef.current && sceneRef.current.zoom(1)} aria-label="Zoom in" title="Zoom in">
                <ZoomIn size={15} />
              </button>
              <button className="btn-secondary" onClick={() => sceneRef.current && sceneRef.current.zoom(-1)} aria-label="Zoom out" title="Zoom out">
                <ZoomOut size={15} />
              </button>
              {(models.rider && (mode === 'vehicle' ? models.vehicle : models.bike)) ? (
                <button
                  className="btn-primary"
                  onClick={() => {
                    if (sceneRef.current && sceneRef.current.getOff(!off)) setOff(!off);
                  }}
                >
                  {off ? 'Get on' : 'Get off'}
                </button>
              ) : null}
              {where === 'road' ? (
                <button className="btn-secondary" onClick={() => setDriving((d) => !d)} aria-label={driving ? 'Stop driving' : 'Drive'} title={driving ? 'Stop driving' : 'Drive'}>
                  {driving ? <Pause size={15} /> : <Play size={15} />}
                </button>
              ) : (
                <button className="btn-secondary" onClick={() => setSpin((s) => !s)} aria-label={spin ? 'Stop rotating' : 'Rotate'} title={spin ? 'Stop rotating' : 'Rotate'}>
                  {spin ? <Pause size={15} /> : <Play size={15} />}
                </button>
              )}
              <button className="btn-secondary" onClick={() => sceneRef.current && sceneRef.current.setView('back')} aria-label="Reset camera" title="Reset camera">
                <RotateCcw size={15} />
              </button>
              <button className="btn-primary" onClick={download} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                <Download size={15} /> PNG
              </button>
            </div>
          </div>
          <div ref={holder} className="brand3d-stage" onPointerDown={() => setSpin(false)}>
            {!ready ? <div className="brand3d-loading">{failed || 'Loading the 3D studio…'}</div> : null}
            {busy ? <div className="brand3d-busy">{busy}</div> : null}
          </div>
          {SLOTS[mode].some(([k]) => models[k] && credits[k]) ? (
            <p className="brand3d-credit">
              3D models:{' '}
              {SLOTS[mode]
                .filter(([k]) => models[k] && credits[k])
                .map(([k]) => (
                  <span key={k}>
                    {credits[k].source ? <a href={credits[k].source} target="_blank" rel="noreferrer">{credits[k].title || 'model'}</a> : credits[k].title} by {plain(credits[k].author)} ({plain(credits[k].license)}
                    {credits[k].modified ? ', adapted by FlexRiders' : ''}){' '}
                  </span>
                ))}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
