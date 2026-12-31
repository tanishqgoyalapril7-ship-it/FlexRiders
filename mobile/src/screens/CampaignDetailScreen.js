import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { assetUrl, mobileApi } from '../services/api';
import { useStyles, useTheme } from '../theme';
import { Card, EmptyState, OutlineButton, PrimaryButton, ProgressBar, ScreenHeader, SectionHeader, StatusBadge, toneColors } from '../components/ui';
import { formatDate, formatDateRange, formatINR, formatShortDate } from '../utils';
import { PickupCard, RequestStatusCard, ReturnCard, useJoinCampaign } from '../components/KitPickup';
import { TermsCard } from '../components/CampaignTerms';
import RouteCard from '../components/RouteCard';
import { acquireLocation } from '../services/locationService';
import CampaignMapView from '../components/CampaignMapView';
import { Countdown, distanceLabel, startLabel } from '../components/CampaignBits';
import { ActiveCampaignView, CampaignInfoView, DailyActivityView, JoinStatusView } from './rider/CampaignViews';

const DAY_STYLES = {
  COMPLETED: { icon: 'checkmark-circle', tone: 'success', label: 'Completed' },
  SUBMITTED: { icon: 'time-outline', tone: 'primary', label: 'In review' },
  REJECTED: { icon: 'close-circle', tone: 'danger', label: 'Rejected' },
  INCOMPLETE: { icon: 'remove-circle-outline', tone: 'danger', label: 'Incomplete' },
  MISSED: { icon: 'close-circle-outline', tone: 'danger', label: 'Missed' },
  DUE: { icon: 'ellipse-outline', tone: 'warning', label: 'Due today' },
  EXCUSED: { icon: 'medkit-outline', tone: 'neutral', label: 'Excused' },
};

// Campaign photos come from the camera only: no gallery, album or file picker, so riders can't reuse old photos.
// For simulator testing only, EXPO_PUBLIC_ALLOW_GALLERY_IN_DEV=true lets a development build pick from the library.
const DEV_GALLERY = __DEV__ && process.env.EXPO_PUBLIC_ALLOW_GALLERY_IN_DEV === 'true';

// A campaign can allow gallery photos (its "Camera-only photo capture" switch off); then the rider chooses.
function chooseSource() {
  return new Promise((resolve) =>
    Alert.alert('Add your photo', 'Take a new photo or choose one from your gallery.', [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
      { text: 'Gallery', onPress: () => resolve('gallery') },
      { text: 'Camera', onPress: () => resolve('camera') },
    ])
  );
}

async function takePhoto(features) {
  const options = { mediaTypes: ['images'], quality: 0.6, allowsEditing: false };
  if (DEV_GALLERY) return ImagePicker.launchImageLibraryAsync(options);
  if (features && features.camera_only === false) {
    const source = await chooseSource();
    if (!source) return { canceled: true };
    if (source === 'gallery') return ImagePicker.launchImageLibraryAsync(options);
  }
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Camera access is needed to take your campaign photo. Allow it in Settings.');
  try {
    return await ImagePicker.launchCameraAsync(options);
  } catch (err) {
    throw new Error('The camera is not available on this device. Campaign photos must be taken with a phone camera.');
  }
}

// Phone cameras can produce photos larger than the server accepts (4.5 MB). Scale the long edge down
// to 1600 px, which is plenty for proof review and keeps uploads small on mobile data.
const MAX_EDGE = 1600;
async function shrinkPhoto(asset) {
  const { width = 0, height = 0 } = asset;
  const resize = width >= height ? { width: Math.min(width || MAX_EDGE, MAX_EDGE) } : { height: Math.min(height, MAX_EDGE) };
  try {
    const small = await ImageManipulator.manipulateAsync(asset.uri, [{ resize }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG });
    return { uri: small.uri, fileName: 'proof.jpg', mimeType: 'image/jpeg' };
  } catch {
    return asset; // Upload the original; the server reports if it's too large
  }
}

// Auto / Three Wheeler riders: every slot photo must show the vehicle's number plate.
function PlateNotice({ campaign, styles, colors }) {
  if (!campaign.plate_in_photos) return null;
  return (
    <View style={[styles.plateNotice, { backgroundColor: colors.warningSoft }]}>
      <Ionicons name="car-outline" size={18} color={colors.warning} />
      <Text style={styles.plateText}>
        Your number plate{campaign.my_vehicle_number ? ` (${campaign.my_vehicle_number})` : ''} must be clearly visible in every campaign
        photo. Photos without a readable plate are rejected.
      </Text>
    </View>
  );
}

