/**
 * Campaign route recording: real GPS fixes, collected only between "Start Route" and "End Route"
 * on a campaign day, queued on the phone and uploaded in batches (nothing is lost without signal).
 *
 * Background recording (screen off / app in background) is used when the rider allows it;
 * otherwise the route records while the app is open.
 */
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { API_BASE_URL, getAuthToken, loadStoredToken } from './api';

const TASK_NAME = 'sr-campaign-route';
const STATE_KEY = 'sr_route_state';
const QUEUE_KEY = 'sr_route_queue';
const MAX_QUEUE = 5000;
const BATCH = 500;

let foregroundWatch = null;
let lastForegroundFlush = 0;
let flushing = false;

// India Standard Time date (routes belong to one campaign day).
export const istDate = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

const toPoint = (loc) => ({
  latitude: loc.coords.latitude,
  longitude: loc.coords.longitude,
  accuracy: loc.coords.accuracy,
  recorded_at: new Date(loc.timestamp).toISOString(),
});

export async function getRouteState() {
  try {
    return JSON.parse((await AsyncStorage.getItem(STATE_KEY)) || 'null');
  } catch {
    return null;
  }
}

// A damaged queue is dropped rather than breaking every later location update.
async function readQueue() {
  try {
    const queue = JSON.parse((await AsyncStorage.getItem(QUEUE_KEY)) || '[]');
    return Array.isArray(queue) ? queue : [];
  } catch {
    return [];
  }
}

async function enqueue(points) {
  if (!points.length) return;
  const queue = await readQueue();
  const next = queue.concat(points).slice(-MAX_QUEUE);
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
}

async function handleLocations(locations) {
  const state = await getRouteState();
  if (!state || state.paused) return; // Nothing is recorded while paused
  if (state.day !== istDate()) {
    await stopRoute(); // The campaign day is over
    return;
  }
  await enqueue(locations.map(toPoint));
}

// Background updates arrive here even when the app isn't on screen.
TaskManager.defineTask(TASK_NAME, async ({ data, error }) => {
  if (error || !data || !data.locations) return;
  try {
    await handleLocations(data.locations);
    await flushRoute();
  } catch {
    // Storage full or unavailable: skip this batch, the next update tries again
  }
});

/** Uploads queued points. Returns false if the server says this rider can't record (route is stopped). */
export async function flushRoute() {
  if (flushing) return true;
  flushing = true;
  try {
    const state = await getRouteState();
    let queue = await readQueue();
    const campaignId = state ? state.campaignId : null;
    if (!campaignId || !queue.length) return true;
    const token = getAuthToken() || (await loadStoredToken());
    if (!token) return true;
    while (queue.length) {
      const batch = queue.slice(0, BATCH);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(`${API_BASE_URL}/riders/me/campaigns/${campaignId}/route-points`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ points: batch }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        // Not active in this campaign any more (or logged out): stop and discard.
        await AsyncStorage.removeItem(QUEUE_KEY);
        await stopRoute();
        return false;
      }
      if (!res.ok) return true; // Server busy: try again on the next flush
      queue = queue.slice(batch.length);
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    }
    return true;
  } catch {
    return true; // Offline: points stay queued
  } finally {
    flushing = false;
  }
}

// How often to ask for a fix: the campaign's "Location update frequency" (15 s before it was configurable).
// Android and iOS treat it as a hint and may deliver fixes less often (screen off, battery saver).
const intervalMs = (state) => Math.max(15, Number((state && state.intervalSec) || 15)) * 1000;

function backgroundOptions(state) {
  return {
    accuracy: Location.Accuracy.High,
    timeInterval: intervalMs(state),
    distanceInterval: 20,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Recording your campaign route',
      notificationBody: 'Your location is shared with FlexRiders until you end the route.',
    },
  };
}

async function startForegroundWatch(state) {
  if (foregroundWatch) return;
  foregroundWatch = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.High, timeInterval: intervalMs(state || (await getRouteState())), distanceInterval: 20 },
    (loc) =>
      handleLocations([loc]).then(() => {
        // Upload while recording in the foreground too (at most every 30 s), so the admin map stays current
        // whichever screen the rider is on.
        if (Date.now() - lastForegroundFlush > 30000) {
          lastForegroundFlush = Date.now();
          flushRoute();
        }
      })
  );
}

/** True when "Allow all the time" is already granted (no disclosure needed before starting). */
export async function hasBackgroundPermission() {
  try {
    return (await Location.getBackgroundPermissionsAsync()).status === 'granted';
  } catch {
    return false;
  }
}

/** The notice shown before Start (Google Play requires it before background location is requested).
 *  Says exactly what this campaign collects and who sees it. */
