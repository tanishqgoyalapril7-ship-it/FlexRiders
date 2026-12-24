// Payout details, asked once at the first payout instead of at sign-up: the UPI ID the money goes to, and an
// ID proof (Aadhaar, PAN, driving licence…) the payments team checks before paying. Vehicle proof is optional.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../../services/api';
import { useStyles, useTheme } from '../../theme';
import { useT } from '../../i18n';
import { Badge, Button, Card, Field, Header, Screen, Title } from '../../components/ds';
import { vehicleProofDocType } from '../../components/formFields';
import { ID_TYPES, pickDocument } from '../onboarding/RiderSignup';
import { onlyPhone } from '../../phone';

const DOC_TONE = { PENDING: ['Under review', 'warning'], VERIFIED: ['Verified', 'success'], REJECTED: ['Upload again', 'danger'] };
const UPI_RE = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/;

export default function PayoutSetupScreen({ rider, onBack, onSaved }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const [upi, setUpi] = useState(rider.upi_id || '');
  const [gpay, setGpay] = useState(rider.gpay_number || '');
  const [docs, setDocs] = useState(null);
  const [uploading, setUploading] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => mobileApi.getMyDocuments().then(setDocs).catch(() => setDocs([])), []);
  useEffect(() => {
    load();
  }, [load]);

  const idDoc = (docs || []).find((d) => d.group === 'IDENTITY');
  const vehicleDoc = (docs || []).find((d) => d.group === 'VEHICLE');
  const idOk = idDoc && idDoc.status !== 'REJECTED';

  const upload = async (docType) => {
    const file = await pickDocument();
    if (!file) return;
    setUploading(docType);
    try {
      await mobileApi.uploadDocument(docType, file);
      await load();
    } catch (err) {
      Alert.alert('Upload failed', err.message);
    } finally {
      setUploading(null);
    }
  };
  const chooseId = () =>
    Alert.alert(t('Which ID proof?'), null, [...ID_TYPES.map(([v, l]) => ({ text: l, onPress: () => upload(v) })), { text: t('Cancel'), style: 'cancel' }]);

  const save = async () => {
    const value = upi.trim();
    if (!UPI_RE.test(value)) return Alert.alert('UPI ID', 'Enter your UPI ID, for example 9876543210@ybl or name@okaxis.');
    if (gpay && gpay.length !== 10) return Alert.alert('GPay / PhonePe number', 'Enter a 10-digit number or leave it empty.');
    if (!idOk) return Alert.alert('ID proof', 'Upload a photo of your Aadhaar, PAN, driving licence or another ID.');
    setSaving(true);
    try {
      await mobileApi.updateProfile({ upi_id: value, ...(gpay ? { gpay_number: gpay } : {}) });
      onSaved && (await onSaved());
    } catch (err) {
      Alert.alert('Could not save', err.message);
    } finally {
      setSaving(false);
    }
  };

  const DocRow = ({ title, hint, doc, onPress, optional, busy }) => {
    const tone = doc ? DOC_TONE[doc.status] || DOC_TONE.PENDING : null;
    return (
      <Card style={s.docRow} onPress={onPress}>
        {doc ? (
          <Image source={mobileApi.authedImage(doc.file_path)} style={s.thumb} />
        ) : (
          <View style={[s.thumb, s.thumbEmpty]}>
            <Ionicons name="id-card-outline" size={22} color={colors.primary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.docTitle}>{doc ? doc.label : title}</Text>
          <Text style={s.docSub}>{doc ? (doc.rejection_note || hint) : hint}</Text>
          {tone ? <Badge label={tone[0]} tone={tone[1]} style={{ marginTop: 6, alignSelf: 'flex-start' }} /> : optional ? <Text style={s.optional}>{t('OPTIONAL')}</Text> : null}
        </View>
        {busy ? <ActivityIndicator color={colors.primary} /> : <Text style={s.action}>{doc ? t('Change') : t('Upload')}</Text>}
      </Card>
    );
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen footer={<Button label={t('Save payout details')} onPress={save} loading={saving} />}>
        <Header onBack={onBack} circle={false} />
        <Title sub={t('Needed once, so the payments team can send your earnings safely.')}>{t('Payout details')}</Title>
        <Field label={t('UPI ID')} icon="wallet-outline" value={upi} onChangeText={(v) => setUpi(v.replace(/\s/g, ''))} autoCapitalize="none" autoCorrect={false} placeholder="9876543210@ybl" hint={t('Your earnings are sent here.')} />
        <Field label={t('GPay / PhonePe number')} right={t('OPTIONAL')} prefix="+91" value={gpay} onChangeText={(v) => setGpay(onlyPhone(v))} keyboardType="number-pad" maxLength={10} placeholder="98765 43210" />
        <Text style={s.label}>{t('Documents')}</Text>
        {docs == null ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 12 }} /> : (
          <>
            <DocRow title={t('ID proof')} hint={t('Aadhaar, PAN, driving licence, voter ID or passport')} doc={idDoc} onPress={chooseId} busy={uploading && ID_TYPES.some(([v]) => v === uploading)} />
            <DocRow
              title={t('Vehicle proof')}
              hint={t('RC, purchase bill, or a Yulu rental screenshot')}
              doc={vehicleDoc}
              optional
              onPress={() => upload(vehicleDoc ? vehicleDoc.doc_type : vehicleProofDocType(rider.vehicle_category))}
              busy={uploading && !ID_TYPES.some(([v]) => v === uploading)}
            />
          </>
        )}
        <View style={s.secure}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
          <Text style={s.secureText}>{t('Documents are stored privately. Only the FlexRiders verification team can see them.')}</Text>
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    label: { fontSize: 14, fontWeight: '700', color: c.text, marginTop: 8, marginBottom: 10 },
    docRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, marginBottom: 10 },
    thumb: { width: 54, height: 54, borderRadius: 10, backgroundColor: c.surfaceAlt },
    thumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: c.primarySoft },
    docTitle: { fontSize: 15, fontWeight: '700', color: c.text },
    docSub: { fontSize: 12, color: c.textMuted, marginTop: 2 },
    optional: { fontSize: 11, fontWeight: '800', color: c.textSubtle, marginTop: 6 },
    action: { color: c.primary, fontWeight: '700', fontSize: 14 },
    secure: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: c.primarySoft, borderRadius: 14, padding: 14, marginTop: 8 },
    secureText: { flex: 1, fontSize: 13, color: c.primary, lineHeight: 18 },
  });
