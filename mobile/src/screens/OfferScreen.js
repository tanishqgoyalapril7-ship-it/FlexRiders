// Redeem Offer for customers (no account). Someone who sees a FlexRiders rider or auto carrying a brand's ad
// takes a photo of it here, with their name and mobile number. The FlexRiders team matches the photo to the
// campaign by the ad in it and approves it; the brand's voucher
// code then appears under "My vouchers" on this phone, to show at the brand's outlet.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Image, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { offerApi } from '../services/api';
import { useStyles, useTheme } from '../theme';
import { useT } from '../i18n';
import { Badge, Button, Card, Empty, Field, Header, KeyboardView } from '../components/ds';
import { PRIVACY_URL } from './TermsConsentScreen';

// Camera only, like riders' campaign photos: a fresh photo of the ad, not an old one from the gallery.
// For simulator testing only, EXPO_PUBLIC_ALLOW_GALLERY_IN_DEV=true lets a development build pick from the library.
const DEV_GALLERY = __DEV__ && process.env.EXPO_PUBLIC_ALLOW_GALLERY_IN_DEV === 'true';
const MAX_EDGE = 1600;

const STEPS = [
  ['eye-outline', 'Spot a FlexRiders ad', 'A bike, scooter or auto carrying a brand in your area.'],
  ['camera-outline', 'Take a photo of it', 'Right then, in this app, with the brand’s ad clearly visible.'],
  ['shield-checkmark-outline', 'We check it', 'The FlexRiders team matches the photo to the brand.'],
  ['ticket-outline', 'Get your voucher', 'Show the code at the brand’s outlet to get the offer.'],
];

const STATUS = {
  SUBMITTED: { label: 'Submitted', tone: 'primary', icon: 'time-outline' },
  UNDER_REVIEW: { label: 'Under review', tone: 'warning', icon: 'hourglass-outline' },
  REJECTED: { label: 'Not approved', tone: 'danger', icon: 'close-circle-outline' },
  ACTIVE: { label: 'Voucher ready', tone: 'success', icon: 'ticket-outline' },
  REDEEMED: { label: 'Redeemed', tone: 'neutral', icon: 'checkmark-done-outline' },
  EXPIRED: { label: 'Expired', tone: 'neutral', icon: 'alarm-outline' },
  CANCELLED: { label: 'Cancelled', tone: 'danger', icon: 'close-circle-outline' },
};

const fmtDate = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso.slice(0, 10);
  }
};

async function capture() {
  const options = { mediaTypes: ['images'], quality: 0.7, allowsEditing: false, exif: false };
  if (DEV_GALLERY) return ImagePicker.launchImageLibraryAsync(options);
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error('Camera access is needed to take the photo. Allow it in Settings.');
  try {
    return await ImagePicker.launchCameraAsync(options);
  } catch {
    throw new Error('The camera is not available on this device.');
  }
}

async function shrink(asset) {
  const { width = 0, height = 0 } = asset;
  const resize = width >= height ? { width: Math.min(width || MAX_EDGE, MAX_EDGE) } : { height: Math.min(height, MAX_EDGE) };
  try {
    const small = await ImageManipulator.manipulateAsync(asset.uri, [{ resize }], { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG });
    return { uri: small.uri };
  } catch {
    return { uri: asset.uri };
  }
}

