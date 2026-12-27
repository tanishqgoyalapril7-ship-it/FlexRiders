// FlexRiders rider-app design kit: back-circle headers, 54 px buttons, tinted fields that light up on focus,
// soft-shadow cards, option cards, chips, status badges, a segmented control, a blue auth header,
// icon chips and grouped list rows. Theme-aware.
import React, { useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStyles, useTheme } from '../theme';

/** Keyboard offset for KeyboardAvoidingView. The app sits in a SafeAreaView that starts below the status
 *  bar, and KeyboardAvoidingView measures itself from there while the keyboard's position is from the
 *  top of the screen, so without this the room it makes is short by the status bar (the field typed in
 *  ends up half under the keyboard). */
export function useKeyboardOffset() {
  return useSafeAreaInsets().top;
}

/** KeyboardAvoidingView with the app's settings: padding (the app is edge-to-edge, so Android doesn't
 *  resize the window for the keyboard) and the status-bar offset above. Use it for any screen with typing. */
export function KeyboardView({ style, children }) {
  const keyboardOffset = useKeyboardOffset();
  return (
    <KeyboardAvoidingView style={style} behavior="padding" keyboardVerticalOffset={keyboardOffset}>
      {children}
    </KeyboardAvoidingView>
  );
}

export function Screen({ children, scroll = true, footer, style, contentStyle }) {
  const s = useStyles(makeStyles);
  return (
    // The app draws edge-to-edge, so Android no longer shrinks the window for the keyboard: the screen
    // makes room itself (padding), and the content scrolls, so a field being typed in stays visible.
    <KeyboardView style={[s.screen, style]}>
      {scroll ? (
        <ScrollView contentContainerStyle={[s.content, contentStyle]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
      ) : (
        <View style={[s.content, { flex: 1 }, contentStyle]}>{children}</View>
      )}
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </KeyboardView>
  );
}

export function Header({ title, onBack, right, circle = true }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View style={s.header}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={circle ? s.backCircle : s.back} hitSlop={8} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </TouchableOpacity>
      ) : null}
      <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
      {right || null}
    </View>
  );
}

