import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStyles, useTheme } from '../theme';
import { brandColor, formatINR } from '../utils';
import WebMapView from './WebMapView';

const slotsText = (c) => (c.remaining_slots > 0 ? `${c.remaining_slots} slot${c.remaining_slots === 1 ? '' : 's'}` : 'Full');

// react-native-maps (Apple Maps) on iOS. Android uses WebMapView (OpenStreetMap tiles in a WebView): Google
// Maps on Android needs an API key and shows a black map without one, in Expo Go and in release builds.
let MapView = null;
let Marker = null;
let Circle = null;
try {
  const Maps = require('react-native-maps');
  MapView = Maps.default || Maps;
  Marker = Maps.Marker;
  Circle = Maps.Circle;
} catch (e) {
  MapView = null;
}

const GURUGRAM = { latitude: 28.4595, longitude: 77.0266, latitudeDelta: 0.14, longitudeDelta: 0.14 };

const regionAround = (points) => {
  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max((maxLat - minLat) * 1.6, 0.03),
    longitudeDelta: Math.max((maxLng - minLng) * 1.6, 0.03),
  };
};

/** Real map of the rider's location and nearby campaign targets. Markers show each campaign's real
 * payout and remaining slots; tapping one calls onSelect(campaign). Nothing is drawn without coordinates. */
// Google "night"-style map for Android (iOS uses Apple Maps' own dark appearance).
const DARK_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1d2433' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8ea0c0' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1d2433' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2c3a55' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3b4d72' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1830' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#222c40' }] },
  { featureType: 'transit', stylers: [{ visibility: 'off' }] },
];