export function routeDisclosure(features) {
  const background = !features || features.background_tracking !== false;
  const sharedWith =
    features && features.brand_sees_route === false
      ? 'The route is seen only by the FlexRiders team, to verify your campaign riding.'
      : "The route is shared with the FlexRiders team and this campaign's brand to verify your campaign riding.";
  if (!background) {
    return {
      background,
      message:
        'FlexRiders records your location while the app is open, from the moment you tap Start until you tap Stop ' +
        `(or the campaign day ends). ${sharedWith} Nothing is recorded when the app is closed or at other times.`,
    };
  }
  return {
    background,
    message:
      'FlexRiders collects your location to record your campaign route, even when the app is closed or not in use, ' +
      `from the moment you tap Start until you tap Stop (or the campaign day ends). ${sharedWith} ` +
      'It is never collected in the background at other times.\n\n' +
      'On the next screen, choose "Allow all the time" to keep recording with the screen off. ' +
      'If you don’t, the route records only while the app is open.',
  };
}

/** Starts recording today's route. Throws with a readable message if location isn't allowed.
 *  askBackground: the rider has seen the in-app disclosure and agreed to screen-off recording.
 *  features: the campaign's settings (background_tracking, tracking_interval_sec); a campaign with
 *  background tracking off records only while the app is open, and background permission is never asked. */
export async function startRoute(campaignId, { askBackground = true, features = null } = {}) {
  const allowBackground = !features || features.background_tracking !== false;
  const intervalSec = (features && features.tracking_interval_sec) || 15;
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') {
    throw new Error('Location access is needed to record your route. Allow it in Settings.');
  }
  // Permission alone isn't enough: with the Location switch off no fix ever arrives.
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
    if (Platform.OS === 'android') await Location.enableNetworkProviderAsync().catch(() => {});
    if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
      throw new Error('Turn on Location on your phone to record your route.');
    }
  }
  // Leftover points from an earlier session never belong to this route.
  await AsyncStorage.removeItem(QUEUE_KEY);
  // Save the route first so the very first fixes are kept.
  const state = { campaignId, day: istDate(), startedAt: new Date().toISOString(), mode: 'foreground', intervalSec, allowBackground };
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
  let mode = 'foreground';
  if (allowBackground) {
    try {
      // Only ever asked after the rider agreed to the disclosure shown before Start.
      const bg = askBackground ? await Location.requestBackgroundPermissionsAsync() : await Location.getBackgroundPermissionsAsync();
      if (bg.status === 'granted') {
        await Location.startLocationUpdatesAsync(TASK_NAME, backgroundOptions(state));
        mode = 'background';
      }
    } catch {
      mode = 'foreground'; // Background updates not available (e.g. Expo Go): record while the app is open
    }
  }
  if (mode === 'foreground') await startForegroundWatch(state);
  state.mode = mode;
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(state));
  return state;
}

/** Ends the route and uploads what's left. */
export async function stopRoute() {
  const state = await getRouteState();
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK_NAME)) await Location.stopLocationUpdatesAsync(TASK_NAME);
  } catch {
    // Not running
  }
  if (foregroundWatch) {
    foregroundWatch.remove();
    foregroundWatch = null;
  }
  if (state) {
    await flushRoute();
    await AsyncStorage.removeItem(STATE_KEY);
  }
}

/** On app start: resume a foreground route after a reload, or end one from a previous day. */
export async function resumeRoute() {
  const state = await getRouteState();
  if (!state) return null;
  if (state.day !== istDate()) {
    await stopRoute();
    return null;
  }
  if (state.mode === 'foreground' && !state.paused) await startForegroundWatch(state);
  return state;
}

/** Pause: stops location updates but keeps today's route (and its queued points) for Resume. */
export async function pauseRoute() {
  const state = await getRouteState();
  if (!state || state.paused) return state;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(TASK_NAME)) await Location.stopLocationUpdatesAsync(TASK_NAME);
  } catch {
    // Not running
  }
  if (foregroundWatch) {
    foregroundWatch.remove();
    foregroundWatch = null;
  }
  await flushRoute();
  const next = { ...state, paused: true };
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(next));
  return next;
}

/** Resume a paused route in the same mode (background if it was allowed, otherwise while the app is open). */
export async function unpauseRoute() {
  const state = await getRouteState();
  if (!state || !state.paused) return state;
  if (state.day !== istDate()) {
    await stopRoute();
    return null;
  }
  if (!(await Location.hasServicesEnabledAsync().catch(() => true))) {
    throw new Error('Turn on Location on your phone to resume your route.');
  }
  let mode = 'foreground';
  if (state.mode === 'background') {
    try {
      await Location.startLocationUpdatesAsync(TASK_NAME, backgroundOptions(state));
      mode = 'background';
    } catch {
      mode = 'foreground';
    }
  }
  if (mode === 'foreground') await startForegroundWatch(state);
  const next = { ...state, paused: false, mode };
  await AsyncStorage.setItem(STATE_KEY, JSON.stringify(next));
  return next;
}