export function Title({ children, sub }) {
  const s = useStyles(makeStyles);
  return (
    <View style={{ marginBottom: 22 }}>
      <Text style={s.title}>{children}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

export function Button({ label, onPress, loading, disabled, tone = 'primary', style, icon }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const bg = { primary: colors.primary, secondary: colors.primarySoft, warning: colors.warning, danger: colors.danger, muted: colors.surfaceAlt, soft: colors.dangerSoft, outline: colors.surface }[tone];
  const fg = { muted: colors.textMuted, soft: colors.danger, outline: colors.primary, secondary: colors.primaryDark }[tone] || '#FFFFFF';
  const inactive = disabled || loading;
  return (
    <TouchableOpacity
      style={[s.button, { backgroundColor: bg }, tone === 'primary' && !inactive && s.raised, tone === 'outline' && { borderWidth: 1, borderColor: colors.border }, inactive && tone !== 'muted' && { opacity: 0.5 }, style]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.85}
      accessibilityRole="button"
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
          <Text style={[s.buttonText, { color: fg }]}>{label}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export function LinkText({ children, onPress, style }) {
  const s = useStyles(makeStyles);
  return (
    <Text style={[s.link, style]} onPress={onPress} suppressHighlighting>
      {children}
    </Text>
  );
}

export function Field({ label, right, icon, hint, hintTone, prefix, style, trailing, ...input }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const error = hintTone === 'danger';
  return (
    <View style={[{ marginBottom: 16 }, style]}>
      {label ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={s.label}>{label}</Text>
          {right ? <Text style={s.labelRight}>{right}</Text> : null}
        </View>
      ) : null}
      <View style={[s.field, focused && s.fieldFocused, error && { borderColor: colors.danger }, input.editable === false && { backgroundColor: colors.surfaceAlt }]}>
        {icon ? <Ionicons name={icon} size={19} color={focused ? colors.primary : colors.textMuted} style={{ marginRight: 10 }} /> : null}
        {prefix ? <Text style={s.prefix}>{prefix}</Text> : null}
        <TextInput
          style={s.input}
          placeholderTextColor={colors.textSubtle}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus && input.onFocus(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur && input.onBlur(e);
          }}
        />
        {trailing || null}
      </View>
      {hint ? <Text style={[s.hint, hintTone && { color: colors[hintTone] }]}>{hint}</Text> : null}
    </View>
  );
}

export function Card({ children, style, onPress }) {
  const s = useStyles(makeStyles);
  const Comp = onPress ? TouchableOpacity : View;
  return (
    <Comp style={[s.card, style]} onPress={onPress} activeOpacity={0.85}>
      {children}
    </Comp>
  );
}

export function OptionCard({ selected, onPress, icon, title, text, style }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      style={[s.option, selected && s.optionSelected, style]}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
    >
      {icon ? (
        <View style={[s.optionIcon, selected && { backgroundColor: colors.primarySoft }]}>
          <Ionicons name={icon} size={24} color={selected ? colors.primary : colors.textMuted} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={s.optionTitle}>{title}</Text>
        {text ? <Text style={s.optionText}>{text}</Text> : null}
      </View>
      {icon ? null : (
        <View style={[s.radio, selected && s.radioOn]}>{selected ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}</View>
      )}
    </TouchableOpacity>
  );
}

const TONES = {
  success: ['success', 'successSoft'],
  warning: ['warning', 'warningSoft'],
  danger: ['danger', 'dangerSoft'],
  primary: ['primary', 'primarySoft'],
  neutral: ['textMuted', 'surfaceAlt'],
};

export function Badge({ label, tone = 'neutral', icon, style }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const [fg, bg] = TONES[tone].map((k) => colors[k]);
  return (
    <View style={[s.badge, { backgroundColor: bg }, style]}>
      {icon ? <Ionicons name={icon} size={12} color={fg} /> : <View style={[s.badgeDot, { backgroundColor: fg }]} />}
      <Text style={[s.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

/** solid: the selected chip is filled with the primary colour (white text) instead of the soft tint. */
export function Chip({ label, active, solid, onPress, onRemove, style }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <TouchableOpacity style={[s.chip, active && (solid ? s.chipSolid : s.chipActive), style]} onPress={onPress} disabled={!onPress && !onRemove} activeOpacity={0.85}>
      <Text style={[s.chipText, active && (solid ? s.chipTextSolid : s.chipTextActive)]}>{label}</Text>
      {onRemove ? (
        <TouchableOpacity onPress={onRemove} hitSlop={8} accessibilityLabel={`Remove ${label}`}>
          <Ionicons name="close-circle-outline" size={18} color={active ? (solid ? colors.onPrimary : colors.primary) : colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

export function Segmented({ options, value, onChange }) {
  const s = useStyles(makeStyles);
  return (
    <View style={s.segmented}>
      {options.map(([key, label]) => (
        <TouchableOpacity key={key} style={[s.segment, value === key && s.segmentOn]} onPress={() => onChange(key)} activeOpacity={0.85}>
          <Text style={[s.segmentText, value === key && s.segmentTextOn]}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export function Section({ children }) {
  const s = useStyles(makeStyles);
  return <Text style={s.section}>{children}</Text>;
}

export function Empty({ icon, title, text }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={30} color={colors.textSubtle} />
      <Text style={s.emptyTitle}>{title}</Text>
      {text ? <Text style={s.emptyText}>{text}</Text> : null}
    </View>
  );
}

export function Dots({ count, index }) {
  const s = useStyles(makeStyles);
  return (
    <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={[s.dot, i === index && s.dotOn]} />
      ))}
    </View>
  );
}

/** Soft rings drawn behind the logo on the blue header. */
export function Ripples({ size = 360 }) {
  return (
    <View style={{ width: size, height: size }} pointerEvents="none">
      {[0.95, 0.75, 0.55, 0.35].map((f, i) => {
        const d = size * f;
        return (
          <View
            key={f}
            style={{ position: 'absolute', left: (size - d) / 2, top: (size - d) / 2, width: d, height: d, borderRadius: d / 2, borderWidth: 1.5, borderColor: `rgba(255,255,255,${0.07 + i * 0.03})` }}
          />
        );
      })}
    </View>
  );
}

/** Login / sign-up frame: blue header with the logo, then a white sheet with the form. */
export function AuthLayout({ title, subtitle, children, footer, onBack, tagline = 'Ride. Advertise. Earn.', top }) {
  const s = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  return (
    // Edge-to-edge on Android too: make room for the keyboard on both platforms (see Screen).
    <KeyboardView style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1, backgroundColor: s.authSheet.backgroundColor }} contentContainerStyle={s.authScroll} keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
        <View style={[s.authBand, { paddingTop: insets.top + 24 }]}>
          <View style={s.authRipples}>
            <Ripples />
          </View>
          {onBack ? (
            <TouchableOpacity onPress={onBack} style={[s.authBack, { top: insets.top + 12 }]} hitSlop={8} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
          <View style={s.authMark}>
            <Image source={require('../../assets/logo-tile.png')} style={s.authLogo} accessibilityLabel="FlexRiders logo" />
          </View>
          <Text style={s.authBrand}>FlexRiders</Text>
          {tagline ? <Text style={s.authTagline}>{tagline}</Text> : null}
        </View>
        <View style={[s.authSheet, { paddingBottom: insets.bottom + 24 }]}>
          {top || null}
          {title ? <Text style={s.authTitle}>{title}</Text> : null}
          {subtitle ? <Text style={s.authSub}>{subtitle}</Text> : null}
          <View style={{ marginTop: title || subtitle ? 22 : 0 }}>{children}</View>
          {footer ? <View style={s.authFooter}>{footer}</View> : null}
        </View>
      </ScrollView>
    </KeyboardView>
  );
}

/** Rounded-square tinted icon, used in list rows, stats and info cards. */
export function IconChip({ icon, tone = 'primary', size = 36 }) {
  const { colors } = useTheme();
  const [fg, bg] = (TONES[tone] || TONES.primary).map((k) => colors[k]);
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.5} color={fg} />
    </View>
  );
}

/** Large title for top-level tab screens. */
export function ScreenHeader({ title, sub, right }) {
  const s = useStyles(makeStyles);
  return (
    <View style={s.screenHeader}>
      <View style={{ flex: 1 }}>
        <Text style={s.screenTitle}>{title}</Text>
        {sub ? <Text style={s.screenSub}>{sub}</Text> : null}
      </View>
      {right || null}
    </View>
  );
}

/** Inset grouped list: one surface with hairline separators between rows. */
export function ListGroup({ title, children, footer, style }) {
  const s = useStyles(makeStyles);
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={[{ gap: 8, marginBottom: 18 }, style]}>
      {title ? <Text style={s.groupTitle}>{title}</Text> : null}
      <View style={s.groupSurface}>
        {rows.map((child, i) => (
          <View key={i}>
            {child}
            {i < rows.length - 1 ? <View style={s.groupSep} /> : null}
          </View>
        ))}
      </View>
      {footer ? <Text style={s.groupFooter}>{footer}</Text> : null}
    </View>
  );
}

export function ListRow({ icon, tone = 'primary', label, sublabel, value, valueTone, right, onPress, destructive }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const content = (
    <View style={s.row}>
      {icon ? <IconChip icon={icon} size={34} tone={destructive ? 'danger' : tone} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[s.rowLabel, destructive && { color: colors.danger }]}>{label}</Text>
        {sublabel ? <Text style={s.rowSub}>{sublabel}</Text> : null}
      </View>
      {value ? <Text style={[s.rowValue, valueTone && { color: colors[valueTone] }]} numberOfLines={1}>{value}</Text> : null}
      {right || null}
      {onPress && !right ? <Ionicons name="chevron-forward" size={18} color={colors.textSubtle} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.6} accessibilityRole="button">
      {content}
    </TouchableOpacity>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    content: { paddingHorizontal: 20, paddingBottom: 24 },
    footer: { paddingHorizontal: 20, paddingBottom: 16, paddingTop: 10, backgroundColor: c.background, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingBottom: 16 },
    back: { paddingVertical: 4 },
    backCircle: { width: 40, height: 40, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', shadowColor: c.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
    headerTitle: { flex: 1, fontSize: 19, fontWeight: '800', color: c.text, letterSpacing: -0.2 },
    title: { fontSize: 28, fontWeight: '800', color: c.text, lineHeight: 34, letterSpacing: -0.5 },
    sub: { fontSize: 15, color: c.textMuted, marginTop: 6, lineHeight: 22 },
    button: { height: 54, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
    raised: { shadowColor: c.primaryDark, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 18, elevation: 6 },
    buttonText: { fontSize: 16, fontWeight: '700' },
    link: { color: c.primary, fontWeight: '700' },
    label: { fontSize: 13, fontWeight: '700', color: c.textMuted, marginBottom: 6 },
    labelRight: { fontSize: 12, fontWeight: '700', color: c.textSubtle, letterSpacing: 0.3 },
    field: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderRadius: 14, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.primaryFaint, paddingHorizontal: 14 },
    fieldFocused: { borderColor: c.primary, backgroundColor: c.surface },
    prefix: { fontSize: 15, fontWeight: '700', color: c.text, paddingRight: 10, marginRight: 10, borderRightWidth: 1, borderRightColor: c.border },
    input: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text, paddingVertical: 13 },
    hint: { fontSize: 12, color: c.textMuted, marginTop: 6, lineHeight: 17 },
    card: { backgroundColor: c.surface, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, padding: 16, shadowColor: c.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
    option: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.surface, borderRadius: 18, borderWidth: 1.5, borderColor: c.border, padding: 16, marginBottom: 12 },
    optionSelected: { borderColor: c.primary, backgroundColor: c.primaryFaint },
    optionIcon: { width: 48, height: 48, borderRadius: 15, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    optionTitle: { fontSize: 16, fontWeight: '800', color: c.text },
    optionText: { fontSize: 13, color: c.textMuted, marginTop: 3, lineHeight: 18 },
    radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    radioOn: { backgroundColor: c.primary, borderColor: c.primary },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
    badgeDot: { width: 7, height: 7, borderRadius: 4 },
    badgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.2 },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    chipActive: { backgroundColor: c.primarySoft, borderColor: c.primarySoft },
    chipText: { fontSize: 14, fontWeight: '600', color: c.textMuted },
    chipTextActive: { color: c.primaryDark, fontWeight: '700' },
    chipSolid: { backgroundColor: c.primary, borderColor: c.primary },
    chipTextSolid: { color: c.onPrimary, fontWeight: '700' },
    segmented: { flexDirection: 'row', backgroundColor: c.surfaceAlt, borderRadius: 14, padding: 4 },
    segment: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 11 },
    segmentOn: { backgroundColor: c.surface, shadowColor: c.shadow, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.08, shadowRadius: 4, elevation: 1 },
    segmentText: { fontSize: 14, fontWeight: '700', color: c.textMuted },
    segmentTextOn: { color: c.primary },
    section: { fontSize: 13, fontWeight: '700', color: c.textMuted, letterSpacing: 0.2, marginTop: 22, marginBottom: 10, marginLeft: 4 },
    empty: { alignItems: 'center', paddingVertical: 36, gap: 8 },
    emptyTitle: { fontSize: 16, fontWeight: '800', color: c.text, textAlign: 'center' },
    emptyText: { fontSize: 13, color: c.textMuted, textAlign: 'center', lineHeight: 19, paddingHorizontal: 12 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.border },
    dotOn: { width: 24, backgroundColor: c.primary },
    authScroll: { flexGrow: 1, backgroundColor: c.hero },
    authBand: { alignItems: 'center', paddingBottom: 52, overflow: 'hidden', backgroundColor: c.hero },
    authRipples: { position: 'absolute', top: -60, right: -120 },
    authBack: { position: 'absolute', left: 16, width: 40, height: 40, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
    authMark: { padding: 5, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.22)' },
    authLogo: { width: 56, height: 56, borderRadius: 19 },
    authBrand: { marginTop: 12, fontSize: 22, fontWeight: '800', color: '#FFFFFF', letterSpacing: -0.3 },
    authTagline: { marginTop: 2, fontSize: 13, fontWeight: '500', color: 'rgba(255,255,255,0.85)' },
    authSheet: { flexGrow: 1, backgroundColor: c.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32, marginTop: -28, paddingHorizontal: 24, paddingTop: 28 },
    authTitle: { fontSize: 24, fontWeight: '800', color: c.text, letterSpacing: -0.4, lineHeight: 30 },
    authSub: { fontSize: 15, color: c.textMuted, marginTop: 4, lineHeight: 22 },
    authFooter: { marginTop: 'auto', paddingTop: 22, alignItems: 'center' },
    screenHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingTop: 12, marginBottom: 16 },
    screenTitle: { fontSize: 28, fontWeight: '800', color: c.text, letterSpacing: -0.6, lineHeight: 34 },
    screenSub: { fontSize: 13, color: c.textMuted, marginTop: 2 },
    groupTitle: { fontSize: 13, fontWeight: '700', color: c.textMuted, marginLeft: 4 },
    groupSurface: { backgroundColor: c.surface, borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, overflow: 'hidden' },
    groupSep: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginLeft: 60 },
    groupFooter: { fontSize: 12, color: c.textSubtle, marginHorizontal: 4, lineHeight: 17 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
    rowLabel: { fontSize: 15, fontWeight: '700', color: c.text },
    rowSub: { fontSize: 12, color: c.textMuted, marginTop: 1 },
    rowValue: { fontSize: 13, fontWeight: '600', color: c.textMuted, maxWidth: 170 },
  });
