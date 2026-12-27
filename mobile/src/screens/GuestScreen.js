// Guest mode: the rider app without an account. Same four tabs as the real app (Home, Campaigns, Earnings,
// You), filled with real public data and plain explanations, so people understand FlexRiders before they
// sign up. Campaigns come from the public list (upcoming ones first, then ones running now; no pay rates,
// no exact locations). Anything that needs an account (joining, pay, photos, payouts) asks to sign up.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { mobileApi } from '../services/api';
import { useStyles, useTheme } from '../theme';
import { useT } from '../i18n';
import { Badge, Card, Empty } from '../components/ds';
import { formatDateRange } from '../utils';
import { openWhatsApp, callSupport } from '../contact';
import { PRIVACY_URL, TERMS_URL } from './TermsConsentScreen';

const TABS = [
  { key: 'home', label: 'Home', icon: 'home' },
  { key: 'campaigns', label: 'Campaigns', icon: 'megaphone' },
  { key: 'earnings', label: 'Earnings', icon: 'wallet' },
  { key: 'you', label: 'You', icon: 'person' },
];

const STEPS = [
  ['person-add-outline', 'Sign up in 2 minutes', 'Name, mobile number, a selfie and your vehicle.'],
  ['megaphone-outline', 'Join a brand campaign', 'Carry the brand on your bike, Yulu or auto while you ride as usual.'],
  ['camera-outline', 'Upload daily photos', 'A few quick photos a day prove the campaign ran.'],
  ['wallet-outline', 'Get paid to your UPI', 'Earn for every approved day. ID proof is asked at your first payout.'],
];

const EARN = [
  ['calendar-outline', 'Daily earnings', "Each approved campaign day earns that campaign's daily rate."],
  ['camera-outline', 'Three photos a day', 'Morning, evening and night photos, checked by our team, make a day count.'],
  ['wallet-outline', 'Paid to UPI', 'The FlexRiders payments team sends your payouts to your UPI ID.'],
  ['gift-outline', 'Referral rewards', 'Invite friends to ride with FlexRiders and earn referral rewards.'],
];