const SLOT_ICONS = { MORNING: 'sunny-outline', AFTERNOON: 'sunny', EVENING: 'partly-sunny-outline', NIGHT: 'moon-outline' };
const SLOT_ORDER = ['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT'];
const SLOT_LABELS = { MORNING: 'Morning', AFTERNOON: 'Afternoon', EVENING: 'Evening', NIGHT: 'Night' };
const to12h = (t) => {
  const [h, m] = t.split(':').map(Number);
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Campaign video: opens the link (YouTube, Drive) or a temporary link to the uploaded video. */
function VideoCard({ campaignId, styles, colors }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      const video = await mobileApi.getCampaignVideo(campaignId);
      await Linking.openURL(video.url);
    } catch (err) {
      Alert.alert('Video unavailable', err.message || 'The campaign video could not be opened. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <SectionHeader title="Campaign Video" />
      <Card>
        <TouchableOpacity onPress={open} disabled={busy} style={[styles.ruleRow, { alignItems: 'center' }]} accessibilityRole="button">
          {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="play-circle" size={28} color={colors.primary} />}
          <Text style={[styles.body, { fontWeight: '700', color: colors.primary }]}>Watch the campaign video</Text>
        </TouchableOpacity>
      </Card>
    </>
  );
}

export default function CampaignDetailScreen({ campaignId, locationParams, onBack, onChanged }) {
  const styles = useStyles(makeStyles);
  const { colors } = useTheme();
  const [campaign, setCampaign] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState(null); // null = the screen for the rider's stage; 'daily' | 'details'
  const onBackRef = useRef(onBack); // Stable across App re-renders (the handler is recreated each time)
  onBackRef.current = onBack;

  const load = useCallback(
    () =>
      mobileApi
        .getCampaign(campaignId, locationParams)
        .then(setCampaign)
        .catch((err) => {
          if (err.status === 404) {
            // Not for this rider (vehicle type, already started, ended…): say why and go back.
            Alert.alert('Campaign unavailable', err.message, [{ text: 'OK', onPress: () => onBackRef.current() }]);
          } else {
            Alert.alert('Could not load campaign', err.message);
          }
        }),
    [campaignId]
  );

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    await load();
    await onChanged();
  };

  // The hook needs a campaign; before it loads, joining isn't possible anyway.
  const joinFlow = useJoinCampaign(campaign || { id: campaignId, name: 'this campaign' }, refresh);

  // Opens the camera for one of the campaign's slots and uploads the photo to that slot. When the campaign
  // records photo locations, the phone's position is read first (the rider is asked for permission).
  const takeSlotPhoto = async (slot) => {
    const features = (campaign && campaign.progress && campaign.progress.features) || {};
    try {
      let location = null;
      if (features.photo_location) {
        const where = await acquireLocation({ prompt: true }).catch(() => null);
        if (where && where.state === 'AVAILABLE') location = where.fix;
      }
      const result = await takePhoto(features);
      if (result.canceled || !result.assets || !result.assets.length) return;
      setBusy(slot.slot);
      const res = await mobileApi.uploadCampaignProof(campaignId, await shrinkPhoto(result.assets[0]), slot.slot, location);
      const all = res.slots || [];
      const needed = res.photos_required || all.length;
      const taken = all.filter((x) => x.status === 'PENDING' || x.status === 'APPROVED').length;
      const names = all.map((x) => x.label);
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
      const auto = features.admin_approval === false;
      Alert.alert(
        `${slot.label} photo saved`,
        taken >= needed
          ? auto
            ? `All ${needed} of today's photos are in. Today counts for your streak.`
            : `All ${needed} of today's photos are in. The day (and your streak) counts once they're approved.`
          : `${taken} of ${needed} photos taken today. The day only counts when ${needed === 2 ? 'both' : 'all'} ${list} ${auto ? 'are in' : 'are approved'}.`
      );
      await refresh();
    } catch (err) {
      Alert.alert('Photo not saved', err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!campaign) {
    return (
      <View style={styles.screen}>
        <View style={styles.content}>
          <ScreenHeader title="Campaign" onBack={onBack} />
          <EmptyState icon="megaphone-outline" title="Loading campaign" message="Just a moment…" />
        </View>
      </View>
    );
  }

  const p = campaign.progress;
  // Today is the last day of the rider's timeline while it falls within their campaign period.
  const todayPhotos = p ? p.today_photos : null;
  const today = p && todayPhotos && todayPhotos.in_window ? p.days.find((d) => d.date === todayPhotos.date) : null;
  const required = p ? p.photos_required : 3;
  const todayValid = todayPhotos ? Math.min(todayPhotos.valid, required) : 0;
  const todaySent = todayPhotos ? todayPhotos.valid + todayPhotos.pending : 0;
  const full = campaign.remaining_slots === 0;
  const lifecycle = campaign.lifecycle || { key: campaign.status, label: campaign.status };
  const isLive = lifecycle.key === 'LIVE';
  const slotTimes = campaign.photo_slot_windows || {};

  const termsCard = (
    <TermsCard
      campaign={campaign}
      joined={Boolean(p) || campaign.my_status === 'REQUESTED'}
      onAccept={async (version) => {
        await mobileApi.acceptCampaignTerms(campaign.id, version);
        await refresh();
        Alert.alert('Terms accepted', `You accepted version ${version} of the ${campaign.name} terms.`);
      }}
    />
  );
  const withdraw = () =>
    Alert.alert('Withdraw request?', `Your reserved slot in ${campaign.name} will be released.`, [
      { text: 'Keep request', style: 'cancel' },
      {
        text: 'Withdraw',
        style: 'destructive',
        onPress: async () => {
          try {
            await mobileApi.withdrawCampaignRequest(campaignId);
            await refresh();
          } catch (err) {
            Alert.alert('Could not withdraw', err.message);
          }
        },
      },
    ]);

  // The screen for the rider's stage (design): details + Join → request status → active ride / daily photos.
  if (mode !== 'details') {
    if (p) {
      if (mode === 'daily') return <DailyActivityView campaign={campaign} busy={busy} onTake={takeSlotPhoto} onBack={() => setMode(null)} />;
      return <ActiveCampaignView campaign={campaign} onBack={onBack} onDaily={() => setMode('daily')} onDetails={() => setMode('details')} />;
    }
    if (campaign.my_request && ['REQUESTED', 'REJECTED'].includes(campaign.my_request.status) && ['REQUESTED', 'REJECTED'].includes(campaign.my_status)) {
      return (
        <JoinStatusView
          campaign={campaign}
          onBack={onBack}
          onWithdraw={withdraw}
          onDetails={() => setMode('details')}
          extras={
            <>
              <RequestStatusCard request={campaign.my_request} campaign={campaign} />
              {termsCard}
            </>
          }
        />
      );
    }
    if (!campaign.my_status) {
      return (
        <>
          <CampaignInfoView
            campaign={campaign}
            onBack={onBack}
            onJoin={joinFlow.start}
            joining={joinFlow.joining}
            extras={
              <>
                <PickupCard campaign={campaign} myKit={campaign.my_kit} joined={false} />
                {campaign.video ? <VideoCard campaignId={campaign.id} styles={styles} colors={colors} /> : null}
                {termsCard}
              </>
            }
          />
          {joinFlow.sheet}
        </>
      );
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <ScreenHeader title="Campaign" onBack={mode === 'details' ? () => setMode(null) : onBack} />

      {campaign.image_url ? <Image source={{ uri: assetUrl(campaign.image_url) }} style={styles.banner} /> : null}

      <Card>
        <View style={styles.titleRow}>
          {campaign.brand_logo ? (
            <Image source={{ uri: assetUrl(campaign.brand_logo) }} style={styles.brandLogo} />
          ) : (
            <View style={[styles.brandLogo, styles.brandLetter]}>
              <Text style={styles.brandLetterText}>{(campaign.brand_name || '?').charAt(0).toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.brand}>{campaign.brand_name}</Text>
            <Text style={styles.title}>{campaign.name}</Text>
            <Text style={styles.code}>{campaign.code}</Text>
          </View>
          <StatusBadge status={campaign.my_status || campaign.status} />
        </View>
        {campaign.opening_soon && !campaign.my_status ? (
          <View style={styles.soon}>
            <Text style={styles.soonLabel}>OPENING SOON · STARTS IN</Text>
            <Countdown startsAt={campaign.starts_at} style={styles.soonClock} />
          </View>
        ) : null}
        <View style={styles.bigStats}>
          <View style={styles.bigStat}>
            <Text style={[styles.bigValue, { color: colors.success }]}>{formatINR(campaign.daily_rate)}</Text>
            <Text style={styles.bigLabel}>Per completed day</Text>
          </View>
          <View style={styles.bigStat}>
            <Text style={[styles.bigValue, full && { color: colors.warning }]}>
              {campaign.remaining_slots} / {campaign.slot_capacity || campaign.total_slots}
            </Text>
            <Text style={styles.bigLabel}>Slots left</Text>
          </View>
        </View>
        <View style={[styles.lifecycle, { backgroundColor: toneColors(colors, isLive ? 'success' : lifecycle.key === 'OPEN' ? 'primary' : 'neutral').bg }]}>
          <View style={[styles.lifecycleDot, { backgroundColor: toneColors(colors, isLive ? 'success' : lifecycle.key === 'OPEN' ? 'primary' : 'neutral').fg }]} />
          <Text style={[styles.lifecycleText, { color: toneColors(colors, isLive ? 'success' : lifecycle.key === 'OPEN' ? 'primary' : 'neutral').fg }]}>
            {isLive ? 'Campaign is Live' : lifecycle.label}
          </Text>
        </View>
        <View style={styles.infoGrid}>
          {[
            ['calendar-outline', 'Dates', formatDateRange(campaign.start_date, campaign.end_date)],
            campaign.location_area || campaign.distance_km != null
              ? ['location-outline', 'Location', [campaign.location_area, distanceLabel(campaign.distance_km)].filter(Boolean).join(' · ')]
              : null,
            campaign.starts_at ? ['time-outline', 'Starts', startLabel(campaign)] : null,
            campaign.daily_start_time && campaign.daily_end_time
              ? ['sunny-outline', 'Daily hours', `${campaign.daily_start_time} – ${campaign.daily_end_time}`]
              : null,
            ['bicycle-outline', 'Vehicle type', campaign.eligible_vehicle_label || 'All vehicles'],
            ['flag-outline', 'Campaign status', lifecycle.label],
          ].filter(Boolean).map(([icon, label, value]) => (
            <View key={label} style={styles.infoItem}>
              <Ionicons name={icon} size={16} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.infoLabel}>{label}</Text>
                <Text style={styles.infoValue}>{value}</Text>
              </View>
            </View>
          ))}
        </View>
        <View style={{ gap: 6, marginTop: 14 }}>
          <Text style={[styles.infoLabel, { color: full ? colors.warning : colors.primary, fontWeight: '700' }]}>
            {full ? 'All slots are filled' : `${campaign.remaining_slots} of ${campaign.slot_capacity || campaign.total_slots} slots available`}
          </Text>
          <ProgressBar value={campaign.filled_slots} max={campaign.slot_capacity || campaign.total_slots} color={full ? colors.warning : colors.primary} />
        </View>
      </Card>

      {p && p.target_reached ? (
        <View style={[styles.targetBanner, { marginTop: 14 }]}>
          <Ionicons name="trophy-outline" size={20} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.todayTitle, { color: colors.success }]}>Campaign target reached</Text>
            <Text style={styles.todayText}>The brand's commitment has been delivered, so no more proof is needed. Thank you!</Text>
          </View>
        </View>
      ) : null}

      {!p && campaign.my_request && ['REQUESTED', 'REJECTED'].includes(campaign.my_request.status) ? (
        <RequestStatusCard request={campaign.my_request} campaign={campaign} />
      ) : (
        <PickupCard campaign={campaign} myKit={campaign.my_kit} joined={Boolean(p)} />
      )}

      {p ? (
        <>
          {today && today.status !== 'EXCUSED' ? (
            <>
              <SectionHeader title="Today's Photos" />
              <Card style={[{ gap: 4 }, todayPhotos.completed && { borderColor: colors.success }]}>
                <PlateNotice campaign={campaign} styles={styles} colors={colors} />
                <View style={styles.titleRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.todayTitle}>
                      {todayPhotos.completed ? 'Photo-Day completed' : `${todaySent} / ${required} photos completed`}
                    </Text>
                    <Text style={styles.todayText}>
                      {todayPhotos.completed
                        ? `All ${p.photos_required} approved: today counts towards your streak and earns ${formatINR(p.daily_rate)}.`
                        : `Take your ${(todayPhotos.slots || []).map((x) => x.label).join(', ')} photos. The day earns ${formatINR(p.daily_rate)} only when all ${p.photos_required} are approved.`}
                    </Text>
                  </View>
                  <Text style={[styles.photoCount, { color: todayPhotos.completed ? colors.success : colors.text }]}>
                    {todayValid}/{required}
                  </Text>
                </View>
                <View style={{ marginTop: 8, marginBottom: 6 }}>
                  <ProgressBar value={todaySent} max={required} color={todayPhotos.completed ? colors.success : colors.primary} />
                </View>
                {todayPhotos.slots.map((slot, i) => {
                  const canTake = p.can_submit_today && (slot.status === 'NOT_STARTED' || slot.status === 'REJECTED');
                  const locked = slot.status === 'NOT_STARTED' && !p.can_submit_today;
                  const tone =
                    slot.status === 'APPROVED' ? 'success' : slot.status === 'PENDING' ? 'primary' : slot.status === 'REJECTED' ? 'danger' : 'neutral';
                  const t = toneColors(colors, tone);
                  return (
                    <View key={slot.slot} style={[styles.slotLine, i === todayPhotos.slots.length - 1 && { borderBottomWidth: 0 }]}>
                      <View style={[styles.slotIcon, { backgroundColor: t.bg }]}>
                        <Ionicons name={SLOT_ICONS[slot.slot]} size={20} color={slot.status === 'NOT_STARTED' ? colors.primary : t.fg} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.slotName}>{slot.label}</Text>
                        <Text style={styles.slotWindow}>
                          {to12h(slot.window.start)} – {to12h(slot.window.end)}
                        </Text>
                        {slot.status === 'REJECTED' && slot.rejection_reason ? <Text style={styles.dayReason}>{slot.rejection_reason}</Text> : null}
                      </View>
                      {slot.photo_url && slot.status !== 'REJECTED' ? <Image source={{ uri: assetUrl(slot.photo_url) }} style={styles.thumb} /> : null}
                      {canTake ? (
                        <TouchableOpacity
                          style={[styles.takeButton, slot.status === 'REJECTED' && { backgroundColor: colors.danger }]}
                          onPress={() => takeSlotPhoto(slot)}
                          disabled={Boolean(busy)}
                          accessibilityRole="button"
                          accessibilityLabel={`${slot.status === 'REJECTED' ? 'Retake' : 'Take'} ${slot.label} photo`}
                        >
                          {busy === slot.slot ? (
                            <ActivityIndicator color="#FFFFFF" size="small" />
                          ) : (
                            <>
                              <Ionicons name="camera" size={16} color="#FFFFFF" />
                              <Text style={styles.takeText}>{slot.status === 'REJECTED' ? 'Retake' : 'Take Photo'}</Text>
                            </>
                          )}
                        </TouchableOpacity>
                      ) : (
                        <View style={[styles.slotState, { backgroundColor: t.bg }]}>
                          <Ionicons
                            name={
                              slot.status === 'APPROVED' ? 'checkmark-circle' : slot.status === 'PENDING' ? 'time-outline' : slot.status === 'REJECTED' ? 'warning' : 'lock-closed'
                            }
                            size={14}
                            color={t.fg}
                          />
                          <Text style={[styles.slotStateText, { color: t.fg }]}>
                            {slot.status === 'APPROVED' ? 'Completed' : slot.status === 'PENDING' ? 'In review' : slot.status === 'REJECTED' ? 'Rejected' : locked ? 'Locked' : ''}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </Card>
            </>
          ) : null}

          {campaign.my_status === 'ACTIVE' && todayPhotos && todayPhotos.in_window && !(p.features && p.features.route_tracking === false) ? (
            <RouteCard campaignId={campaign.id} features={p.features} />
          ) : null}

          <SectionHeader title="Photo Streak" />
          <Card style={{ gap: 12 }}>
            <View style={styles.streakRow}>
              {[
                ['flame', 'Current', p.current_streak, colors.warning],
                ['trophy-outline', 'Longest', p.longest_streak, colors.primary],
                ['checkmark-done-outline', 'Photo-days', p.total_photo_streak_days, colors.success],
              ].map(([icon, label, value, color]) => (
                <View key={label} style={styles.streakItem}>
                  <Ionicons name={icon} size={20} color={color} />
                  <Text style={styles.streakValue}>{value}</Text>
                  <Text style={styles.infoLabel}>{label}</Text>
                </View>
              ))}
            </View>
            {p.streak_broken ? (
              <View style={styles.brokenRow}>
                <Ionicons name="alert-circle-outline" size={18} color={colors.danger} />
                <Text style={[styles.todayText, { flex: 1, marginTop: 0 }]}>
                  Streak broken on {formatDate(p.streak_broken_on)}. Complete {required} photos today to start a new one.
                </Text>
              </View>
            ) : null}
            <View style={{ gap: 6 }}>
              <Text style={styles.infoLabel}>
                Target: {p.completed_days} of {p.target_days} days completed · {p.remaining_target_days} to go
              </Text>
              <ProgressBar value={p.completed_days} max={Math.max(p.target_days, 1)} color={colors.success} />
            </View>
          </Card>

          <SectionHeader title="My Progress" />
          <View style={styles.progressGrid}>
            {[
              ['Completion', p.completion_pct == null ? '—' : `${p.completion_pct}%`],
              ['Missed days', p.missed_days],
              ['Excused days', p.excused_days],
              ['Total earned', formatINR(p.earned)],
              ['Campaign days left', p.remaining_days],
              ['Pending payout', formatINR(p.pending)],
            ].map(([label, value]) => (
              <Card key={label} style={styles.progressCard}>
                <Text style={styles.progressValue}>{value}</Text>
                <Text style={styles.infoLabel}>{label}</Text>
              </Card>
            ))}
          </View>

          <SectionHeader title="Daily Activity" />
          {p.days.length === 0 ? (
            <EmptyState icon="calendar-outline" title="Campaign hasn't started" message={`Your first day is ${formatDate(campaign.start_date)}.`} />
          ) : (
            <Card style={{ paddingVertical: 4 }}>
              {p.days
                .slice()
                .reverse()
                .map((day, i) => {
                  const style = DAY_STYLES[day.status] || DAY_STYLES.MISSED;
                  const tone = toneColors(colors, style.tone);
                  return (
                    <View key={day.date} style={[styles.dayRow, i === p.days.length - 1 && { borderBottomWidth: 0 }]}>
                      <Ionicons name={style.icon} size={22} color={tone.fg} />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.dayTitle}>
                          Day {day.day_number} · {formatShortDate(day.date)}
                        </Text>
                        <Text style={[styles.dayStatus, { color: tone.fg }]}>
                          {day.unpaid_surplus ? 'Completed · target reached, not paid' : style.label}
                          {day.period === 'EXTENSION' ? ' · extension' : ''}
                        </Text>
                        {day.status !== 'EXCUSED' ? (
                          <View style={styles.slotDots}>
                            {day.slots.map((x) => (
                              <Text
                                key={x.slot}
                                style={[
                                  styles.slotDot,
                                  { color: x.status === 'APPROVED' ? colors.success : x.status === 'PENDING' ? colors.primary : x.status === 'REJECTED' ? colors.danger : colors.textSubtle },
                                ]}
                              >
                                {x.label.charAt(0)} {x.status === 'APPROVED' ? '✓' : x.status === 'PENDING' ? '…' : x.status === 'REJECTED' ? '✕' : '–'}
                              </Text>
                            ))}
                          </View>
                        ) : null}
                        {day.rejection_reason ? <Text style={styles.dayReason}>{day.rejection_reason}</Text> : null}
                        {day.excuse_reason ? <Text style={styles.dayReason}>{day.excuse_reason}</Text> : null}
                      </View>
                      {day.photos.length || day.photo_url ? (
                        <Image source={{ uri: assetUrl(day.photos.length ? day.photos[0].photo_url : day.photo_url) }} style={styles.thumb} />
                      ) : null}
                      <Text style={styles.dayEarned}>{formatINR(day.earned)}</Text>
                    </View>
                  );
                })}
            </Card>
          )}
        </>
      ) : null}

      {campaign.description ? (
        <>
          <SectionHeader title="About" />
          <Card>
            <Text style={styles.body}>{campaign.description}</Text>
          </Card>
        </>
      ) : null}

      {campaign.video ? <VideoCard campaignId={campaign.id} styles={styles} colors={colors} /> : null}

      {campaign.target && campaign.target.lat != null && !p ? (
        <>
          <SectionHeader title="Campaign Area" />
          <CampaignMapView campaigns={[campaign]} myLocation={locationParams} height={200} selectedId={campaign.id} />
          {campaign.in_my_area ? (
            <Text style={[styles.todayText, { marginTop: 8 }]}>This campaign is in your working area: {campaign.my_area_label}.</Text>
          ) : null}
        </>
      ) : null}

      {(campaign.requirements || campaign.rules).length ? (
        <>
          <SectionHeader title="Requirements" />
          <Card style={{ gap: 10 }}>
            {(campaign.requirements || campaign.rules).map((rule) => (
              <View key={rule} style={styles.ruleRow}>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.primary} />
                <Text style={styles.body}>{rule}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {(!p || !today) && !['COMPLETED', 'CANCELLED'].includes(lifecycle.key) ? (
        <>
          <SectionHeader title="Daily Photo Slots" />
          <Card style={{ gap: 2 }}>
            <PlateNotice campaign={campaign} styles={styles} colors={colors} />
            {SLOT_ORDER.filter((slot) => slotTimes[slot]).map((slot, i, used) =>
              slotTimes[slot] ? (
                <View key={slot} style={[styles.slotLine, i === used.length - 1 && { borderBottomWidth: 0 }]}>
                  <View style={[styles.slotIcon, { backgroundColor: colors.primarySoft }]}>
                    <Ionicons name={SLOT_ICONS[slot]} size={20} color={colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.slotName}>{SLOT_LABELS[slot]}</Text>
                    <Text style={styles.slotWindow}>
                      {to12h(slotTimes[slot][0])} – {to12h(slotTimes[slot][1])}
                    </Text>
                  </View>
                </View>
              ) : null
            )}
            <Text style={[styles.todayText, { marginTop: 6 }]}>
              One photo per slot. All {SLOT_ORDER.filter((slot) => slotTimes[slot]).length} approved = 1 Photo-Day. You'll get a reminder when each slot opens.
            </Text>
          </Card>
        </>
      ) : null}

      <ReturnCard kitReturn={campaign.kit_return} />

      <TermsCard
        campaign={campaign}
        joined={Boolean(p) || campaign.my_status === 'REQUESTED'}
        onAccept={async (version) => {
          await mobileApi.acceptCampaignTerms(campaign.id, version);
          await refresh();
          Alert.alert('Terms accepted', `You accepted version ${version} of the ${campaign.name} terms.`);
        }}
      />

      {!p ? (
        <View style={{ marginTop: 20 }}>
          {!campaign.can_join && isLive && !campaign.my_status ? (
            <View style={[styles.targetBanner, { backgroundColor: colors.surfaceAlt }]}>
              <Ionicons name="radio-outline" size={20} color={colors.success} />
              <View style={{ flex: 1 }}>
                <Text style={styles.todayTitle}>Campaign is Live</Text>
                <Text style={styles.todayText}>New riders cannot join this campaign.</Text>
              </View>
            </View>
          ) : campaign.can_join ? (
            <PrimaryButton label="Register for Campaign" onPress={joinFlow.start} loading={joinFlow.joining} />
          ) : campaign.join_blocked_reason ? (
            <View style={styles.blocked}>
              <Ionicons name="information-circle-outline" size={18} color={colors.textMuted} />
              <Text style={styles.blockedText}>{campaign.join_blocked_reason}</Text>
            </View>
          ) : null}
          {campaign.my_status === 'REQUESTED' ? (
            <OutlineButton
              label="Withdraw Request"
              style={{ marginTop: 12, borderColor: colors.danger }}
              textStyle={{ color: colors.danger }}
              onPress={async () => {
                try {
                  await mobileApi.withdrawCampaignRequest(campaignId);
                  await refresh();
                } catch (err) {
                  Alert.alert('Could not withdraw', err.message);
                }
              }}
            />
          ) : null}
        </View>
      ) : null}
      {joinFlow.sheet}
    </ScrollView>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    brandLogo: { width: 48, height: 48, borderRadius: 14, marginRight: 12 },
    brandLetter: { backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
    brandLetterText: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
    code: { fontSize: 11, color: c.textSubtle, marginTop: 2, fontWeight: '600' },
    soon: { marginTop: 14, backgroundColor: c.warningSoft, borderRadius: 14, padding: 12, alignItems: 'center' },
    soonLabel: { fontSize: 11, fontWeight: '800', color: c.warning, letterSpacing: 0.5 },
    soonClock: { fontSize: 26, fontWeight: '800', color: c.warning, marginTop: 4, fontVariant: ['tabular-nums'] },
    bigStats: { flexDirection: 'row', gap: 10, marginTop: 14 },
    bigStat: { flex: 1, backgroundColor: c.surfaceAlt, borderRadius: 14, padding: 12 },
    bigValue: { fontSize: 22, fontWeight: '800', color: c.text },
    bigLabel: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    plateNotice: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', borderRadius: 10, padding: 10, marginBottom: 8 },
    plateText: { flex: 1, fontSize: 13, lineHeight: 18, color: c.text, fontWeight: '600' },
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingBottom: 40 },
    banner: { width: '100%', height: 150, borderRadius: 16, marginBottom: 14, backgroundColor: c.surfaceAlt },
    titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    title: { fontSize: 20, fontWeight: '800', color: c.text },
    brand: { fontSize: 14, color: c.textMuted, marginTop: 3 },
    infoGrid: { marginTop: 16, gap: 12 },
    infoItem: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
    infoLabel: { fontSize: 12, color: c.textMuted },
    infoValue: { fontSize: 14, fontWeight: '600', color: c.text, marginTop: 1 },
    progressGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
    progressCard: { width: '31.5%', paddingVertical: 12, paddingHorizontal: 10 },
    progressValue: { fontSize: 17, fontWeight: '800', color: c.text, marginBottom: 2 },
    todayCard: { flexDirection: 'row', gap: 12, marginTop: 14 },
    todayIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    todayTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    todayText: { fontSize: 13, color: c.textMuted, marginTop: 3, lineHeight: 18 },
    dayRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    dayTitle: { fontSize: 14, fontWeight: '600', color: c.text },
    dayStatus: { fontSize: 12, fontWeight: '600', marginTop: 2 },
    dayReason: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    thumb: { width: 40, height: 40, borderRadius: 8, backgroundColor: c.surfaceAlt },
    dayEarned: { fontSize: 14, fontWeight: '700', color: c.text, minWidth: 44, textAlign: 'right' },
    body: { flex: 1, fontSize: 14, color: c.text, lineHeight: 20 },
    ruleRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
    blocked: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: c.surfaceAlt, borderRadius: 12, padding: 14 },
    targetBanner: { flexDirection: 'row', gap: 12, backgroundColor: c.successSoft, borderRadius: 14, padding: 14 },
    blockedText: { flex: 1, fontSize: 13, color: c.textMuted, lineHeight: 18 },
    photoCount: { fontSize: 22, fontWeight: '800' },
    slotLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    slotIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    slotName: { fontSize: 15, fontWeight: '700', color: c.text },
    slotWindow: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    takeButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.primary, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, minWidth: 104, justifyContent: 'center' },
    takeText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
    slotState: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999 },
    slotStateText: { fontSize: 12, fontWeight: '700' },
    slotDots: { flexDirection: 'row', gap: 10, marginTop: 3 },
    slotDot: { fontSize: 12, fontWeight: '700' },
    streakRow: { flexDirection: 'row', justifyContent: 'space-between' },
    streakItem: { flex: 1, alignItems: 'center', gap: 2 },
    streakValue: { fontSize: 22, fontWeight: '800', color: c.text, marginTop: 2 },
    lifecycle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, marginTop: 10 },
    lifecycleDot: { width: 7, height: 7, borderRadius: 4 },
    lifecycleText: { fontSize: 12, fontWeight: '800' },
    brokenRow: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: c.dangerSoft, borderRadius: 10, padding: 10 },
  });
