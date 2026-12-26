// Rider sign-up, kept short for first-time riders: Step 1 name, mobile and password → (SMS code) →
// Step 3 selfie and vehicle → [account created] → Working Areas → Location. ID proof (Aadhaar etc.) and UPI
// are asked for at the first payout, not at sign-up.
// Everything is sent to the real backend; nothing is prefilled or invented.
import React, { useEffect, useRef, useState } from 'react';
import { Alert, Image, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { mobileApi } from '../../services/api';
import { useStyles, useTheme } from '../../theme';
import { useT } from '../../i18n';
import { AuthLayout, Button, Field, Header, LinkText, Screen, Title } from '../../components/ds';
import SelfieCapture from '../../components/SelfieCapture';
import { usesOwnershipProof } from '../../components/formFields';
import { onlyPhone } from '../../phone';
import { TermsCheckbox, TERMS_URL, PRIVACY_URL } from '../TermsConsentScreen';
import { VEHICLE_MODELS_BY_CATEGORY, isValidVehicleNumber, normalizeVehicleNumber } from '../../data/suggestions';

// Popular models for the chosen type; typing filters them (names starting with the text first).
export function matchModels(category, text) {
  const all = VEHICLE_MODELS_BY_CATEGORY[category] || [];
  const q = (text || '').trim().toLowerCase();
  if (!q) return all.slice(0, 8);
  const starts = all.filter((m) => m.toLowerCase().startsWith(q));
  const has = all.filter((m) => !m.toLowerCase().startsWith(q) && m.toLowerCase().includes(q));
  return [...starts, ...has].slice(0, 8);
}

export const ID_TYPES = [
  ['AADHAAR', 'Aadhaar Card (National ID)'],
  ['PAN', 'PAN Card'],
  ['DRIVING_LICENSE', 'Driving Licence'],
  ['VOTER_ID', 'Voter ID'],
  ['PASSPORT', 'Passport'],
];
export const VEHICLES = [
  ['TWO_WHEELER', 'Bike / Scooter', 'speedometer-outline'],
  ['CYCLE', 'Cycle', 'bicycle-outline'],
  ['E_BIKE', 'E-Bike / Yulu', 'flash-outline'],
  ['AUTO', 'Auto', 'car-outline'],
  ['THREE_WHEELER', '3 Wheeler', 'cube-outline'],
];
// Document photos are resized to at most 1600 px on the long side: still sharp enough to read an ID card,
// but a few hundred KB instead of several MB, so uploads finish quickly on mobile data.
const DOC_EDGE = 1600;
export async function shrinkDocument(asset) {
  try {
    const long = Math.max(asset.width || 0, asset.height || 0);
    if (long && long <= DOC_EDGE) return asset;
    const resize = (asset.width || 0) >= (asset.height || 0) ? { width: DOC_EDGE } : { height: DOC_EDGE };
    const small = await ImageManipulator.manipulateAsync(asset.uri, [{ resize }], { compress: 0.75, format: ImageManipulator.SaveFormat.JPEG });
    const base = (asset.fileName || 'document').replace(/\.[^.]+$/, '');
    return { ...asset, uri: small.uri, width: small.width, height: small.height, mimeType: 'image/jpeg', fileName: `${base}.jpg` };
  } catch {
    return asset; // Upload the original rather than fail
  }
}

/** Pick a document photo (camera or gallery). Returns the asset or null. */
export async function pickDocument() {
  return new Promise((resolve) => {
    const open = async (camera) => {
      try {
        const perm = camera ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true };
        if (!perm.granted) {
          Alert.alert('Camera access needed', 'Allow camera access in Settings to photograph your document.');
          return resolve(null);
        }
        const opts = { mediaTypes: ['images'], quality: 0.7, allowsEditing: false };
        const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
        if (res.canceled || !res.assets || !res.assets.length) return resolve(null);
        resolve(await shrinkDocument(res.assets[0]));
      } catch (err) {
        Alert.alert('Could not open', err.message);
        resolve(null);
      }
    };
    Alert.alert('Upload document', 'Take a clear photo of the whole document.', [
      { text: 'Take photo', onPress: () => open(true) },
      { text: 'Choose from gallery', onPress: () => open(false) },
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(null) },
    ]);
  });
}

