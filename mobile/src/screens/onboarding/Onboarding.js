// Before sign-in: boot splash, first-launch walkthrough, language, Rider/Brand choice; and the location
// pre-prompt shown once after sign-up (the OS prompt only appears when the rider taps Allow).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Easing, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStyles, useTheme } from '../../theme';
import { useT } from '../../i18n';
import { Button, Dots, Header, OptionCard, Screen } from '../../components/ds';

/** Launch screen. It opens exactly like the native splash (same background and logo, same size), then the
 * logo lifts, the wordmark and tagline slide in and three dots pulse while the saved session loads. */
export function BootSplash() {
  const { t } = useT();
  const intro = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(intro, { toValue: 1, duration: 750, delay: 120, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, []);
  const logo = {
    transform: [
      { translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [0, -64] }) },
      { scale: intro.interpolate({ inputRange: [0, 1], outputRange: [1, 0.9] }) },
    ],
  };
  const words = { opacity: intro, transform: [{ translateY: intro.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] };
  const DOT_PHASES = [[1, 0.3, 0.3, 1], [0.3, 1, 0.3, 0.3], [0.3, 0.3, 1, 0.3]];
  return (
    <View style={boot.screen}>
      <View style={boot.center}>
        <Animated.Image source={require('../../../assets/logo-tile.png')} style={[boot.logo, logo]} accessibilityLabel="FlexRiders logo" />
        <Animated.View style={[boot.words, words]}>
          <Text style={boot.name}>
            Flex<Text style={{ color: '#1769FF' }}>Riders</Text>
          </Text>
          <Text style={boot.tag}>{t('Ride. Advertise. Earn.')}</Text>
        </Animated.View>
      </View>
      <View style={boot.dots}>
        {DOT_PHASES.map((out, i) => (
          <Animated.View
            key={i}
            style={[boot.dot, { opacity: pulse.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: out }), transform: [{ scale: pulse.interpolate({ inputRange: [0, 0.33, 0.66, 1], outputRange: out.map((o) => 0.7 + o * 0.3) }) }] }]}
          />
        ))}
      </View>
    </View>
  );
}