export default function GuestScreen({ onBack, onSignup, onLogin, initialTab = 'home' }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState(initialTab);
  const [campaigns, setCampaigns] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await mobileApi.getGuestCampaigns();
      setCampaigns(res.campaigns || []);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const openCampaign = (c) =>
    Alert.alert(
      c.name,
      c.running
        ? t('This campaign is already running. Create a free rider account to join the next campaigns in your area.')
        : t('Create a free rider account to see the daily pay and join this campaign.'),
      [
        { text: t('Not now'), style: 'cancel' },
        { text: t('Sign up'), onPress: onSignup },
      ]
    );

  const upcoming = (campaigns || []).filter((c) => !c.running);
  const running = (campaigns || []).filter((c) => c.running);

  const renderCard = (c) => (
    <Card key={c.id} style={s.card} onPress={() => openCampaign(c)}>
      <View style={s.cardTop}>
        <Text style={s.cardTitle} numberOfLines={2}>{c.name}</Text>
        <Badge label={c.running ? t('Running now') : c.status_label} tone={c.running ? 'success' : 'primary'} />
      </View>
      <Text style={s.brand}>{c.brand || t('Brand campaign')}</Text>
      {[
        ['location-outline', c.location_area || t('Area shared after you join')],
        ['calendar-outline', formatDateRange(c.start_date, c.end_date)],
        ['bicycle-outline', c.eligible_vehicles],
        ['people-outline', `${c.riders.joined} / ${c.riders.required} ${t('riders joined')}`],
      ].map(([icon, text]) => (
        <View key={icon} style={s.metaRow}>
          <Ionicons name={icon} size={15} color={colors.textMuted} />
          <Text style={s.meta}>{text}</Text>
        </View>
      ))}
      <View style={s.lockRow}>
        <Ionicons name={c.running ? 'radio-outline' : 'lock-closed-outline'} size={14} color={colors.primary} />
        <Text style={s.lockText}>{c.running ? t('Live now. Sign up to join the next ones') : t('Sign up to see the daily pay and join')}</Text>
      </View>
    </Card>
  );

  const campaignState =
    campaigns == null && !error ? (
      <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} />
    ) : error ? (
      <Empty icon="cloud-offline-outline" title={t('Could not load campaigns')} text={error} />
    ) : campaigns.length === 0 ? (
      <Empty icon="calendar-outline" title={t('No campaigns right now')} text={t("Sign up and we'll let you know when a campaign opens near you.")} />
    ) : null;

  const steps = (list, numbered) =>
    list.map(([icon, title, text], i) => (
      <View key={title} style={s.step}>
        <View style={s.stepIcon}>
          <Ionicons name={icon} size={20} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.stepTitle}>{numbered ? `${i + 1}. ${t(title)}` : t(title)}</Text>
          <Text style={s.stepText}>{t(text)}</Text>
        </View>
      </View>
    ));

  const signupCard = (
    <View style={s.cta}>
      <Text style={s.ctaTitle}>{t('Ready to start earning?')}</Text>
      <Text style={s.ctaText}>{t('Create your free rider account in about 2 minutes.')}</Text>
      <TouchableOpacity style={s.ctaBtn} onPress={onSignup} activeOpacity={0.85} accessibilityRole="button">
        <Text style={s.ctaBtnText}>{t('Create account')}</Text>
        <Ionicons name="arrow-forward" size={18} color={colors.primary} />
      </TouchableOpacity>
    </View>
  );

  const page = (children) => (
    <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      {children}
    </ScrollView>
  );

  const row = (icon, label, onPress) => (
    <TouchableOpacity key={label} style={s.row} onPress={onPress} activeOpacity={0.7} accessibilityRole="button">
      <View style={s.rowIcon}>
        <Ionicons name={icon} size={19} color={colors.primary} />
      </View>
      <Text style={s.rowLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} />
    </TouchableOpacity>
  );

  const pages = {
    home: () =>
      page(
        <>
          <Text style={s.hello}>{t('Hi, welcome to FlexRiders')}</Text>
          <Text style={s.helloSub}>{t('Earn money on the rides you already take, by carrying brand campaigns.')}</Text>
          <View style={s.statsRow}>
            <TouchableOpacity style={s.stat} onPress={() => setTab('campaigns')} activeOpacity={0.8}>
              <Text style={s.statNum}>{campaigns ? upcoming.length : '–'}</Text>
              <Text style={s.statLabel}>{t('Open to join')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.stat} onPress={() => setTab('campaigns')} activeOpacity={0.8}>
              <Text style={[s.statNum, { color: colors.success }]}>{campaigns ? running.length : '–'}</Text>
              <Text style={s.statLabel}>{t('Running now')}</Text>
            </TouchableOpacity>
          </View>
          {campaignState}
          {(upcoming.length ? upcoming : running).slice(0, 2).map(renderCard)}
          {campaigns && campaigns.length > 2 ? (
            <TouchableOpacity onPress={() => setTab('campaigns')} style={s.seeAll} accessibilityRole="button">
              <Text style={s.seeAllText}>{t('See all campaigns')}</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
          <Text style={[s.section, { marginTop: 18 }]}>{t('How it works')}</Text>
          {steps(STEPS, true)}
          {signupCard}
        </>
      ),
    campaigns: () =>
      page(
        <>
          <Text style={s.pageTitle}>{t('Campaigns')}</Text>
          <Text style={s.pageSub}>{t('Real campaigns on FlexRiders. Sign up to see the daily pay and join.')}</Text>
          {campaignState}
          {upcoming.length ? <Text style={s.section}>{t('Open to join')}</Text> : null}
          {upcoming.map(renderCard)}
          {running.length ? (
            <View style={[s.liveHead, upcoming.length ? { marginTop: 10 } : null]}>
              <View style={s.liveDot} />
              <Text style={[s.section, { marginBottom: 0 }]}>{t('Running now')}</Text>
            </View>
          ) : null}
          {running.map(renderCard)}
        </>
      ),
    earnings: () =>
      page(
        <>
          <Text style={s.pageTitle}>{t('Earnings')}</Text>
          <Text style={s.pageSub}>{t('This is how riders earn on FlexRiders.')}</Text>
          <View style={s.lockedCard}>
            <View style={s.lockedIcon}>
              <Ionicons name="lock-closed" size={22} color={colors.primary} />
            </View>
            <Text style={s.lockedTitle}>{t('Your earnings show here')}</Text>
            <Text style={s.lockedText}>{t('Approved days, payouts and referral rewards appear once you have an account.')}</Text>
          </View>
          {steps(EARN, false)}
          {signupCard}
        </>
      ),
    you: () =>
      page(
        <>
          <View style={s.guestHead}>
            <View style={s.avatar}>
              <Ionicons name="person" size={34} color={colors.primary} />
            </View>
            <Text style={s.guestName}>{t('Guest')}</Text>
            <Text style={s.guestSub}>{t('You are looking around without an account.')}</Text>
          </View>
          <TouchableOpacity style={s.bigBtn} onPress={onSignup} activeOpacity={0.85} accessibilityRole="button">
            <Text style={s.bigBtnText}>{t('Create account')}</Text>
            <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity style={[s.bigBtn, s.bigBtnSoft]} onPress={onLogin} activeOpacity={0.85} accessibilityRole="button">
            <Text style={[s.bigBtnText, { color: colors.primary }]}>{t('I already have an account')}</Text>
          </TouchableOpacity>
          <Text style={[s.section, { marginTop: 22 }]}>{t('Language')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <LanguageChip code="en" label="English" />
            <LanguageChip code="hi" label="हिंदी" />
          </View>
          <Text style={[s.section, { marginTop: 22 }]}>{t('Help')}</Text>
          <View style={s.group}>
            {row('logo-whatsapp', t('WhatsApp us'), () => openWhatsApp('Hi FlexRiders, I have a question about joining as a rider.'))}
            {row('call-outline', t('Call us'), callSupport)}
            {row('document-text-outline', t('Terms of Service'), () => Linking.openURL(TERMS_URL).catch(() => {}))}
            {row('shield-checkmark-outline', t('Privacy Policy'), () => Linking.openURL(PRIVACY_URL).catch(() => {}))}
          </View>
        </>
      ),
  };

  return (
    <View style={s.screen}>
      <View style={s.bar}>
        <TouchableOpacity onPress={onBack} hitSlop={10} accessibilityLabel={t('Back')} style={s.barBack}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </TouchableOpacity>
        <Ionicons name="eye-outline" size={17} color={colors.primary} />
        <Text style={s.barText} numberOfLines={1}>{t('Guest mode')}</Text>
        <TouchableOpacity onPress={onSignup} style={s.barBtn} activeOpacity={0.85} accessibilityRole="button">
          <Text style={s.barBtnText}>{t('Sign up')}</Text>
        </TouchableOpacity>
      </View>
      <View style={{ flex: 1 }}>{pages[tab]()}</View>
      <View style={[s.tabBar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
        {TABS.map((tb) => {
          const active = tab === tb.key;
          const color = active ? colors.primary : colors.textSubtle;
          return (
            <TouchableOpacity
              key={tb.key}
              style={s.tabItem}
              onPress={() => setTab(tb.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t(tb.label)}
            >
              <View style={[s.tabIcon, active && s.tabIconActive]}>
                <Ionicons name={active ? tb.icon : `${tb.icon}-outline`} size={22} color={color} />
              </View>
              <Text style={[s.tabLabel, { color }, active && s.tabLabelActive]} numberOfLines={1}>
                {t(tb.label)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function LanguageChip({ code, label }) {
  const s = useStyles(makeStyles);
  const { lang, setLang } = useT();
  const on = lang === code;
  return (
    <TouchableOpacity
      style={[s.langChip, on && s.langChipOn]}
      onPress={() => setLang(code)}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
    >
      <Text style={[s.langChipText, on && s.langChipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 20, paddingBottom: 32 },
    bar: {
      flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10,
      backgroundColor: c.primaryFaint, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    },
    barBack: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    barText: { flex: 1, fontSize: 14.5, fontWeight: '800', color: c.text },
    barBtn: { paddingHorizontal: 16, height: 34, borderRadius: 17, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
    barBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
    hello: { fontSize: 26, fontWeight: '800', color: c.text, letterSpacing: -0.5 },
    helloSub: { fontSize: 15, color: c.textMuted, marginTop: 6, lineHeight: 21 },
    statsRow: { flexDirection: 'row', gap: 12, marginTop: 18, marginBottom: 16 },
    stat: { flex: 1, backgroundColor: c.surface, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: c.border },
    statNum: { fontSize: 28, fontWeight: '800', color: c.primary },
    statLabel: { fontSize: 13, color: c.textMuted, fontWeight: '600', marginTop: 2 },
    pageTitle: { fontSize: 26, fontWeight: '800', color: c.text, letterSpacing: -0.5 },
    pageSub: { fontSize: 15, color: c.textMuted, marginTop: 6, marginBottom: 18, lineHeight: 21 },
    section: { fontSize: 13, fontWeight: '800', letterSpacing: 0.8, color: c.textMuted, textTransform: 'uppercase', marginBottom: 12 },
    liveHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.success },
    card: { padding: 16, marginBottom: 12 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    cardTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: c.text },
    brand: { fontSize: 13, color: c.textMuted, marginTop: 2, marginBottom: 10 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
    meta: { fontSize: 13.5, color: c.text },
    lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
    lockText: { fontSize: 13, fontWeight: '700', color: c.primary },
    seeAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
    seeAllText: { fontSize: 14.5, fontWeight: '800', color: c.primary },
    step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 14 },
    stepIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    stepTitle: { fontSize: 15, fontWeight: '800', color: c.text },
    stepText: { fontSize: 13.5, color: c.textMuted, marginTop: 2, lineHeight: 19 },
    cta: { marginTop: 10, borderRadius: 22, padding: 20, backgroundColor: c.primary },
    ctaTitle: { fontSize: 19, fontWeight: '800', color: '#FFFFFF' },
    ctaText: { fontSize: 14, color: 'rgba(255,255,255,0.88)', marginTop: 4, lineHeight: 20 },
    ctaBtn: {
      marginTop: 14, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18, height: 44,
      borderRadius: 22, backgroundColor: '#FFFFFF',
    },
    ctaBtnText: { fontSize: 15, fontWeight: '800', color: c.primary },
    lockedCard: { alignItems: 'center', backgroundColor: c.surface, borderRadius: 20, padding: 22, borderWidth: 1, borderColor: c.border, marginBottom: 20 },
    lockedIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    lockedTitle: { fontSize: 17, fontWeight: '800', color: c.text, marginTop: 10 },
    lockedText: { fontSize: 13.5, color: c.textMuted, textAlign: 'center', marginTop: 4, lineHeight: 19 },
    guestHead: { alignItems: 'center', marginBottom: 20, marginTop: 6 },
    avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    guestName: { fontSize: 22, fontWeight: '800', color: c.text, marginTop: 10 },
    guestSub: { fontSize: 14, color: c.textMuted, marginTop: 4, textAlign: 'center' },
    bigBtn: {
      height: 56, borderRadius: 28, backgroundColor: c.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
      marginBottom: 12,
    },
    bigBtnSoft: { backgroundColor: c.primarySoft },
    bigBtnText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
    langChip: {
      flex: 1, height: 48, borderRadius: 14, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center',
      justifyContent: 'center',
    },
    langChipOn: { borderColor: c.primary, backgroundColor: c.primaryFaint },
    langChipText: { fontSize: 15.5, fontWeight: '700', color: c.text },
    langChipTextOn: { color: c.primary },
    group: { backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, overflow: 'hidden' },
    row: {
      flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border,
    },
    rowIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    rowLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text },
    tabBar: {
      flexDirection: 'row', alignItems: 'stretch', backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.border, paddingTop: 8, shadowColor: c.shadow, shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.05,
      shadowRadius: 12, elevation: 12,
    },
    tabItem: { flex: 1, alignItems: 'center', justifyContent: 'flex-start' },
    tabIcon: { width: 56, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    tabIconActive: { backgroundColor: c.primarySoft },
    tabLabel: { marginTop: 3, fontSize: 11, lineHeight: 14, fontWeight: '600', textAlign: 'center' },
    tabLabelActive: { fontWeight: '700' },
  });
