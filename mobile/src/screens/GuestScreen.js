// Guest mode: look around before signing up. Shows the campaigns open right now (real data from the public
// list: no pay rates, no exact locations) and how FlexRiders works. Joining needs an account.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../services/api';
import { useStyles, useTheme } from '../theme';
import { useT } from '../i18n';
import { Badge, Button, Card, Empty, Header } from '../components/ds';
import { formatDateRange } from '../utils';

const STEPS = [
  ['person-add-outline', 'Sign up in 2 minutes', 'Name, mobile number, a selfie and your vehicle.'],
  ['megaphone-outline', 'Join a brand campaign', 'Carry the brand on your bike, Yulu or auto while you ride as usual.'],
  ['camera-outline', 'Upload daily photos', 'A few quick photos a day prove the campaign ran.'],
  ['wallet-outline', 'Get paid to your UPI', 'Earn for every approved day. ID proof is asked at your first payout.'],
];

export default function GuestScreen({ onBack, onSignup, onLogin }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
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
  // Upcoming campaigns can be joined after sign-up; running ones show what's live right now.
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

  return (
    <View style={s.screen}>
      <ScrollView
        contentContainerStyle={s.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
      >
        <Header onBack={onBack} title={t('Browsing as guest')} circle={false} />
        <View style={s.banner}>
          <Ionicons name="eye-outline" size={20} color={colors.primary} />
          <Text style={s.bannerText}>{t('You can look around without an account. Sign up when you want to join a campaign.')}</Text>
        </View>

        {campaigns == null && !error ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 24 }} /> : null}
        {error ? <Empty icon="cloud-offline-outline" title={t('Could not load campaigns')} text={error} /> : null}
        {campaigns && campaigns.length === 0 ? (
          <Empty icon="calendar-outline" title={t('No campaigns right now')} text={t("Sign up and we'll let you know when a campaign opens near you.")} />
        ) : null}
        {upcoming.length ? <Text style={s.section}>{t('Open to join')}</Text> : null}
        {upcoming.map(renderCard)}
        {running.length ? (
          <View style={[s.liveHead, upcoming.length ? { marginTop: 10 } : null]}>
            <View style={s.liveDot} />
            <Text style={[s.section, { marginBottom: 0 }]}>{t('Running now')}</Text>
          </View>
        ) : null}
        {running.map(renderCard)}

        <Text style={[s.section, { marginTop: 18 }]}>{t('How it works')}</Text>
        {STEPS.map(([icon, title, text], i) => (
          <View key={title} style={s.step}>
            <View style={s.stepIcon}>
              <Ionicons name={icon} size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.stepTitle}>{`${i + 1}. ${t(title)}`}</Text>
              <Text style={s.stepText}>{t(text)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={s.footer}>
        <Button label={t('Create free account')} onPress={onSignup} />
        <Button label={t('I already have an account')} tone="outline" onPress={onLogin} style={{ marginTop: 10 }} />
      </View>
    </View>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 20, paddingBottom: 32 },
    banner: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: c.primarySoft, borderRadius: 14, padding: 14, marginBottom: 20 },
    bannerText: { flex: 1, fontSize: 13, color: c.text, lineHeight: 19 },
    liveHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
    liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.success },
    section: { fontSize: 13, fontWeight: '800', letterSpacing: 0.8, color: c.textMuted, textTransform: 'uppercase', marginBottom: 12 },
    card: { padding: 16, marginBottom: 12 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    cardTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: c.text },
    brand: { fontSize: 13, color: c.textMuted, marginTop: 2, marginBottom: 10 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    meta: { flex: 1, fontSize: 14, color: c.text },
    lockRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.border },
    lockText: { fontSize: 13, fontWeight: '700', color: c.primary },
    step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', marginBottom: 14 },
    stepIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    stepTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    stepText: { fontSize: 13, color: c.textMuted, marginTop: 2, lineHeight: 18 },
    footer: { padding: 20, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.background },
  });