const boot = StyleSheet.create({
  // Same background as the native splash (app.json), so the hand-over is invisible.
  screen: { flex: 1, backgroundColor: '#F3F3F3', overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 110, height: 110 },
  words: { position: 'absolute', top: '50%', marginTop: 22, alignItems: 'center' },
  name: { color: '#0F172A', fontSize: 38, fontWeight: '800', letterSpacing: -0.5 },
  tag: { color: '#64748B', fontSize: 16, fontWeight: '600', marginTop: 6, letterSpacing: 0.3 },
  dots: { flexDirection: 'row', gap: 10, justifyContent: 'center', paddingBottom: 56 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#1769FF' },
});

// Illustrations are built from the app's own icons (no stock art); chips describe real app features.
const SLIDES = [
  {
    image: require('../../../assets/onboarding-scooter.png'),
    accent: '#1769FF',
    chips: [['location', 'Campaigns near you'], ['radio', 'Live slots']],
    title: 'Discover Campaigns Near You',
    text: 'Browse high-paying local brand advertisements. Choose routes that match your daily commute and start earning instantly.',
  },
  {
    icon: 'shirt',
    accent: '#16A34A',
    chips: [['camera', '3 photos a day'], ['navigate', 'Your usual routes']],
    title: 'Ride With Brand Gear',
    text: 'Wear the campaign T-shirt, ride your usual routes and upload three quick photos a day.',
  },
  {
    icon: 'wallet',
    accent: '#D97706',
    chips: [['flame', 'Daily streaks'], ['flash', 'Paid to UPI']],
    title: 'Get Paid For Every Approved Day',
    text: 'Track your streaks and earnings in one place. Payouts go straight to your UPI.',
  },
];

function SlideArt({ slide }) {
  const { t } = useT();
  const [a, b] = slide.chips;
  return (
    <View style={w.art}>
      <View style={[w.ring, { borderColor: 'rgba(130,172,255,0.18)' }]} />
      <View style={[w.ring, w.ringInner, { borderColor: 'rgba(130,172,255,0.28)' }]} />
      {slide.image ? (
        <View style={w.heroCard}>
          <Image source={slide.image} style={w.hero} resizeMode="contain" />
        </View>
      ) : (
        <View style={w.medal}>
          <Ionicons name={slide.icon} size={70} color={slide.accent} />
        </View>
      )}
      <View style={[w.float, { top: 16, left: 14 }]}>
        <View style={[w.floatIcon, { backgroundColor: `${slide.accent}1F` }]}>
          <Ionicons name={a[0]} size={14} color={slide.accent} />
        </View>
        <Text style={w.floatText}>{t(a[1])}</Text>
      </View>
      <View style={[w.float, { bottom: 16, right: 14 }]}>
        <View style={[w.floatIcon, { backgroundColor: `${slide.accent}1F` }]}>
          <Ionicons name={b[0]} size={14} color={slide.accent} />
        </View>
        <Text style={w.floatText}>{t(b[1])}</Text>
      </View>
    </View>
  );
}

/** English / Hindi switch on the first screen. Picking one applies and saves it at once, so the separate
 * language step after the walkthrough is skipped. */
function LanguageToggle() {
  const { lang, setLang } = useT();
  return (
    <View style={w.lang} accessibilityRole="radiogroup" accessibilityLabel="Language">
      {[['en', 'English'], ['hi', 'हिंदी']].map(([key, label]) => {
        const on = lang === key;
        return (
          <TouchableOpacity
            key={key}
            style={[w.langOpt, on && w.langOn]}
            onPress={() => setLang(key)}
            activeOpacity={0.85}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
          >
            <Text style={[w.langText, on && w.langTextOn]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** First launch: navy welcome walkthrough (2026 redesign) with the language switch at the top. */
export function Walkthrough({ onDone: done }) {
  const { t, lang, setLang } = useT();
  // The language switch is on this screen, so leaving it saves the language shown (English unless changed).
  const onDone = () => {
    setLang(lang);
    done();
  };
  const width = Dimensions.get('window').width;
  const [index, setIndex] = useState(0);
  const pager = useRef(null);
  const go = (i) => {
    pager.current.scrollTo({ x: i * width, animated: true });
    setIndex(i);
  };
  const last = index === SLIDES.length - 1;
  return (
    <View style={w.screen}>
      <View style={w.topRow}>
        {index > 0 ? (
          <TouchableOpacity onPress={() => go(index - 1)} hitSlop={10} accessibilityLabel="Back" style={w.backBtn}>
            <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={w.brand}>
            <Image source={require('../../../assets/logo-tile.png')} style={w.brandLogo} />
            <Text style={w.brandName}>
              Flex<Text style={{ color: '#82ACFF' }}>Riders</Text>
            </Text>
          </View>
        )}
        <LanguageToggle />
      </View>
      <ScrollView
        ref={pager}
        horizontal
        style={{ flex: 1 }}
        contentContainerStyle={{ alignItems: 'stretch' }}
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {SLIDES.map((slide) => (
          <View key={slide.title} style={[w.slide, { width }]}>
            <SlideArt slide={slide} />
            <View style={w.copy}>
              <Text style={w.eyebrow}>{t('Ride. Advertise. Earn.')}</Text>
              <Text style={w.title}>{t(slide.title)}</Text>
              <Text style={w.text}>{t(slide.text)}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={w.footer}>
        <View style={w.dotsRow}>
          {SLIDES.map((slide, i) => (
            <View key={slide.title} style={[w.dot, i === index && w.dotOn]} />
          ))}
        </View>
        <TouchableOpacity
          style={w.nextBtn}
          onPress={() => (last ? onDone() : go(index + 1))}
          activeOpacity={0.88}
          accessibilityLabel={last ? t('Get Started') : t('Next')}
        >
          <Text style={w.nextText}>{last ? t('Get Started') : t('Next')}</Text>
          <Ionicons name="arrow-forward" size={19} color={NAVY} />
        </TouchableOpacity>
        {!last ? (
          <TouchableOpacity onPress={onDone} hitSlop={10} style={{ paddingVertical: 4 }}>
            <Text style={w.skip}>{t('Skip')}</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ height: 26 }} />
        )}
      </View>
    </View>
  );
}

const NAVY = '#102A56';
const ART_H = Math.round(Math.min(300, Dimensions.get('window').height * 0.36));
const w = StyleSheet.create({
  screen: { flex: 1, backgroundColor: NAVY },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 14, minHeight: 62 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  brandLogo: { width: 32, height: 32, borderRadius: 10 },
  brandName: { color: '#FFFFFF', fontSize: 19, fontWeight: '700', letterSpacing: -0.5 },
  backBtn: { width: 40, height: 40, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  lang: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.1)', borderRadius: 12, padding: 3, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  langOpt: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
  langOn: { backgroundColor: '#FFFFFF' },
  langText: { color: '#C9D5E7', fontSize: 13, fontWeight: '600' },
  langTextOn: { color: NAVY, fontWeight: '700' },
  slide: { paddingHorizontal: 18, paddingTop: 6, flex: 1, justifyContent: 'center' },
  art: { width: '100%', height: ART_H, borderRadius: 24, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: '#1C3C70' },
  ring: { position: 'absolute', width: 300, height: 300, borderRadius: 150, borderWidth: 2 },
  ringInner: { width: 210, height: 210, borderRadius: 105 },
  heroCard: { width: '78%', height: '64%', backgroundColor: '#FFFFFF', borderRadius: 22, alignItems: 'center', justifyContent: 'center', elevation: 8 },
  hero: { width: '92%', height: '92%' },
  medal: { width: 140, height: 140, borderRadius: 70, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', elevation: 8 },
  float: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.96)', borderRadius: 12, paddingLeft: 7, paddingRight: 12, paddingVertical: 7, elevation: 6 },
  floatIcon: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  floatText: { fontSize: 12.5, fontWeight: '700', color: '#172033' },
  copy: { paddingHorizontal: 6, paddingTop: 26 },
  eyebrow: { color: '#82ACFF', fontSize: 12, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' },
  title: { color: '#FFFFFF', fontSize: 30, fontWeight: '700', lineHeight: 35, letterSpacing: -1, marginTop: 10 },
  text: { color: '#C9D5E7', fontSize: 15, lineHeight: 23, marginTop: 10 },
  footer: { gap: 14, paddingHorizontal: 24, paddingBottom: 22, paddingTop: 10, alignItems: 'center' },
  dotsRow: { flexDirection: 'row', gap: 6, alignSelf: 'flex-start', paddingLeft: 2 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.28)' },
  dotOn: { width: 24, backgroundColor: '#FFFFFF' },
  nextBtn: { height: 54, alignSelf: 'stretch', borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: '#FFFFFF' },
  nextText: { color: NAVY, fontSize: 16, fontWeight: '700' },
  skip: { color: '#C9D5E7', fontSize: 14, fontWeight: '600' },
});

export function LanguageScreen({ onDone, onBack }) {
  const s = useStyles(makeStyles);
  const { lang, setLang, t } = useT();
  const [choice, setChoice] = useState(lang);
  return (
    <Screen scroll={false} footer={<Button label={t('Continue')} onPress={() => { setLang(choice); onDone(); }} />}>
      {onBack ? <Header onBack={onBack} circle={false} /> : null}
      <Text style={s.centerTitle}>{t('Choose Your Language')}</Text>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <OptionCard selected={choice === 'en'} onPress={() => setChoice('en')} title="English" text="Default language" />
        <OptionCard selected={choice === 'hi'} onPress={() => setChoice('hi')} title="हिंदी (Hindi)" text="स्थानीय भाषा" />
      </View>
    </Screen>
  );
}

/** Start screen: rider login is the main action, sign-up is next to it, and brands get a smaller link.
 * 2026 redesign: navy top with the brand, white sheet with the actions. */
export function RoleScreen({ onRiderLogin, onRiderSignup, onBrand, onBack }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  return (
    <View style={s.roleScreen}>
      <View style={s.roleTop}>
        <View style={s.roleBar}>
          {onBack ? (
            <TouchableOpacity onPress={onBack} style={w.backBtn} hitSlop={10} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <View style={w.brand}>
              <Image source={require('../../../assets/logo-tile.png')} style={w.brandLogo} />
              <Text style={w.brandName}>
                Flex<Text style={{ color: '#82ACFF' }}>Riders</Text>
              </Text>
            </View>
          )}
          <LanguageToggle />
        </View>
        <View style={s.roleHero}>
          <View style={s.roleHalo}>
            <View style={s.roleIcon}>
              <Ionicons name="bicycle" size={44} color="#FFFFFF" />
            </View>
          </View>
          <Text style={s.roleTitle}>{t('Ride with FlexRiders')}</Text>
          <Text style={s.roleSub}>{t('Ride daily, carry brand campaigns and earn for every approved day.')}</Text>
        </View>
      </View>
      <View style={s.roleSheet}>
        <Button label={t('Login as Rider')} icon="bicycle-outline" onPress={onRiderLogin} />
        <Button label={t('New rider? Sign Up')} tone="outline" onPress={onRiderSignup} />
        <TouchableOpacity onPress={onBrand} style={s.brandLink} hitSlop={8} accessibilityRole="button">
          <Ionicons name="megaphone-outline" size={14} color={colors.textMuted} />
          <Text style={s.brandText}>
            {t('Are you a brand?')} <Text style={s.brandStrong}>{t('Login as Brand')}</Text>
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Explains why location is needed before the OS prompt (shown once after sign-up). */
export function LocationPrompt({ onAllow, onSkip, onBack, busy }) {
  const s = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t } = useT();
  return (
    <Screen
      scroll={false}
      footer={
        <View style={{ gap: 14 }}>
          <Button label={t('Allow Location')} onPress={onAllow} loading={busy} />
          <TouchableOpacity onPress={onSkip} style={{ alignItems: 'center', paddingVertical: 6 }}>
            <Text style={s.notNow}>{t('Not Now')}</Text>
          </TouchableOpacity>
        </View>
      }
    >
      {onBack ? <Header onBack={onBack} circle={false} /> : null}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={s.pinHalo}>
          <View style={s.pin}>
            <Ionicons name="location-outline" size={44} color="#FFFFFF" />
          </View>
        </View>
        <Text style={[s.bigTitle, { textAlign: 'center', marginTop: 32 }]}>{t('Enable Location Access')}</Text>
        <Text style={[s.bigSub, { textAlign: 'center' }]}>
          FlexRiders uses your location while the app is open to show campaigns near you, and while you record a campaign
          route so your ride can be verified. It is not tracked in the background otherwise.
        </Text>
        <View style={[s.note, { borderColor: colors.border }]}>
          <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
          <Text style={s.noteText}>You can change this any time in your phone's Settings.</Text>
        </View>
      </View>
    </Screen>
  );
}

const makeStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background },
    topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingTop: 14, minHeight: 58 },
    backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    skip: { color: c.textMuted, fontSize: 16, fontWeight: '700' },
    slide: { paddingHorizontal: 24, paddingTop: 8, flex: 1, alignItems: 'center', justifyContent: 'center' },
    art: { width: '100%', height: 330, borderRadius: 32, alignItems: 'center', justifyContent: 'center', marginBottom: 32, overflow: 'hidden' },
    ring: { position: 'absolute', width: 300, height: 300, borderRadius: 150, borderWidth: 2 },
    ringInner: { width: 220, height: 220, borderRadius: 110 },
    heroCard: { width: '80%', height: '66%', backgroundColor: '#FFFFFF', borderRadius: 26, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
    hero: { width: '94%', height: '94%' },
    medal: { width: 150, height: 150, borderRadius: 75, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.25, shadowRadius: 20, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
    chip: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.surface, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 3 },
    chipText: { fontSize: 13, fontWeight: '700', color: c.text },
    slideTitle: { fontSize: 27, fontWeight: '800', color: c.text, lineHeight: 34, letterSpacing: -0.3, textAlign: 'center', maxWidth: 340 },
    slideText: { fontSize: 16, color: c.textMuted, marginTop: 12, lineHeight: 24, textAlign: 'center', maxWidth: 330 },
    footer: { alignItems: 'center', gap: 18, paddingHorizontal: 24, paddingBottom: 28, paddingTop: 12 },
    dotsRow: { flexDirection: 'row', gap: 6, justifyContent: 'center' },
    pageDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.border },
    nextBtn: { height: 56, alignSelf: 'stretch', borderRadius: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
    nextText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
    centerTitle: { fontSize: 20, fontWeight: '700', color: c.text, textAlign: 'center', marginTop: 24 },
    bigTitle: { fontSize: 28, fontWeight: '800', color: c.text, lineHeight: 34 },
    bigSub: { fontSize: 16, color: c.textMuted, marginTop: 10, marginBottom: 28, lineHeight: 22 },
    notNow: { color: c.textMuted, fontSize: 16, fontWeight: '700' },
    roleScreen: { flex: 1, backgroundColor: NAVY },
    roleTop: { flex: 1, paddingHorizontal: 20, paddingTop: 14 },
    roleBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48 },
    roleHero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 24 },
    roleHalo: { width: 150, height: 150, borderRadius: 75, backgroundColor: 'rgba(130,172,255,0.14)', alignItems: 'center', justifyContent: 'center' },
    roleIcon: { width: 96, height: 96, borderRadius: 30, backgroundColor: '#1769FF', alignItems: 'center', justifyContent: 'center' },
    roleTitle: { color: '#FFFFFF', fontSize: 30, fontWeight: '700', letterSpacing: -1, marginTop: 28, textAlign: 'center' },
    roleSub: { color: '#C9D5E7', fontSize: 15, lineHeight: 22, marginTop: 10, textAlign: 'center', maxWidth: 320 },
    roleSheet: { backgroundColor: c.background, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingTop: 24, paddingBottom: 22, gap: 12 },
    brandLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
    brandText: { fontSize: 14, color: c.textMuted },
    brandStrong: { color: c.primary, fontWeight: '700' },
    pinHalo: { width: 170, height: 170, borderRadius: 85, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    pin: { width: 110, height: 110, borderRadius: 55, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
    note: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10, marginTop: -10 },
    noteText: { fontSize: 12, color: c.textMuted },
  });