export default function OfferScreen({ onBack }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const [view, setView] = useState('home'); // home | form | done
  const [offers, setOffers] = useState(null);
  const [requests, setRequests] = useState([]);
  const [token, setToken] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  // The request being prepared
  const [offerId, setOfferId] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [capturedAt, setCapturedAt] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(null);
  const [detail, setDetail] = useState(null);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [o, mine, tok] = await Promise.all([offerApi.listOffers(), offerApi.myRequests().catch(() => ({ requests: [] })), offerApi.getToken()]);
      setOffers(o.offers || []);
      setRequests(mine.requests || []);
      setToken(tok);
    } catch (e) {
      setOffers((prev) => prev || []);
      setLoadError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    offerApi.getSavedGuest().then((g) => {
      if (g) {
        setName(g.name || '');
        setPhone(g.phone || '');
      }
    });
  }, [load]);

  // Android back: inside Redeem Offer, go back to its home first; from home, leave (handled by the app).
  useEffect(() => {
    if (view === 'home') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setView('home');
      return true;
    });
    return () => sub.remove();
  }, [view, detail]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const takePhoto = async (forOffer) => {
    try {
      const res = await capture();
      if (res.canceled || !res.assets?.length) return;
      setBusy(true);
      const at = new Date().toISOString();
      setPhoto(await shrink(res.assets[0]));
      setCapturedAt(at);
      if (forOffer !== undefined) setOfferId(forOffer);
      setView('form');
    } catch (e) {
      Alert.alert(t('Photo'), t(e.message));
    } finally {
      setBusy(false);
    }
  };

  const digits = phone.replace(/\D/g, '');
  const canSend = photo && name.trim().length >= 2 && /^[6-9]\d{9}$/.test(digits.slice(-10)) && agree && !busy;

  const send = async () => {
    setBusy(true);
    try {
      const res = await offerApi.submit({ photo, name, phone: digits.slice(-10), offerId, capturedAt });
      setSent(res);
      setPhoto(null);
      setView('done');
      load();
    } catch (e) {
      Alert.alert(t('Could not send'), e.message);
    } finally {
      setBusy(false);
    }
  };

  if (view === 'form') {
    const chosen = (offers || []).find((o) => o.id === offerId);
    return (
      <KeyboardView style={s.screen}>
        <Header title={t('Your photo')} onBack={() => setView('home')} />
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          <View style={s.photoWrap}>
            {photo ? <Image source={{ uri: photo.uri }} style={s.photo} resizeMode="cover" /> : null}
            <TouchableOpacity style={s.retake} onPress={() => takePhoto()} activeOpacity={0.85}>
              <Ionicons name="camera-reverse-outline" size={18} color="#FFFFFF" />
              <Text style={s.retakeText}>{t('Retake')}</Text>
            </TouchableOpacity>
          </View>
          <Text style={s.label}>{t('Which offer?')}</Text>
          <View style={s.choiceWrap}>
            <TouchableOpacity style={[s.choice, !offerId && s.choiceOn]} onPress={() => setOfferId(null)} activeOpacity={0.85}>
              <Text style={[s.choiceText, !offerId && s.choiceTextOn]}>{t('Not sure: find it for me')}</Text>
            </TouchableOpacity>
            {(offers || []).map((o) => (
              <TouchableOpacity key={o.id} style={[s.choice, offerId === o.id && s.choiceOn]} onPress={() => setOfferId(o.id)} activeOpacity={0.85}>
                <Text style={[s.choiceText, offerId === o.id && s.choiceTextOn]}>{o.brand_name} · {o.discount}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {chosen ? <Text style={s.hint}>{chosen.title}</Text> : null}

          <Field label={t('Your name')} icon="person-outline" value={name} onChangeText={setName} placeholder={t('Full name')} autoCapitalize="words" maxLength={60} />
          <Field
            label={t('Mobile number')}
            prefix="+91"
            value={phone}
            onChangeText={(v) => setPhone(v.replace(/[^\d ]/g, ''))}
            placeholder="98765 43210"
            keyboardType="phone-pad"
            maxLength={11}
            hint={t('Only to match your voucher. The brand sees it masked.')}
          />
          <TouchableOpacity style={s.agreeRow} onPress={() => setAgree(!agree)} activeOpacity={0.8} accessibilityRole="checkbox" accessibilityState={{ checked: agree }}>
            <View style={[s.box, agree && s.boxOn]}>{agree ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : null}</View>
            <Text style={s.agreeText}>
              {t('I agree that FlexRiders may check this photo, my name and mobile number to issue the voucher.')}{' '}
              <Text style={s.link} onPress={() => Linking.openURL(PRIVACY_URL)}>{t('Privacy Policy')}</Text>
            </Text>
          </TouchableOpacity>
        </ScrollView>
        <View style={s.footer}>
          <Button label={t('Send for verification')} icon="send" onPress={send} loading={busy} disabled={!canSend} />
        </View>
      </KeyboardView>
    );
  }

  if (view === 'done') {
    return (
      <View style={s.screen}>
        <Header title={t('Redeem Offer')} onBack={() => setView('home')} />
        <View style={s.doneBody}>
          <View style={s.doneIcon}>
            <Ionicons name="checkmark" size={46} color="#FFFFFF" />
          </View>
          <Text style={s.doneTitle}>{t('Photo sent')}</Text>
          <Text style={s.doneText}>{t('The FlexRiders team will check it. Your voucher appears under My vouchers once it is approved.')}</Text>
          {sent?.submission_id ? (
            <View style={s.idBox}>
              <Text style={s.idLabel}>{t('Request ID')}</Text>
              <Text style={s.idValue}>{sent.submission_id}</Text>
            </View>
          ) : null}
        </View>
        <View style={s.footer}>
          <Button label={t('My vouchers')} icon="ticket-outline" onPress={() => setView('home')} />
        </View>
      </View>
    );
  }

  const Row = ({ r }) => {
    const st = STATUS[r.status] || STATUS.SUBMITTED;
    const v = r.voucher;
    return (
      <TouchableOpacity style={s.row} activeOpacity={0.85} onPress={() => { setDetail(r); setView('detail'); }} accessibilityRole="button">
        <View style={s.rowIcon}>
          <Ionicons name={v ? 'ticket' : 'gift'} size={26} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{v ? `${v.brand_name} · ${v.discount}` : `${t('Request')} ${r.submission_id}`}</Text>
          <View style={s.rowSubLine}>
            <Ionicons name="calendar-outline" size={13} color={colors.textMuted} />
            <Text style={s.rowSub}>{t('Sent')} {fmtDate(r.submitted_at)}</Text>
          </View>
        </View>
        <View style={[s.pill, { backgroundColor: colors[`${st.tone === 'neutral' ? 'surfaceAlt' : st.tone + 'Soft'}`] }]}>
          <Ionicons name={st.icon} size={13} color={st.tone === 'neutral' ? colors.textMuted : colors[st.tone]} />
          <Text style={[s.pillText, { color: st.tone === 'neutral' ? colors.textMuted : colors[st.tone] }]}>{t(st.label)}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>
    );
  };

  if (view === 'all') {
    return (
      <View style={s.screen}>
        <Header title={t('My Vouchers')} onBack={() => setView('home')} />
        <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
          {requests.length ? requests.map((r) => <Row key={r.submission_id} r={r} />) : (
            <Empty icon="ticket-outline" title={t('No requests yet')} text={t('Take a photo of a FlexRiders ad to get your first voucher.')} />
          )}
        </ScrollView>
      </View>
    );
  }

  if (view === 'detail' && detail) {
    const r = requests.find((x) => x.submission_id === detail.submission_id) || detail;
    const st = STATUS[r.status] || STATUS.SUBMITTED;
    const v = r.voucher;
    return (
      <View style={s.screen}>
        <Header title={`${t('Request')} ${r.submission_id}`} onBack={() => setView('home')} />
        <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
          {token ? <Image source={offerApi.myPhotoSource(token, r.submission_id)} style={s.detailPhoto} resizeMode="cover" /> : null}
          <View style={s.detailHead}>
            <Text style={s.rowSub}>{t('Sent')} {fmtDate(r.submitted_at)}</Text>
            <Badge label={t(st.label)} tone={st.tone} icon={st.icon} />
          </View>
          {v ? (
            <View style={[s.voucher, v.status !== 'ACTIVE' && { opacity: 0.6 }]}>
              <Text style={s.voucherBrand}>{v.brand_name}</Text>
              <Text style={s.voucherOffer}>{v.discount} · {v.title}</Text>
              <Text style={s.voucherCode} selectable>{v.code}</Text>
              <Text style={s.voucherSub}>
                {v.status === 'REDEEMED'
                  ? `${t('Redeemed on')} ${fmtDate(v.redeemed_at)}`
                  : `${t('Show this code at the outlet. Valid till')} ${fmtDate(v.expires_at)}`}
              </Text>
            </View>
          ) : r.status === 'REJECTED' ? (
            <Card><Text style={s.reject}>{r.reject_reason || t('This photo could not be approved.')}</Text></Card>
          ) : (
            <Card>
              <Text style={s.stepTitle}>{t('We are checking your photo')}</Text>
              <Text style={s.stepText}>{t('The FlexRiders team matches it to the brand. Your voucher code appears here once it is approved.')}</Text>
            </Card>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <Header title={t('Redeem Offer')} onBack={onBack} />
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}>
        <View style={s.hero}>
          <View style={[s.glow, { width: 260, height: 260, right: -70, top: -90 }]} />
          <View style={[s.glow, { width: 180, height: 180, right: 30, bottom: -110, opacity: 0.6 }]} />
          <Image source={require('../../assets/rider-hero.png')} style={s.heroArt} resizeMode="contain" />
          <View style={s.heroLeft}>
            <View style={s.heroTop}>
              <View style={s.heroIcon}>
                <Ionicons name="ticket" size={28} color={colors.primary} />
              </View>
              <Text style={s.heroTitle}>
                {t('Spotted a')} <Text style={s.heroTitleAccent}>FlexRiders</Text> {t('ad?')}
              </Text>
            </View>
            <Text style={s.heroText}>{t('Take a photo of the rider or auto carrying it and get the brand’s offer. No account needed.')}</Text>
          </View>
          <TouchableOpacity style={s.heroBtn} onPress={() => takePhoto(null)} activeOpacity={0.9} disabled={busy} accessibilityRole="button">
            {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="camera" size={22} color={colors.primary} />}
            <Text style={s.heroBtnText}>{t('Take a photo')}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.primary} />
          </TouchableOpacity>
        </View>

        {requests.length ? (
          <>
            <View style={s.sectionRow}>
              <Text style={s.sectionTitle}>{t('My Vouchers')}</Text>
              {requests.length ? (
                <TouchableOpacity onPress={() => setView('all')} hitSlop={8} style={s.viewAll}>
                  <Text style={s.viewAllText}>{t('View All')}</Text>
                  <Ionicons name="arrow-forward" size={16} color={colors.primary} />
                </TouchableOpacity>
              ) : null}
            </View>
            {requests.slice(0, 2).map((r) => <Row key={r.submission_id} r={r} />)}
          </>
        ) : null}

        <Text style={[s.sectionTitle, { marginTop: 26 }]}>{t('Offers Right Now')}</Text>
        {offers === null ? (
          <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
        ) : offers.length ? (
          offers.map((o) => (
            <Card key={o.id} style={s.offerCard} onPress={() => takePhoto(o.id)}>
              <View style={s.offerTop}>
                <View style={s.offerBadge}>
                  <Text style={s.offerBadgeText}>{o.discount}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.offerBrand}>{o.brand_name}</Text>
                  <Text style={s.offerTitle}>{o.title}</Text>
                </View>
                <Ionicons name="camera-outline" size={22} color={colors.primary} />
              </View>
              {o.description ? <Text style={s.offerDesc}>{o.description}</Text> : null}
              <View style={s.offerMeta}>
                {o.area ? <Text style={s.offerMetaText}><Ionicons name="location-outline" size={13} /> {o.area}</Text> : null}
                {o.ends_on ? <Text style={s.offerMetaText}>{t('Till')} {fmtDate(o.ends_on)}</Text> : null}
              </View>
            </Card>
          ))
        ) : (
          <View style={s.emptyWrap}>
            <View style={s.giftCircle}>
              <Ionicons name="gift" size={64} color={colors.primary} />
              <Ionicons name="sparkles" size={24} color={colors.primary} style={s.sparkle} />
            </View>
            <Text style={s.emptyTitle}>{t('No offers right now')}</Text>
            <Text style={s.emptyText}>{loadError || t('New brand offers appear here. You can still send a photo of a FlexRiders ad.')}</Text>
          </View>
        )}

        <View style={s.howTab}>
          <Ionicons name="bulb" size={18} color="#FFC83D" />
          <Text style={s.howTabText}>{t('How It Works')}</Text>
        </View>
        <View style={s.howCard}>
          {STEPS.map(([icon, title, text], i) => (
            <View key={title} style={s.howRow}>
              <View style={s.howRail}>
                <View style={s.howNum}>
                  <Text style={s.howNumText}>{i + 1}</Text>
                </View>
                {i < STEPS.length - 1 ? <View style={s.howLine} /> : null}
              </View>
              <View style={s.howIcon}>
                <Ionicons name={icon} size={24} color={colors.primary} />
              </View>
              <View style={[s.howBody, i < STEPS.length - 1 && s.howBodyLine]}>
                <Text style={s.stepTitle}>{t(title)}</Text>
                <Text style={s.stepText}>{t(text)}</Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 20, paddingBottom: 40 },
    footer: { padding: 20, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.background },
    hero: { backgroundColor: '#0A5FD0', borderRadius: 26, padding: 18, paddingBottom: 20, overflow: 'hidden', minHeight: 230 },
    glow: { position: 'absolute', borderRadius: 999, backgroundColor: 'rgba(80,170,255,0.35)' },
    heroArt: { position: 'absolute', right: -18, bottom: -6, width: 150, height: 225 },
    heroLeft: { width: '68%' },
    heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    heroIcon: { width: 54, height: 54, borderRadius: 16, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-8deg' }] },
    heroTitle: { flex: 1, fontSize: 22, lineHeight: 27, fontWeight: '900', color: '#FFFFFF' },
    heroTitleAccent: { color: '#FFC83D' },
    heroText: { fontSize: 13.5, color: 'rgba(255,255,255,0.9)', marginTop: 12, lineHeight: 19 },
    heroBtn: { marginTop: 16, width: '72%', backgroundColor: '#FFFFFF', borderRadius: 999, paddingVertical: 13, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 10, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
    heroBtnText: { flex: 1, fontSize: 16, fontWeight: '800', color: c.primaryDark, textAlign: 'center' },
    sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12 },
    sectionTitle: { fontSize: 19, fontWeight: '900', color: c.text, marginBottom: 12 },
    viewAll: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 12 },
    viewAllText: { fontSize: 14, fontWeight: '800', color: c.primary },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.surface, borderRadius: 20, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: c.border, shadowColor: c.shadow, shadowOpacity: 0.06, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 2 },
    rowIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    rowTitle: { fontSize: 15, fontWeight: '800', color: c.text },
    rowSubLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
    rowSub: { fontSize: 12.5, color: c.textMuted },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
    pillText: { fontSize: 11.5, fontWeight: '800' },
    emptyWrap: { alignItems: 'center', paddingVertical: 8, paddingHorizontal: 20 },
    giftCircle: { width: 120, height: 120, borderRadius: 60, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
    sparkle: { position: 'absolute', top: 8, right: 4 },
    emptyTitle: { fontSize: 18, fontWeight: '900', color: c.text },
    emptyText: { fontSize: 14, color: c.textMuted, textAlign: 'center', marginTop: 6, lineHeight: 20 },
    howTab: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0B2A6B', borderTopLeftRadius: 16, borderTopRightRadius: 22, paddingHorizontal: 18, paddingVertical: 10, marginTop: 28 },
    howTabText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
    howCard: { backgroundColor: c.surface, borderRadius: 22, borderTopLeftRadius: 0, paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: c.border },
    howRow: { flexDirection: 'row', alignItems: 'stretch', gap: 12 },
    howRail: { width: 26, alignItems: 'center', paddingTop: 22 },
    howNum: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#0A5FD0', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: c.primarySoft },
    howNumText: { color: '#FFFFFF', fontSize: 12, fontWeight: '900' },
    howLine: { flex: 1, width: 2, backgroundColor: c.primarySoft, marginTop: 2 },
    howIcon: { width: 50, height: 50, borderRadius: 25, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
    howBody: { flex: 1, paddingVertical: 14 },
    howBodyLine: { borderBottomWidth: 1, borderBottomColor: c.border },
    detailPhoto: { width: '100%', aspectRatio: 4 / 3, borderRadius: 20, backgroundColor: c.surfaceAlt },
    detailHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 14 },
    voucherBrand: { fontSize: 16, fontWeight: '900', color: c.text },
    offerCard: { marginBottom: 12 },
    offerTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    offerBadge: { backgroundColor: c.successSoft, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, maxWidth: 110 },
    offerBadgeText: { color: c.success, fontWeight: '800', fontSize: 13, textAlign: 'center' },
    offerBrand: { fontSize: 16, fontWeight: '800', color: c.text },
    offerTitle: { fontSize: 13, color: c.textMuted, marginTop: 2 },
    offerDesc: { fontSize: 13, color: c.textMuted, marginTop: 10, lineHeight: 18 },
    offerMeta: { flexDirection: 'row', gap: 14, marginTop: 10 },
    offerMetaText: { fontSize: 12, color: c.textMuted, fontWeight: '600' },
    voucher: { marginTop: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.success, backgroundColor: c.successSoft, padding: 14, alignItems: 'center' },
    voucherOffer: { fontSize: 13, fontWeight: '700', color: c.text, textAlign: 'center' },
    voucherCode: { fontSize: 24, fontWeight: '900', letterSpacing: 2, color: c.text, marginTop: 6 },
    voucherSub: { fontSize: 12, color: c.textMuted, marginTop: 6, textAlign: 'center' },
    reject: { fontSize: 13, color: c.danger, marginTop: 10 },
    stepTitle: { fontSize: 14, fontWeight: '800', color: c.text },
    stepText: { fontSize: 13, color: c.textMuted, marginTop: 2, lineHeight: 18 },
    photoWrap: { borderRadius: 20, overflow: 'hidden', backgroundColor: c.surfaceAlt, aspectRatio: 4 / 3, marginBottom: 18 },
    photo: { width: '100%', height: '100%' },
    retake: { position: 'absolute', right: 12, bottom: 12, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
    retakeText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
    label: { fontSize: 13, fontWeight: '700', color: c.text, marginBottom: 8 },
    hint: { fontSize: 12, color: c.textMuted, marginTop: -6, marginBottom: 14 },
    choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 },
    choice: { borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 14, paddingVertical: 9 },
    choiceOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    choiceText: { fontSize: 13, fontWeight: '700', color: c.textMuted },
    choiceTextOn: { color: c.primary },
    agreeRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: 4 },
    box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: c.border, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
    boxOn: { backgroundColor: c.primary, borderColor: c.primary },
    agreeText: { flex: 1, fontSize: 13, color: c.textMuted, lineHeight: 19 },
    link: { color: c.primary, fontWeight: '700' },
    doneBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
    doneIcon: { width: 86, height: 86, borderRadius: 43, backgroundColor: c.success, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
    doneTitle: { fontSize: 24, fontWeight: '800', color: c.text },
    doneText: { fontSize: 15, color: c.textMuted, textAlign: 'center', marginTop: 8, lineHeight: 21 },
    idBox: { marginTop: 22, backgroundColor: c.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border, paddingHorizontal: 22, paddingVertical: 12, alignItems: 'center' },
    idLabel: { fontSize: 12, color: c.textMuted, fontWeight: '700' },
    idValue: { fontSize: 20, fontWeight: '900', color: c.text, letterSpacing: 1, marginTop: 2 },
  });
