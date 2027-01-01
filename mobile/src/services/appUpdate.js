// Google Play in-app updates.
// - A newer version on Play: Google's own "Update available" prompt; it downloads in the background and the
//   app offers a restart when it's ready (the rider can say "Later").
// - A version the server no longer supports (app-config android_min_version_code is above this build):
//   Google's full-screen update, or, if that can't start, a prompt that only opens the Play Store.
// Only in Android release builds installed from Play; silent everywhere else.
import { Alert, Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as InAppUpdates from 'expo-in-app-updates';
import { mobileApi } from './api';

const PACKAGE = 'com.flexriders.app';
const RECHECK_MS = 6 * 60 * 60 * 1000; // Optional updates: at most one check every 6 hours

let lastCheck = 0;
let running = false;
let updateRequired = false; // Remembered so a rider who backs out is asked again on return
let alertOpen = false;
let listenersAdded = false;

const installedVersionCode = () => Number(Application.nativeBuildVersion) || 0;

const openStore = () =>
  Linking.openURL(`market://details?id=${PACKAGE}`).catch(() =>
    Linking.openURL(`https://play.google.com/store/apps/details?id=${PACKAGE}`).catch(() => {})
  );

const showAlert = (title, message, buttons, cancelable) => {
  if (alertOpen) return;
  alertOpen = true;
  const done = (fn) => () => {
    alertOpen = false;
    if (fn) fn();
  };
  Alert.alert(
    title,
    message,
    buttons.map((b) => ({ ...b, onPress: done(b.onPress) })),
    { cancelable, onDismiss: done() }
  );
};

const askRestart = (t) =>
  showAlert(
    t('Update ready'),
    t('The new version of FlexRiders has downloaded. Restart the app to finish updating.'),
    [
      { text: t('Later'), style: 'cancel' },
      { text: t('Restart now'), onPress: () => InAppUpdates.completeUpdate().catch(() => {}) },
    ],
    true
  );

const askStoreUpdate = (t) =>
  showAlert(
    t('Update required'),
    t('This version of FlexRiders no longer works. Please update the app from the Play Store to continue.'),
    [{ text: t('Update'), onPress: openStore }],
    false
  );

const addListeners = (t) => {
  if (listenersAdded) return;
  listenersAdded = true;
  InAppUpdates.addUpdateListener('updateDownloaded', () => askRestart(t));
  // Backing out of a required update: ask again right away.
  InAppUpdates.addUpdateListener('updateCancelled', () => {
    if (updateRequired) askStoreUpdate(t);
  });
};

// Called when the app opens and each time it comes back to the foreground.
export async function checkForAppUpdate(t) {
  if (Platform.OS !== 'android' || __DEV__ || running) return;
  if (!updateRequired && Date.now() - lastCheck < RECHECK_MS) return;
  running = true;
  lastCheck = Date.now();
  try {
    addListeners(t);
    let minCode = 0;
    try {
      const config = await mobileApi.getAppConfig();
      minCode = Number(config.android_min_version_code) || 0;
    } catch (e) {
      // No connection: optional updates only.
    }
    const current = installedVersionCode();
    updateRequired = current > 0 && minCode > current;

    let info = null;
    try {
      info = await InAppUpdates.checkForUpdate();
    } catch (e) {
      // Not installed from Play (or Play unavailable): Google's flow can't run here.
    }
    if (info && info.readyToInstall) {
      askRestart(t);
      return;
    }
    if (updateRequired) {
      const started =
        info && info.updateAvailable && info.immediateAllowed !== false
          ? await InAppUpdates.startUpdate(true).catch(() => false)
          : false;
      if (!started) askStoreUpdate(t);
      return;
    }
    if (info && (info.updateAvailable || info.updateInProgress) && info.flexibleAllowed !== false) {
      await InAppUpdates.startUpdate(false, { autoComplete: false }).catch(() => false);
    }
  } finally {
    running = false;
  }
}