export default function CampaignMapView({ campaigns = [], myLocation, workingAreas = [], height = 300, selectedId, onSelect = () => {}, dark = false, fullBleed = false, bottomInset = 12, topInset = 0 }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const mapRef = useRef(null);
  const [ready, setReady] = useState(false);
  // Map look, switched by the rider: light street map (default), satellite, or night.
  const [mode, setMode] = useState('standard');
  const MODES = [
    ['standard', 'Map', 'map-outline'],
    ['satellite', 'Satellite', 'earth-outline'],
    ['night', 'Night', 'moon-outline'],
  ];
  const current = MODES.find((m) => m[0] === mode);
  const nextMode = () => setMode(MODES[(MODES.findIndex((m) => m[0] === mode) + 1) % MODES.length][0]);
  const modeButton = (
    <TouchableOpacity
      style={[styles.modeBtn, { bottom: bottomInset + 64 }]}
      onPress={nextMode}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={`Map style: ${current[1]}. Tap to change`}
    >
      <Ionicons name={current[2]} size={18} color={colors.primary} />
      <Text style={styles.modeText}>{current[1]}</Text>
    </TouchableOpacity>
  );
  const targeted = useMemo(() => campaigns.filter((c) => c.target && c.target.lat != null), [campaigns]);
  const selected = targeted.find((c) => c.id === selectedId);

  const areaPoints = workingAreas.filter((a) => a.lat != null && a.lng != null).map((a) => ({ lat: a.lat, lng: a.lng }));
  const points = [...(myLocation ? [myLocation] : []), ...targeted.map((c) => c.target)];
  // The map always shows: around the rider and campaigns, else the rider's working areas, else Gurugram
  // (where FlexRiders runs). Without location access a small banner explains why "you" aren't on it.
  const initialRegion = points.length ? regionAround(points) : areaPoints.length ? regionAround(areaPoints) : GURUGRAM;
  const locationHint = !myLocation ? (
    <View style={[styles.hint, { top: topInset + 12 }]} pointerEvents="none">
      <Ionicons name="location-outline" size={14} color={colors.warning} />
      <Text style={styles.hintText}>Allow location access to see campaigns near you</Text>
    </View>
  ) : null;

  useEffect(() => {
    if (!ready || !mapRef.current || !selected) return;
    mapRef.current.animateToRegion(
      { latitude: selected.target.lat, longitude: selected.target.lng, latitudeDelta: 0.04, longitudeDelta: 0.04 },
      350
    );
  }, [selectedId, ready]);

  if (!MapView) {
    return (
      <View style={[styles.placeholder, fullBleed ? styles.bleed : { height }]}>
        <Ionicons name="map-outline" size={28} color={colors.textSubtle} />
        <Text style={styles.placeholderText}>The map isn't available in this build of the app.</Text>
      </View>
    );
  }

  if (Platform.OS === 'android') {
    return (
      <View style={[styles.wrap, fullBleed ? styles.bleed : { height }]}>
        <WebMapView
          ref={mapRef}
          mode={mode}
          insets={{ top: topInset, bottom: bottomInset }}
          me={myLocation}
          areas={workingAreas.filter((a) => a.lat != null && a.lng != null).map((a) => ({ label: a.label, lat: a.lat, lng: a.lng }))}
          circle={selected && selected.target.radius_km ? { lat: selected.target.lat, lng: selected.target.lng, radius_km: selected.target.radius_km } : null}
          selectedId={selectedId == null ? null : selectedId}
          markers={targeted.map((c) => ({
            id: c.id,
            lat: c.target.lat,
            lng: c.target.lng,
            title: c.name,
            subtitle: `${formatINR(c.daily_rate)}/day · ${slotsText(c)}`,
            color: brandColor(c),
            soon: Boolean(c.opening_soon),
          }))}
          onSelect={(id) => {
            const c = targeted.find((x) => x.id === id);
            if (c) onSelect(c);
          }}
        />
        {modeButton}
        {locationHint}
        {myLocation ? (
          <TouchableOpacity style={[styles.recenter, { bottom: bottomInset + 12 }]} onPress={() => mapRef.current && mapRef.current.recenter()} accessibilityLabel="Center on my location">
            <Ionicons name="locate" size={20} color={colors.primary} />
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  const recenter = () => {
    if (mapRef.current && myLocation) {
      mapRef.current.animateToRegion({ latitude: myLocation.lat, longitude: myLocation.lng, latitudeDelta: 0.05, longitudeDelta: 0.05 }, 350);
    }
  };

  return (
    <View style={[styles.wrap, fullBleed ? styles.bleed : { height }]}>
      <MapView
        mapType={mode === 'satellite' ? 'hybrid' : 'standard'}
        customMapStyle={mode === 'night' ? DARK_STYLE : undefined}
        userInterfaceStyle={mode === 'night' ? 'dark' : 'light'}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={initialRegion}
        showsUserLocation={Boolean(myLocation)}
        showsMyLocationButton={false}
        toolbarEnabled={false}
        mapPadding={{ top: topInset, bottom: bottomInset, left: 0, right: 0 }}
        onMapReady={() => setReady(true)}
      >
        {workingAreas.map((a) => (
          <Marker key={`wa-${a.label}`} coordinate={{ latitude: a.lat, longitude: a.lng }} title={a.label} description="Your working area" tracksViewChanges={false} zIndex={1} anchor={{ x: 0.5, y: 1 }}>
            <View style={styles.areaPinWrap}>
              <View style={styles.areaPin}>
                <Ionicons name="home" size={13} color="#FFFFFF" />
              </View>
              <Text style={styles.areaName} numberOfLines={1}>{String(a.label || '').split(',')[0]}</Text>
            </View>
          </Marker>
        ))}
        {selected && selected.target.radius_km ? (
          <Circle
            center={{ latitude: selected.target.lat, longitude: selected.target.lng }}
            radius={selected.target.radius_km * 1000}
            strokeColor={colors.primary}
            strokeWidth={1.5}
            fillColor="rgba(37, 99, 235, 0.08)"
          />
        ) : null}
        {targeted.map((c) => {
          const active = c.id === selectedId;
          const soon = c.opening_soon;
          return (
            <Marker
              key={c.id}
              coordinate={{ latitude: c.target.lat, longitude: c.target.lng }}
              onPress={() => onSelect(c)}
              tracksViewChanges={active}
              zIndex={active ? 20 : 10} // Price bubbles stay above working-area markers at the same spot
              anchor={{ x: 0.5, y: 1 }}
            >
              <View style={styles.pinWrap}>
                {dark ? (
                  // Label bubble: campaign name, then payout per day and slots left; Opening Soon in amber,
                  // the selected one inverted.
                  <>
                    <View style={[styles.bubble, { backgroundColor: brandColor(c) }, soon && styles.bubbleSoon, active && styles.bubbleActive]}>
                      <Text style={[styles.bubbleName, active && { color: colors.text }]} numberOfLines={1}>{c.name}</Text>
                      <Text style={[styles.bubbleText, active && { color: brandColor(c) }]} numberOfLines={1}>
                        {formatINR(c.daily_rate)}/day · {slotsText(c)}
                      </Text>
                    </View>
                    <View style={[styles.bubbleTail, { borderTopColor: soon ? colors.warning : brandColor(c) }, active && { borderTopColor: '#FFFFFF' }]} />
                  </>
                ) : null}
                {dark ? null : (
                <View style={[styles.pin, soon && styles.pinSoon, active && styles.pinActive]}>
                  <Text style={[styles.pinRate, active && styles.pinTextActive]}>{formatINR(c.daily_rate)}</Text>
                  <Text style={[styles.pinSlots, active && styles.pinTextActive]}>
                    {c.remaining_slots > 0 ? `${c.remaining_slots} slot${c.remaining_slots === 1 ? '' : 's'}` : 'Full'}
                  </Text>
                </View>
                )}
                {dark ? null : <View style={[styles.pinTail, soon && styles.pinTailSoon, active && styles.pinTailActive]} />}
              </View>
            </Marker>
          );
        })}
      </MapView>
      {modeButton}
      {locationHint}
      {myLocation ? (
        <TouchableOpacity style={[styles.recenter, { bottom: bottomInset + 12 }]} onPress={recenter} accessibilityLabel="Center on my location">
          <Ionicons name="locate" size={20} color={colors.primary} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    wrap: { borderRadius: 18, overflow: 'hidden', backgroundColor: c.surfaceAlt, borderWidth: 1, borderColor: c.border },
    // Explicit edges: StyleSheet.absoluteFillObject no longer exists in React Native 0.86.
    bleed: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 0, borderWidth: 0 },
    bubble: {
      backgroundColor: c.primary, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 2, borderColor: '#FFFFFF', alignItems: 'center',
      shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6,
    },
    bubbleSoon: { borderColor: c.warning, borderWidth: 3 }, // Opening Soon: amber ring around the brand colour
    bubbleActive: { backgroundColor: '#FFFFFF', borderColor: c.primary, transform: [{ scale: 1.08 }] },
    bubbleText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12, opacity: 0.95 },
    bubbleName: { color: '#FFFFFF', fontWeight: '800', fontSize: 13, maxWidth: 150 },
    bubbleTail: {
      width: 0, height: 0, marginTop: -1, borderLeftWidth: 7, borderRightWidth: 7, borderTopWidth: 8,
      borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: '#FFFFFF',
    },
    placeholder: {
      borderRadius: 18,
      backgroundColor: c.surfaceAlt,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      padding: 20,
    },
    placeholderText: { color: c.textMuted, fontSize: 13, textAlign: 'center' },
    hint: { position: 'absolute', alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, elevation: 4, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
    hintText: { fontSize: 12, fontWeight: '700', color: '#172033' },
    pinWrap: { alignItems: 'center' },
    pin: {
      backgroundColor: '#FFFFFF',
      borderRadius: 12,
      paddingHorizontal: 9,
      paddingVertical: 5,
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: c.success,
      shadowColor: '#000',
      shadowOpacity: 0.15,
      shadowRadius: 4,
      shadowOffset: { width: 0, height: 2 },
      elevation: 3,
    },
    pinSoon: { borderColor: c.warning },
    pinActive: { backgroundColor: c.primary, borderColor: c.primary },
    pinRate: { fontSize: 13, fontWeight: '800', color: '#0F172A' },
    pinSlots: { fontSize: 10, fontWeight: '600', color: '#475569' },
    pinTextActive: { color: '#FFFFFF' },
    pinTail: {
      width: 0,
      height: 0,
      borderLeftWidth: 6,
      borderRightWidth: 6,
      borderTopWidth: 7,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderTopColor: c.success,
    },
    pinTailSoon: { borderTopColor: c.warning },
    pinTailActive: { borderTopColor: c.primary },
    areaPinWrap: { alignItems: 'center' },
    areaPin: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
    areaName: { marginTop: 3, backgroundColor: '#FFFFFF', color: '#4C1D95', fontWeight: '800', fontSize: 11, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, overflow: 'hidden', maxWidth: 120 },
    modeBtn: {
      position: 'absolute',
      right: 12,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 40,
      paddingHorizontal: 12,
      borderRadius: 20,
      backgroundColor: c.surface,
      shadowColor: '#000',
      shadowOpacity: 0.15,
      shadowRadius: 4,
      elevation: 3,
    },
    modeText: { fontSize: 13, fontWeight: '800', color: c.text },
    recenter: {
      position: 'absolute',
      right: 12,
      bottom: 12,
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: c.surface,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: '#000',
      shadowOpacity: 0.15,
      shadowRadius: 4,
      elevation: 3,
    },
  });
