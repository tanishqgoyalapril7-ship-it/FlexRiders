import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../../services/api';
import { toast } from '../Feedback';
import { resizeJpeg } from './photos';

const KINDS = [
  ['rider', 'Rider 360°'],
  ['vehicle', 'Auto 360°'],
];
const natural = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/** Real 360° view, like car websites: 24-36 photos taken walking around a rider or an auto, played as you
 *  drag. Photos are private (admins only). */
export default function SpinStudio({ spins, needsAuth, onSaved }) {
  const [kind, setKind] = useState('rider');
  const [frames, setFrames] = useState([]); // displayable URLs
  const [loaded, setLoaded] = useState(0);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState([0, 0]);
  const [busy, setBusy] = useState('');
  const stageRef = useRef(null);
  const objectUrls = useRef([]);
  const urls = spins[kind] || [];

  // Load (and preload) every frame, so spinning is instant.
  useEffect(() => {
    let cancelled = false;
    objectUrls.current.forEach((u) => URL.revokeObjectURL(u));
    objectUrls.current = [];
    setFrames([]);
    setLoaded(0);
    setIndex(0);
    setZoom(1);
    setPan([0, 0]);
    (async () => {
      const list = [];
      for (const url of urls) {
        if (cancelled) return;
        try {
          const src = needsAuth ? await api.getStudioPhotoObjectUrl(url) : url;
          if (needsAuth) objectUrls.current.push(src);
          await new Promise((resolve) => {
            const img = new Image();
            img.onload = img.onerror = resolve;
            img.src = src;
          });
          list.push(src);
          if (!cancelled) setLoaded(list.length);
        } catch {
          // A missing frame is skipped
        }
      }
      if (!cancelled) setFrames(list);
    })();
    return () => {
      cancelled = true;
    };
  }, [kind, urls.join('|')]);

  useEffect(() => {
    if (!playing || frames.length < 2) return undefined;
    const t = setInterval(() => setIndex((i) => (i + 1) % frames.length), 90);
    return () => clearInterval(t);
  }, [playing, frames.length]);

  const onPointerDown = (e) => {
    if (!frames.length) return;
    setPlaying(false);
    const rect = stageRef.current.getBoundingClientRect();
    const x0 = e.clientX;
    const y0 = e.clientY;
    const start = index;
    const pan0 = pan;
    const move = (ev) => {
      if (zoom > 1) {
        setPan([pan0[0] + (ev.clientX - x0) / rect.width, pan0[1] + (ev.clientY - y0) / rect.height]);
        return;
      }
      const steps = Math.round(((ev.clientX - x0) / rect.width) * frames.length * 1.2);
      setIndex((((start - steps) % frames.length) + frames.length) % frames.length);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const upload = async (e) => {
    const files = Array.from(e.target.files || []).sort(natural);
    e.target.value = '';
    if (!files.length) return;
    if (files.length < 8) return toast.error('Choose at least 8 photos (24-36 is best) taken all the way around.');
    if (files.length > 72) return toast.error('Choose at most 72 photos.');
    const paths = [];
    try {
      for (const [i, file] of files.entries()) {
        setBusy(`Uploading photo ${i + 1} of ${files.length}…`);
        const { blob } = await resizeJpeg(file, 1600, 0.85);
        paths.push(await api.uploadStudioPhoto(blob));
      }
      setBusy('Saving…');
      await api.saveStudioSpin(kind, paths);
      toast.success('360° view saved.');
      onSaved && onSaved();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm('Delete this 360° view and its photos?')) return;
    try {
      await api.saveStudioSpin(kind, []);
      onSaved && onSaved();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const ready = frames.length > 0;
  return (
    <div className="card brand3d-stage-card">
      <div className="brand3d-toolbar">
        <div className="tab-chips">
          {KINDS.map(([key, text]) => (
            <button key={key} className={kind === key ? 'active' : ''} onClick={() => setKind(key)}>
              {text}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 'auto' }}>
          {ready ? (
            <>
              <button className="btn-secondary" onClick={() => setZoom((z) => Math.min(3, z + 0.5))} aria-label="Zoom in" title="Zoom in">
                <ZoomIn size={15} />
              </button>
              <button className="btn-secondary" onClick={() => { setZoom((z) => Math.max(1, z - 0.5)); if (zoom <= 1.5) setPan([0, 0]); }} aria-label="Zoom out" title="Zoom out">
                <ZoomOut size={15} />
              </button>
              <button className="btn-secondary" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Stop' : 'Spin'} title={playing ? 'Stop' : 'Spin'}>
                {playing ? <Pause size={15} /> : <Play size={15} />}
              </button>
              <button className="btn-secondary" onClick={() => { setIndex(0); setZoom(1); setPan([0, 0]); }} aria-label="Reset view" title="Reset view">
                <RotateCcw size={15} />
              </button>
            </>
          ) : null}
          <label className="btn-secondary" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
            <Upload size={15} /> {urls.length ? 'Replace photos' : 'Upload photos'}
            <input type="file" accept="image/*" multiple onChange={upload} style={{ display: 'none' }} disabled={!!busy} />
          </label>
          {urls.length ? (
            <button className="btn-secondary" onClick={remove} aria-label="Delete 360° view" title="Delete 360° view">
              <Trash2 size={15} />
            </button>
          ) : null}
        </div>
      </div>
      <div ref={stageRef} className="spin-stage" onPointerDown={onPointerDown}>
        {ready ? (
          <>
            <img
              src={frames[index]}
              alt={`${kind === 'rider' ? 'Rider' : 'Auto'}, view ${index + 1} of ${frames.length}`}
              draggable={false}
              style={{ transform: `translate(${pan[0] * 100}%, ${pan[1] * 100}%) scale(${zoom})` }}
            />
            <span className="spin-count">
              {index + 1} / {frames.length} · drag to turn{zoom > 1 ? ' (zoomed: drag to move)' : ''}
            </span>
          </>
        ) : urls.length ? (
          <div className="brand3d-loading">Loading photos… {loaded} / {urls.length}</div>
        ) : (
          <div className="mock-empty" style={{ margin: 'auto', maxWidth: 560 }}>
            <h3>Make a real 360° view</h3>
            <ol>
              <li>Park the bike (rider sitting on it, in the FlexRiders T-shirt) or the auto (with the flex) in an open, evenly lit place.</li>
              <li>Hold the phone at chest height, landscape, zoomed out, with the subject in the middle.</li>
              <li>Walk a full circle around it at the same distance, taking a photo every small step: <b>24-36 photos</b>.</li>
              <li>Upload them all here at once (they're put in order by file name, which is the order you took them).</li>
            </ol>
          </div>
        )}
        {busy ? <div className="mock-busy">{busy}</div> : null}
      </div>
    </div>
  );
}