function UploadBox({ file, onPick, hint }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={s.upload} onPress={onPick} activeOpacity={0.85}>
      {file ? (
        <>
          <Image source={{ uri: file.uri }} style={s.uploadThumb} />
          <Text style={s.uploadLink}>Replace {file.fileName || 'photo'}</Text>
        </>
      ) : (
        <>
          <Ionicons name="cloud-upload-outline" size={30} color={colors.primary} />
          <Text style={s.uploadLink}>Click to upload document</Text>
          {hint ? <Text style={s.uploadHint}>{hint}</Text> : null}
        </>
      )}
    </TouchableOpacity>
  );
}

/** Vehicle type grid, model suggestions, number and proof upload: used at sign-up and when a rider changes
 * vehicle in settings. value: { vehicle_category, vehicle_type, vehicle_number }; onChange(patch). */
export function VehicleFields({ value, onChange, file, onPickFile, proofRequired = true, showModel = true }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const noRc = usesOwnershipProof(value.vehicle_category);
  return (
    <>
      <Text style={s.label}>{t('Select Vehicle Type')}</Text>
      <View style={s.vehicleGrid}>
        {VEHICLES.map(([key, label, icon]) => {
          const on = value.vehicle_category === key;
          return (
            <TouchableOpacity key={key} style={[s.vehicle, on && s.vehicleOn]} onPress={() => onChange({ vehicle_category: key, vehicle_type: on ? value.vehicle_type : '' })} activeOpacity={0.85}>
              <View style={[s.vehicleIcon, on && { backgroundColor: colors.primary }]}>
                <Ionicons name={icon} size={24} color={on ? '#FFFFFF' : colors.text} />
              </View>
              <Text style={[s.vehicleText, on && { color: colors.primary }]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {showModel ? (
        <>
          <Field label={t('Vehicle Model')} value={value.vehicle_type} onChangeText={(v) => onChange({ vehicle_type: v })} placeholder={value.vehicle_category ? 'Type or pick a model' : 'Select a vehicle type first'} style={{ marginBottom: 8 }} />
          {value.vehicle_category ? (
            <View style={s.modelChips}>
              {matchModels(value.vehicle_category, value.vehicle_type).map((m) => (
                <TouchableOpacity key={m} style={[s.modelChip, m === value.vehicle_type && s.modelChipOn]} onPress={() => onChange({ vehicle_type: m })}>
                  <Text style={[s.modelChipText, m === value.vehicle_type && { color: '#FFFFFF' }]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
      <Field
        label={t('Vehicle Number Plate')}
        right={t('OPTIONAL')}
        value={value.vehicle_number}
        onChangeText={(v) => onChange({ vehicle_number: v })}
        autoCapitalize="characters"
        placeholder="e.g. HR26DK8337"
        hint="You can skip this if your vehicle has no number plate."
      />
      {proofRequired ? (
        <>
          <Text style={s.label}>
            {value.vehicle_category === 'E_BIKE' ? 'Purchase Bill / Rental Proof' : noRc ? 'Proof of Ownership / Purchase Bill' : 'Vehicle RC'}
          </Text>
          <UploadBox
            file={file}
            onPick={onPickFile}
            hint={value.vehicle_category === 'E_BIKE' ? 'Bill, or a screenshot of your rental (e.g. Yulu) (Max 8 MB)' : 'Upload clear photo of bill, RC or frame serial tag (Max 8 MB)'}
          />
        </>
      ) : null}
    </>
  );
}

/** "STEP 2 OF 3" with a segmented progress bar, so riders always know how much is left. */
function StepBar({ step, total }) {
  const s = useStyles(makeStyles);
  return (
    <View style={{ marginBottom: 18 }}>
      <Text style={s.stepText}>{`STEP ${step} OF ${total}`}</Text>
      <View style={s.stepRow}>
        {Array.from({ length: total }).map((_, i) => (
          <View key={i} style={[s.stepSeg, i < step && s.stepSegOn]} />
        ))}
      </View>
    </View>
  );
}

export function CodeBoxes({ value, onChange, length = 6 }) {
  const s = useStyles(makeStyles);
  const input = useRef(null);
  return (
    <TouchableOpacity activeOpacity={1} onPress={() => input.current && input.current.focus()} style={s.codeRow}>
      {Array.from({ length }).map((_, i) => (
        <View key={i} style={[s.codeBox, i === value.length && s.codeBoxOn]}>
          <Text style={s.codeText}>{value[i] || '•'}</Text>
        </View>
      ))}
      <TextInput
        ref={input}
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, length))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        autoFocus
        maxLength={length}
        style={s.hiddenInput}
      />
    </TouchableOpacity>
  );
}

export default function RiderSignup({ onBack, onLogin, onBrandLogin, onRegistered, initialReferralCode = '' }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const [step, setStep] = useState('account');
  const [busy, setBusy] = useState(false);
  const [config, setConfig] = useState({ selfie_required: true, email_required: false, terms_url: TERMS_URL, privacy_url: PRIVACY_URL });
  const [f, setF] = useState({ mobile: '', email: '', password: '', full_name: '', vehicle_category: '', vehicle_type: '', vehicle_number: '', referral_code: initialReferralCode });
  const [accepted, setAccepted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showEmail, setShowEmail] = useState(false);
  const [showReferral, setShowReferral] = useState(Boolean(initialReferralCode));
  const [code, setCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const smsLen = config.sms_code_length || 4; // Digits in the SMS code (6 with Twilio Verify)
  const [phoneProof, setPhoneProof] = useState({ number: '', proof: '' });
  const [codeSentAt, setCodeSentAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [selfie, setSelfie] = useState(null);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    mobileApi.getAppConfig().then((c) => setConfig((p) => ({ ...p, ...c }))).catch(() => {});
  }, []);
  useEffect(() => {
    if (step !== 'email' && step !== 'phone') return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [step]);

  const digits = f.mobile.replace(/\D/g, '');
  // Sign-up is mobile number + password only: no SMS code here. Codes are used only to log in with the
  // mobile number or to reset a forgotten password.
  const smsAtSignup = false;
  const needsEmailCode = Boolean(config.email_required && f.email.trim());
  const back = {
    phone: 'account',
    email: smsAtSignup ? 'phone' : 'account',
    profile: needsEmailCode ? 'email' : smsAtSignup ? 'phone' : 'account',
  }[step];

  const sendCode = async () => {
    setBusy(true);
    try {
      await mobileApi.sendEmailCode(f.email.trim());
      setCodeSentAt(Date.now());
      setStep('email');
    } catch (err) {
      // No email delivery configured and email optional: continue without the code.
      if (!config.email_required && /isn't available/i.test(err.message || '')) setStep('profile');
      else Alert.alert('Could not send code', err.message);
    } finally {
      setBusy(false);
    }
  };

  // Real SMS to the number (through the SMS gateway phone), when the server has one set up.
  const sendPhoneCode = async () => {
    setBusy(true);
    try {
      const res = await mobileApi.sendPhoneCode(digits);
      // Local SMS test mode: the server shows the code instead of texting it.
      if (res && res.test_code) Alert.alert('Test mode', `No SMS is sent in test mode. Your code is ${res.test_code}.`);
      setPhoneCode('');
      setCodeSentAt(Date.now());
      setStep('phone');
    } catch (err) {
      Alert.alert('Could not send code', err.message);
    } finally {
      setBusy(false);
    }
  };

  const afterPhone = () => (needsEmailCode ? sendCode() : setStep('profile'));

  const verifyPhone = async () => {
    setBusy(true);
    try {
      const { phone_proof } = await mobileApi.verifyPhoneCode(digits, phoneCode);
      setPhoneProof({ number: digits, proof: phone_proof });
      afterPhone();
    } catch (err) {
      Alert.alert('Incorrect code', err.message);
    } finally {
      setBusy(false);
    }
  };

  const accountNext = () => {
    if (f.full_name.trim().length < 2) return Alert.alert('Full name', 'Enter your full name.');
    if (digits.length !== 10) return Alert.alert('Mobile number', 'Enter your 10-digit mobile number.');
    if (config.email_required && !f.email.trim()) return Alert.alert('Email', 'Enter your email address.');
    if (f.email.trim() && !/^\S+@\S+\.\S+$/.test(f.email.trim())) return Alert.alert('Email', 'Enter a valid email address.');
    if (f.password.length < 6) return Alert.alert('Password', 'Use at least 6 characters.');
    if (!accepted) return Alert.alert('Terms & Privacy', 'Please agree to the Terms & Conditions and Privacy Policy.');
    if (smsAtSignup && phoneProof.number !== digits) return sendPhoneCode();
    afterPhone();
  };

  const submit = async () => {
    if (config.selfie_required !== false && !selfie) return Alert.alert('Profile photo', 'Take a clear selfie. Only the FlexRiders team can see it.');
    if (!f.vehicle_category) return Alert.alert('Vehicle', 'Select your vehicle type.');
    if (f.vehicle_number.trim() && !isValidVehicleNumber(f.vehicle_number))
      return Alert.alert('Number plate', 'Check the number plate, e.g. HR26DK8337, or leave it empty.');
    setBusy(true);
    try {
      const result = await mobileApi.register({
        full_name: f.full_name.trim(),
        mobile_number: digits,
        email: f.email.trim() || undefined,
        email_code: config.email_required ? code : undefined,
        phone_proof: phoneProof.number === digits ? phoneProof.proof : undefined,
        password: f.password,
        vehicle_category: f.vehicle_category,
        vehicle_type: f.vehicle_type.trim() || undefined,
        vehicle_number: f.vehicle_number.trim() ? normalizeVehicleNumber(f.vehicle_number) : undefined,
        referral_code: f.referral_code.trim() || undefined,
        selfie: selfie ? selfie.base64 : undefined,
        accept_terms: true,
      });
      onRegistered(result);
    } catch (err) {
      Alert.alert('Could not create account', err.message);
    } finally {
      setBusy(false);
    }
  };

  const totalSteps = smsAtSignup ? 3 : 2;
  const wrap = (children, footer) => (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen footer={footer}>{children}</Screen>
    </KeyboardAvoidingView>
  );

  if (step === 'account') {
    return (
      <AuthLayout
        onBack={onBack}
        top={<StepBar step={1} total={totalSteps} />}
        title={t('Create your rider account')}
        subtitle={t('Earn extra on the rides you already take. Sign-up takes about 2 minutes.')}
      >
        <Field label={t('Full Name')} icon="person-outline" value={f.full_name} onChangeText={set('full_name')} placeholder="As on your ID" autoComplete="name" />
        <Field
          label={t('Mobile Number')}
          prefix="+91"
          value={f.mobile}
          onChangeText={(v) => set('mobile')(onlyPhone(v))}
          keyboardType="number-pad"
          maxLength={10}
          placeholder="98765 43210"
          autoComplete="tel"
          hint={t('This is your login ID.')}
        />
        <Field
          label={t('Create Password')}
          value={f.password}
          onChangeText={set('password')}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="At least 6 characters"
          style={{ marginBottom: 8 }}
          trailing={
            <TouchableOpacity
              onPress={() => setShowPassword(!showPassword)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            >
              <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textMuted} />
            </TouchableOpacity>
          }
        />
        {config.email_required || showEmail ? (
          <Field
            label={t('Email Address')}
            right={config.email_required ? null : t('OPTIONAL')}
            value={f.email}
            onChangeText={set('email')}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholder="Enter email address"
            style={{ marginTop: 8 }}
          />
        ) : null}
        {showReferral ? (
          <Field label="Referral code" right={t('OPTIONAL')} value={f.referral_code} onChangeText={(v) => set('referral_code')(v.toUpperCase())} autoCapitalize="characters" placeholder="Friend's code" style={{ marginTop: 8 }} />
        ) : null}
        {!showReferral || (!config.email_required && !showEmail) ? (
          <View style={s.extraLinks}>
            {!config.email_required && !showEmail ? <LinkText onPress={() => setShowEmail(true)} style={{ fontSize: 14 }}>+ Add email</LinkText> : null}
            {!showReferral ? <LinkText onPress={() => setShowReferral(true)} style={{ fontSize: 14 }}>Have a referral code?</LinkText> : null}
          </View>
        ) : null}
        <TermsCheckbox checked={accepted} onChange={setAccepted} termsUrl={config.terms_url} privacyUrl={config.privacy_url} />
        <Button label={t('Continue')} onPress={accountNext} loading={busy} style={{ marginTop: 18 }} />
        <Text style={[s.prompt, { marginTop: 20 }]}>
          {t('Already have an account?')}  <LinkText onPress={onLogin}>{t('Login')}</LinkText>
        </Text>
        {onBrandLogin ? (
          <Text style={[s.small, { marginTop: 12 }]}>
            {t('Are you a brand?')}  <LinkText onPress={onBrandLogin} style={{ fontSize: 14 }}>{t('Login as Brand')}</LinkText>
          </Text>
        ) : null}
      </AuthLayout>
    );
  }

  if (step === 'phone') {
    const wait = Math.max(0, 45 - Math.floor((now - codeSentAt) / 1000));
    return wrap(
      <>
        <Header onBack={() => setStep('account')} />
        <StepBar step={2} total={totalSteps} />
        <Title sub={`Enter the ${smsLen}-digit code we sent by SMS to +91 ${digits.slice(0, 5)} ${digits.slice(5)}`}>{t('Verify your number')}</Title>
        <CodeBoxes value={phoneCode} onChange={setPhoneCode} length={smsLen} />
        <Text style={[s.prompt, { marginTop: 22 }]}>
          Didn't receive code?{' '}
          {wait > 0 ? <Text style={{ fontWeight: '700' }}>Resend in 0:{String(wait).padStart(2, '0')}s</Text> : <LinkText onPress={sendPhoneCode}>Resend</LinkText>}
        </Text>
        <Text style={[s.prompt, { marginTop: 10 }]}>
          Wrong number? <LinkText onPress={() => setStep('account')}>Change it</LinkText>
        </Text>
      </>,
      <Button label={t('Verify')} disabled={phoneCode.length !== smsLen} loading={busy} onPress={verifyPhone} />
    );
  }

  if (step === 'email') {
    const wait = Math.max(0, 45 - Math.floor((now - codeSentAt) / 1000));
    return wrap(
      <>
        <Header onBack={() => setStep('account')} />
        <View style={{ height: 40 }} />
        <Title sub={`We have sent a 6-digit code to ${f.email.trim()}`}>{t('Verify Your Email')}</Title>
        <CodeBoxes value={code} onChange={setCode} />
        <Text style={[s.prompt, { marginTop: 22 }]}>
          Didn't receive code?{' '}
          {wait > 0 ? <Text style={{ fontWeight: '700' }}>Resend in 0:{String(wait).padStart(2, '0')}s</Text> : <LinkText onPress={sendCode}>Resend</LinkText>}
        </Text>
      </>,
      <Button label={t('Verify')} disabled={code.length !== 6} onPress={() => setStep('profile')} />
    );
  }

  // Step 3: selfie and vehicle; the account is created here.
  return wrap(
    <>
      <Header onBack={() => setStep(back)} />
      <StepBar step={totalSteps} total={totalSteps} />
      <Title sub={t('Add a clear selfie and choose the vehicle you ride.')}>{t('Your photo & vehicle')}</Title>
      <View style={{ alignItems: 'center', marginBottom: 16 }}>
        <SelfieCapture value={selfie} onChange={setSelfie} />
      </View>
      <VehicleFields value={f} onChange={(patch) => setF((p) => ({ ...p, ...patch }))} proofRequired={false} showModel={false} />
      <View style={[s.secure, { marginTop: 4 }]}>
        <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary} />
        <Text style={s.secureText}>{t('Your photo is private. ID proof and UPI are asked only when you take your first payout.')}</Text>
      </View>
    </>,
    <Button label={t('Create account')} onPress={submit} loading={busy} />
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    label: { fontSize: 14, fontWeight: '700', color: c.text, marginBottom: 8 },
    stepText: { fontSize: 12, fontWeight: '800', letterSpacing: 1, color: c.primary, marginBottom: 8 },
    stepRow: { flexDirection: 'row', gap: 6 },
    stepSeg: { flex: 1, height: 4, borderRadius: 2, backgroundColor: c.border },
    stepSegOn: { backgroundColor: c.primary },
    extraLinks: { flexDirection: 'row', gap: 18, marginTop: 4, marginBottom: 8 },
    prompt: { textAlign: 'center', fontSize: 15, color: c.textMuted },
    small: { textAlign: 'center', fontSize: 14, color: c.textMuted },
    meter: { flexDirection: 'row', gap: 6 },
    meterBar: { flex: 1, height: 5, borderRadius: 3, backgroundColor: c.border },
    meterText: { fontSize: 13, fontWeight: '700', marginTop: 6 },
    codeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
    codeBox: { width: 48, height: 58, borderRadius: 14, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.primaryFaint, alignItems: 'center', justifyContent: 'center' },
    codeBoxOn: { borderColor: c.primary },
    codeText: { fontSize: 24, fontWeight: '800', color: c.text },
    hiddenInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },
    select: { minHeight: 56, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    selectText: { fontSize: 16, color: c.text, flex: 1 },
    upload: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.primary, borderRadius: 18, padding: 22, alignItems: 'center', gap: 8, marginBottom: 16, backgroundColor: c.surface },
    uploadThumb: { width: 180, height: 110, borderRadius: 12, backgroundColor: c.surfaceAlt },
    uploadLink: { color: c.primary, fontWeight: '700', fontSize: 15 },
    uploadHint: { color: c.textMuted, fontSize: 12, textAlign: 'center' },
    infoCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, marginBottom: 18 },
    infoText: { flex: 1, fontSize: 13, lineHeight: 18 },
    secure: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: c.primarySoft, borderRadius: 14, padding: 14 },
    secureText: { flex: 1, fontSize: 13, color: c.primary, lineHeight: 18 },
    vehicleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginBottom: 18 },
    vehicle: { width: '47%', flexGrow: 1, alignItems: 'center', gap: 10, paddingVertical: 18, borderRadius: 18, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface },
    vehicleOn: { borderColor: c.primary, backgroundColor: c.primarySoft },
    vehicleIcon: { width: 48, height: 48, borderRadius: 15, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    vehicleText: { fontSize: 16, fontWeight: '700', color: c.text },
    modelChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
    modelChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    modelChipOn: { backgroundColor: c.primary, borderColor: c.primary },
    modelChipText: { fontSize: 13, fontWeight: '600', color: c.text },
  });
