import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { mobileApi } from '../services/api';
import { useStyles, useTheme } from '../theme';
import { useT } from '../i18n';
import { Button, Field, Header, Screen, Title } from '../components/ds';
import { PasswordField } from '../components/formFields';
import { phoneOrEmail } from '../phone';

const isPhone = (v) => !v.includes('@') && v.replace(/\D/g, '').length === 10;

/** Forgot password: the rider gets a one-time code (SMS, or a phone call when the server offers it), sets a
 * new password and is logged straight in. Brands use the same screen. With an email, the code goes to the
 * mobile number on that account (or by email once email sending is set up). */
export default function ForgotPasswordScreen({ initialIdentifier = '', onBack, onDone, onLoggedIn, onUseOtp }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const [identifier, setIdentifier] = useState(phoneOrEmail(initialIdentifier));
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [channel, setChannel] = useState('SMS'); // Where the code went: SMS | EMAIL
  const [codeLength, setCodeLength] = useState(4);
  const [voiceOtp, setVoiceOtp] = useState(false);
  const [otpLogin, setOtpLogin] = useState(false);

  useEffect(() => {
    mobileApi
      .getAppConfig()
      .then((c) => {
        setVoiceOtp(Boolean(c.voice_otp));
        setOtpLogin(Boolean(c.otp_login));
      })
      .catch(() => {});
  }, []);

  const sendCode = async (how) => {
    const value = identifier.trim();
    if (!value) return Alert.alert('Mobile number', 'Enter your registered 10-digit mobile number.');
    if (!value.includes('@') && !isPhone(value)) return Alert.alert('Mobile number', 'Enter your 10-digit mobile number.');
    setLoading(true);
    try {
      const res = await mobileApi.forgotPassword(value, how === 'call' ? 'call' : undefined);
      const message =
        how === 'call' ? "If this number has a FlexRiders account, you'll get a call now that reads out your code." : res.message;
      setNotice(res.test_code ? `${message}\n\nTest mode (nothing sent): your code is ${res.test_code}.` : message);
      setChannel(res.channel || 'SMS');
      setCodeLength(res.code_length || 4);
      setCode('');
      setSent(true);
    } catch (err) {
      Alert.alert('Could not send the code', err.message);
    } finally {
      setLoading(false);
    }
  };

  const reset = async () => {
    if (code.length !== codeLength) return Alert.alert('Code', `Enter the ${codeLength}-digit code.`);
    if (password.length < 6) return Alert.alert('New password', 'Use at least 6 characters.');
    if (password !== confirm) return Alert.alert('New password', "The two passwords don't match.");
    setLoading(true);
    try {
      const res = await mobileApi.resetPassword(identifier.trim(), code, password);
      if (res.access_token && onLoggedIn) {
        await onLoggedIn(res); // Code by SMS or call: straight into the app
        return;
      }
      Alert.alert('Password changed', res.message, [{ text: 'Log in', onPress: onDone }]);
    } catch (err) {
      Alert.alert('Could not reset the password', err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Screen
        footer={
          sent ? (
            <Button label={channel === 'EMAIL' ? t('Set New Password') : t('Set password & log in')} loading={loading} onPress={reset} />
          ) : (
            <Button label={t('Send code by SMS')} loading={loading} onPress={() => sendCode()} />
          )
        }
      >
        <Header onBack={onBack} circle={false} />
        <View style={{ height: 16 }} />
        <Title sub={sent ? notice : t("Enter your registered mobile number. We'll send you a one-time code, then you set a new password and you're logged in.")}>
          {sent ? t('Enter the code') : t('Forgot password?')}
        </Title>
        <Field
          label={t('Mobile number')}
          prefix={identifier.includes('@') ? undefined : '+91'}
          value={identifier}
          onChangeText={(v) => setIdentifier(phoneOrEmail(v))}
          keyboardType="number-pad"
          autoCapitalize="none"
          maxLength={identifier.includes('@') ? 120 : 10}
          placeholder="98765 43210"
          editable={!sent}
        />
        {!sent ? (
          <>
            {voiceOtp ? (
              <TouchableOpacity onPress={() => sendCode('call')} style={s.callRow} disabled={loading} accessibilityRole="button">
                <Ionicons name="call-outline" size={18} color={colors.primary} />
                <Text style={s.link}>{t('Get the code by phone call instead')}</Text>
              </TouchableOpacity>
            ) : null}
            {onUseOtp && otpLogin ? (
              <TouchableOpacity onPress={onUseOtp} style={s.callRow} accessibilityRole="button">
                <Ionicons name="keypad-outline" size={18} color={colors.primary} />
                <Text style={s.link}>{t('Just want to get in? Log in with OTP')}</Text>
              </TouchableOpacity>
            ) : null}
          </>
        ) : (
          <>
            <Field
              label={`${codeLength}-digit code`}
              value={code}
              onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, codeLength))}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="sms-otp"
              maxLength={codeLength}
              placeholder={'•'.repeat(codeLength)}
            />
            <PasswordField label={t('New password')} required value={password} onChangeText={setPassword} placeholder="At least 6 characters" />
            <PasswordField label={t('Confirm new password')} required value={confirm} onChangeText={setConfirm} placeholder="Type it again" />
            <View style={s.resendRow}>
              <TouchableOpacity onPress={() => sendCode()} disabled={loading} hitSlop={8}>
                <Text style={s.link}>{t('Resend SMS')}</Text>
              </TouchableOpacity>
              {voiceOtp ? (
                <TouchableOpacity onPress={() => sendCode('call')} disabled={loading} hitSlop={8}>
                  <Text style={s.link}>{t('Call me instead')}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    link: { color: c.primary, fontWeight: '700', fontSize: 15 },
    callRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
    resendRow: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginTop: 8 },
  });
