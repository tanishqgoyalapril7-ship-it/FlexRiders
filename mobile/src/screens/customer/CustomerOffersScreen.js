// Redeem Offer, brand side. Customers who spot the brand's ad on a FlexRiders rider or auto send a photo from
// the app; the FlexRiders team approves it and issues the brand's voucher. Here the brand sees those customer
// photos (like riders' campaign photos) and its vouchers, and outlet staff check and redeem a code once.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Modal, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { API_BASE_URL, getAuthToken, mobileApi } from '../../services/api';
import { useStyles, useTheme } from '../../theme';
import { Badge, Button, Card, Empty, Field, Header, KeyboardView, Segmented } from '../../components/ds';

const VOUCHER = {
  ACTIVE: ['Active', 'success'],
  REDEEMED: ['Redeemed', 'primary'],
  EXPIRED: ['Expired', 'neutral'],
  CANCELLED: ['Cancelled', 'danger'],
};

const when = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
};

// Customer photos are private, so the request needs the brand's login. Android (new architecture) can drop
// <Image source={{ headers }}>, which leaves the tile empty, so fetch the photo ourselves and show it as data.
function PrivatePhoto({ url, style, resizeMode }) {
  const [uri, setUri] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setUri(null);
    setFailed(false);
    (async () => {
      try {
        const res = await fetch(`${API_BASE_URL}${url}`, { headers: { Authorization: `Bearer ${getAuthToken()}` } });
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (alive) setUri(data);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => { alive = false; };
  }, [url]);
  if (uri) return <Image source={{ uri }} style={style} resizeMode={resizeMode} />;
  return (
    <View style={[style, { alignItems: 'center', justifyContent: 'center' }]}>
      {failed ? <Ionicons name="image-outline" size={28} color="#94a3b8" /> : <ActivityIndicator color="#94a3b8" />}
    </View>
  );
}

export default function CustomerOffersScreen({ onBack, campaignId = null }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const [view, setView] = useState('photos'); // photos | vouchers
  const [photos, setPhotos] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState(null);
  const [code, setCode] = useState('');
  const [checked, setChecked] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [p, v] = await Promise.all([
        mobileApi.getBrandOfferPhotos(campaignId),
        mobileApi.getBrandVouchers(campaignId ? `campaign_id=${campaignId}` : ''),
      ]);
      setPhotos(p.photos || []);
      setData(v);
    } catch (e) {
      setPhotos((prev) => prev || []);
      setError(e.message);
    }
  }, [campaignId]);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const verify = async () => {
    setBusy(true);
    setChecked(null);
    try {
      setChecked(await mobileApi.verifyBrandVoucher(code.trim()));
    } catch (e) {
      Alert.alert('Voucher', e.message);
    } finally {
      setBusy(false);
    }
  };

  const redeem = () => {
    Alert.alert('Redeem this voucher?', `${checked.code} · ${checked.discount}\nA voucher can be redeemed only once.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Redeem',
        onPress: async () => {
          setBusy(true);
          try {
            const done = await mobileApi.redeemBrandVoucher(checked.code);
            setChecked(done);
            setCode('');
            load();
          } catch (e) {
            Alert.alert('Voucher', e.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const counts = data?.counts || {};
  const offers = data?.offers || [];

  return (
    <KeyboardView style={s.screen}>
      <Header title="Customer offers" onBack={onBack} />
      <ScrollView
        contentContainerStyle={s.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
      >
        <View style={s.stats}>
          {[
            ['Photos', photos?.length ?? 0, 'camera'],
            ['Vouchers', counts.activated ?? 0, 'ticket'],
            ['Redeemed', counts.redeemed ?? 0, 'checkmark-done'],
          ].map(([label, n, icon]) => (
            <View key={label} style={s.stat}>
              <Ionicons name={icon} size={18} color={colors.primary} />
              <Text style={s.statNum}>{n}</Text>
              <Text style={s.statLabel}>{label}</Text>
            </View>
          ))}
        </View>

        {offers.length ? (
          offers.map((o) => (
            <View key={o.campaign_id} style={s.offerRow}>
              <Badge label={o.enabled ? 'On' : 'Off'} tone={o.enabled ? 'success' : 'neutral'} />
              <Text style={s.offerText} numberOfLines={2}>
                <Text style={{ fontWeight: '800' }}>{o.campaign_name}</Text> · {o.discount} · {o.title}
              </Text>
            </View>
          ))
        ) : data ? (
          <Text style={s.note}>No customer offer on your campaigns yet. Ask the FlexRiders team to add one (for example 10% off) to a live campaign.</Text>
        ) : null}

        <View style={{ marginVertical: 14 }}>
          <Segmented
            options={[
              ['photos', 'Customer photos'],
              ['vouchers', 'Vouchers'],
            ]}
            value={view}
            onChange={setView}
          />
        </View>

        {error ? <Text style={[s.note, { color: colors.danger }]}>{error}</Text> : null}

        {view === 'photos' ? (
          photos === null ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }} />
          ) : photos.length ? (
            <View style={s.grid}>
              {photos.map((p) => (
                <TouchableOpacity key={p.id} style={s.tile} onPress={() => setOpen(p)} activeOpacity={0.85}>
                  <PrivatePhoto url={p.photo_url} style={s.tileImg} />
                  <View style={s.tileFoot}>
                    <Text style={s.tileName} numberOfLines={1}>{p.customer}</Text>
                    <Text style={s.tileWhen} numberOfLines={1}>{when(p.captured_at)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <Empty icon="camera-outline" title="No customer photos yet" text="When customers photograph your ad on a FlexRiders rider or auto and the team approves it, the photo shows here." />
          )
        ) : (
          <>
            <Card style={{ marginBottom: 14 }}>
              <Text style={s.cardTitle}>Check a customer's code</Text>
              <Field
                value={code}
                onChangeText={(v) => {
                  setCode(v.toUpperCase());
                  setChecked(null);
                }}
                placeholder="FR-XXXX-000000"
                autoCapitalize="characters"
                icon="ticket-outline"
                style={{ marginBottom: 10, marginTop: 10 }}
              />
              <Button label="Check code" onPress={verify} loading={busy && !checked} disabled={code.trim().length < 4} tone="secondary" />
              {checked ? (
                <View style={s.checked}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={s.checkedCode}>{checked.code}</Text>
                    <Badge label={(VOUCHER[checked.status] || [checked.status])[0]} tone={(VOUCHER[checked.status] || [])[1] || 'neutral'} />
                  </View>
                  <Text style={s.checkedLine}>{checked.discount} · {checked.title}</Text>
                  <Text style={s.checkedLine}>{checked.customer} · {checked.mobile}</Text>
                  <Text style={s.checkedLine}>
                    {checked.status === 'REDEEMED' ? `Redeemed ${when(checked.redeemed_at)}` : `Valid till ${when(checked.expires_at)}`}
                  </Text>
                  {checked.status === 'ACTIVE' ? <Button label="Redeem now" icon="checkmark-circle" onPress={redeem} loading={busy} style={{ marginTop: 12 }} /> : null}
                </View>
              ) : null}
            </Card>
            {(data?.vouchers || []).length ? (
              data.vouchers.map((v) => {
                const [label, tone] = VOUCHER[v.status] || [v.status, 'neutral'];
                return (
                  <Card key={v.id} style={{ marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={s.vCode}>{v.code}</Text>
                      <Badge label={label} tone={tone} />
                    </View>
                    <Text style={s.vLine}>{v.customer} · {v.mobile}</Text>
                    <Text style={s.vLine}>{v.discount} · {v.campaign_name}</Text>
                    <Text style={s.vSub}>Issued {when(v.issued_at)}{v.redeemed_at ? ` · Redeemed ${when(v.redeemed_at)}` : ''}</Text>
                  </Card>
                );
              })
            ) : (
              <Empty icon="ticket-outline" title="No vouchers yet" text="Vouchers appear here once the FlexRiders team approves a customer's photo." />
            )}
          </>
        )}
      </ScrollView>

      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
        <TouchableOpacity style={s.viewer} activeOpacity={1} onPress={() => setOpen(null)}>
          {open ? (
            <>
              <PrivatePhoto url={open.photo_url} style={s.viewerImg} resizeMode="contain" />
              <Text style={s.viewerText}>
                {open.customer} · {open.campaign_name} · {when(open.captured_at)}
              </Text>
            </>
          ) : null}
        </TouchableOpacity>
      </Modal>
    </KeyboardView>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { padding: 20, paddingBottom: 40 },
    stats: { flexDirection: 'row', gap: 10, marginBottom: 14 },
    stat: { flex: 1, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border, padding: 14, alignItems: 'flex-start' },
    statNum: { fontSize: 22, fontWeight: '900', color: c.text, marginTop: 6 },
    statLabel: { fontSize: 12, color: c.textMuted, fontWeight: '700' },
    offerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
    offerText: { flex: 1, fontSize: 13, color: c.text },
    note: { fontSize: 13, color: c.textMuted, lineHeight: 19 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    tile: { width: '48%', borderRadius: 16, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    tileImg: { width: '100%', aspectRatio: 1, backgroundColor: c.surfaceAlt },
    tileFoot: { padding: 10 },
    tileName: { fontSize: 13, fontWeight: '800', color: c.text },
    tileWhen: { fontSize: 11, color: c.textMuted, marginTop: 2 },
    cardTitle: { fontSize: 15, fontWeight: '800', color: c.text },
    checked: { marginTop: 14, padding: 14, borderRadius: 14, backgroundColor: c.surfaceAlt },
    checkedCode: { fontSize: 18, fontWeight: '900', color: c.text, letterSpacing: 1 },
    checkedLine: { fontSize: 13, color: c.textMuted, marginTop: 4 },
    vCode: { fontSize: 15, fontWeight: '900', color: c.text, letterSpacing: 1 },
    vLine: { fontSize: 13, color: c.text, marginTop: 4 },
    vSub: { fontSize: 12, color: c.textMuted, marginTop: 4 },
    viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 16 },
    viewerImg: { width: '100%', height: '80%' },
    viewerText: { color: '#FFFFFF', marginTop: 12, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  });
