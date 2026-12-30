// Private images (selfies, documents, customer photos) need the user's login. On Android (new architecture)
// <Image source={{ headers }}> can drop the Authorization header, which leaves the image empty, so the image
// is fetched with the login and shown as data. Loaded images are kept for this session, so going back to a
// screen doesn't download them again.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE_URL, getAuthToken } from '../services/api';

const cache = new Map(); // url -> data URI
const MAX_CACHED = 60;

async function load(url) {
  const res = await fetch(`${API_BASE_URL}${url}`, { headers: { Authorization: `Bearer ${getAuthToken()}` } });
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
  cache.set(url, data);
  return data;
}

/** <Image> for an API path that needs the login, e.g. "/riders/me/selfie". `fallback` replaces the
 *  default icon when the image can't be loaded; `onError` is called then too. */
export default function AuthedImage({ url, style, resizeMode, onError, fallback = null }) {
  const [uri, setUri] = useState(() => cache.get(url) || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const cached = cache.get(url);
    setUri(cached || null);
    setFailed(false);
    if (!cached && url) {
      load(url)
        .then((data) => alive && setUri(data))
        .catch(() => {
          if (!alive) return;
          setFailed(true);
          if (onError) onError();
        });
    }
    return () => {
      alive = false;
    };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  if (uri) return <Image source={{ uri }} style={style} resizeMode={resizeMode} />;
  if (failed && fallback) return fallback;
  return (
    <View style={[style, { alignItems: 'center', justifyContent: 'center' }]}>
      {failed ? <Ionicons name="image-outline" size={24} color="#94a3b8" /> : <ActivityIndicator color="#94a3b8" />}
    </View>
  );
}
