// Before sign-in: boot splash, first-launch walkthrough, language, Rider/Brand choice; and the location
// pre-prompt shown once after sign-up (the OS prompt only appears when the rider taps Allow).
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Dimensions, Easing, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useStyles, useTheme } from '../../theme';
import { useT } from '../../i18n';
import { Button, Header, Screen, AuthLayout, IconChip } from '../../components/ds';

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
            Flex<Text style={{ color: '#087BEA' }}>Riders</Text>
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
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#087BEA' },
});

// Walkthrough: three slides with a two-tone heading, an illustration and paging dots. Moving between slides
// is driven by the scroll position, so the illustration slides and fades with the finger and the active dot
// stretches smoothly. The illustrations show FlexRiders' own gear and app; no third-party brand logos.
export const RIDER_SLIDES = [
  {
    image: require('../../../assets/onboarding/slide1.jpg'),
    ratio: 829 / 783,
    title: ['Be a Brand', 'Ambassador', ''],
    text: 'Promote brands on your daily rides and earn for every approved day.',
  },
  {
    image: require('../../../assets/onboarding/slide2.jpg'),
    ratio: 829 / 742,
    title: ['Discover', 'Campaigns', ' Nearby'],
    text: 'Find campaigns in your area and join the ones that fit your daily routes.',
  },
  {
    wallet: require('../../../assets/onboarding/slide3.jpg'),
    title: ['Track Your', 'Earnings', ''],
    text: 'See every approved day, your payouts and referral rewards in one place.',
  },
];

// Brand walkthrough. The art is FlexRiders' own 3D auto render and app-style cards; no sample figures.
export const BRAND_SLIDES = [
  {
    image: require('../../../assets/onboarding/brand1.jpg'),
    ratio: 828 / 742,
    title: ['Put Your Brand', 'On the Road', ''],
    text: 'Your brand on bikes and autos that move through the areas you choose.',
  },
  {
    image: require('../../../assets/onboarding/brand2.jpg'),
    ratio: 828 / 742,
    title: ['Choose Your', 'Area & Riders', ''],
    text: 'Pick where, how many riders and for how many days. Our team reviews it before launch.',
  },
  {
    image: require('../../../assets/onboarding/brand3.jpg'),
    ratio: 828 / 742,
    title: ['Track', 'Every Day', ''],
    text: 'Morning, evening and night photos from every rider, checked by our team.',
  },
];

function Wordmark() {
  const s = useStyles(makeWalkStyles);
  return (
    <View style={s.brandRow}>
      <Image source={require('../../../assets/logo-tile.png')} style={s.brandLogo} accessibilityLabel="FlexRiders logo" />
      <Text style={s.brandName}>
        Flex<Text style={s.brandAccent}>Riders</Text>
      </Text>
    </View>
  );
}

/** Fills the space left under the slide's text with an illustration of the given ratio, as large as fits
 * without cropping or spilling over the text (phones differ a lot in height and font scale). */
function FitArt({ ratio, children }) {
  const [box, setBox] = useState(null);
  const onLayout = (e) => {
    const { width, height } = e.nativeEvent.layout;
    setBox((b) => (b && b.width === width && b.height === height ? b : { width, height }));
  };
  const w = box ? Math.min(box.width, box.height * ratio) : 0;
  return (
    <View style={{ flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' }} onLayout={onLayout}>
      {w > 0 ? children(w, w / ratio) : null}
    </View>
  );
}

const WALLET_RATIO = 824 / 603;

function EarningsArt({ width, height }) {
  const s = useStyles(makeWalkStyles);
  const { t } = useT();
  const small = width < 300;
  return (
    // The panel's own card is covered by this one, which lists real features (no sample amounts).
    <View style={[s.walletWrap, { width, height }]}>
      <Image source={RIDER_SLIDES[2].wallet} style={s.wallet} resizeMode="cover" />
      <View style={s.earnCard}>
        <Text style={[s.earnLabel, small && { fontSize: 15 }]}>{t('Your earnings')}</Text>
        <View style={s.earnRule} />
        {[t('Paid to UPI'), t('Daily earnings'), t('Referral rewards')].map((line) => (
          <View key={line} style={s.earnRow}>
            <Ionicons name="checkmark-circle" size={small ? 18 : 22} color="#12B76A" />
            <Text style={[s.earnText, small && { fontSize: 12.5 }]} numberOfLines={2}>{line}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function Walkthrough({ onDone, initialIndex = 0, slides = RIDER_SLIDES, footnote = 'Join the FlexRiders community' }) {
  const s = useStyles(makeWalkStyles);
  const { t } = useT();
  const width = Dimensions.get('window').width;
  const [index, setIndex] = useState(initialIndex);
  const [pageHeight, setPageHeight] = useState(0);
  const pager = useRef(null);
  const x = useRef(new Animated.Value(initialIndex * width)).current;
  const go = (i) => {
    pager.current.scrollTo({ x: i * width, animated: true });
    setIndex(i);
  };
  const last = index === slides.length - 1;
  return (
    <View style={s.screen}>
      <View style={s.blobTop} pointerEvents="none" />
      <View style={s.blobBottom} pointerEvents="none" />
      <Wordmark />
      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        contentOffset={{ x: initialIndex * width, y: 0 }}
        style={{ flex: 1 }}
        onLayout={(e) => setPageHeight(e.nativeEvent.layout.height)}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x } } }], { useNativeDriver: true })}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
      >
        {slides.map((slide, i) => {
          const range = [(i - 1) * width, i * width, (i + 1) * width];
          const fade = x.interpolate({ inputRange: range, outputRange: [0, 1, 0], extrapolate: 'clamp' });
          const shift = x.interpolate({ inputRange: range, outputRange: [width * 0.35, 0, -width * 0.35], extrapolate: 'clamp' });
          const rise = x.interpolate({ inputRange: range, outputRange: [24, 0, 24], extrapolate: 'clamp' });
          return (
            <View key={slide.title.join('')} style={[s.slide, { width, height: pageHeight || undefined }]}>
              <Animated.View style={{ opacity: fade, transform: [{ translateY: rise }] }}>
                <Text style={s.title}>
                  {t(slide.title[0])}
                  {'\n'}
                  <Text style={s.titleAccent}>{t(slide.title[1])}</Text>
                  {slide.title[2] ? t(slide.title[2]) : ''}
                </Text>
                <Text style={s.text}>{t(slide.text)}</Text>
              </Animated.View>
              <Animated.View style={[s.art, { opacity: fade, transform: [{ translateX: shift }] }]}>
                {pageHeight > 0 ? (
                  <FitArt ratio={slide.image ? slide.ratio : WALLET_RATIO}>
                    {(w, h) =>
                      slide.image ? (
                        <Image source={slide.image} style={[s.artImage, { width: w, height: h }]} resizeMode="cover" />
                      ) : (
                        <EarningsArt width={w} height={h} />
                      )
                    }
                  </FitArt>
                ) : null}
              </Animated.View>
            </View>
          );
        })}
      </Animated.ScrollView>
      <View style={s.footer}>
        <View style={s.dots}>
          {slides.map((slide, i) => {
            const range = [(i - 1) * width, i * width, (i + 1) * width];
            const grow = x.interpolate({ inputRange: range, outputRange: [1, 3, 1], extrapolate: 'clamp' });
            const glow = x.interpolate({ inputRange: range, outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' });
            return <Animated.View key={slide.title.join('')} style={[s.dot, { opacity: glow, transform: [{ scaleX: grow }] }]} />;
          })}
        </View>
        {last ? (
          <>
            <TouchableOpacity style={[s.next, s.nextWide]} onPress={onDone} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.nextText}>{t('Get Started')}</Text>
              <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={s.community}>{t(footnote)}</Text>
          </>
        ) : (
          <View style={s.navRow}>
            <TouchableOpacity onPress={index === 0 ? onDone : () => go(index - 1)} hitSlop={12} accessibilityRole="button">
              <Text style={s.skip}>{index === 0 ? t('Skip') : t('Back')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.next} onPress={() => go(index + 1)} activeOpacity={0.85} accessibilityRole="button">
              <Text style={s.nextText}>{t('Next')}</Text>
              <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </View>
  );
}

const makeWalkStyles = (c) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.background, overflow: 'hidden' },
    blobTop: { position: 'absolute', top: -140, right: -120, width: 320, height: 320, borderRadius: 160, backgroundColor: c.primarySoft, opacity: 0.6 },
    blobBottom: { position: 'absolute', bottom: 120, left: -160, width: 360, height: 360, borderRadius: 180, backgroundColor: c.primarySoft, opacity: 0.45 },
    brandRow: { alignItems: 'center', paddingTop: 14 },
    brandLogo: { width: 52, height: 52, borderRadius: 15 },
    brandName: { marginTop: 6, fontSize: 24, fontWeight: '800', color: c.text, letterSpacing: -0.6 },
    brandAccent: { color: c.primary },
    slide: { paddingHorizontal: 24, paddingTop: 18, paddingBottom: 6, alignItems: 'center', overflow: 'hidden' },
    title: { fontSize: 32, lineHeight: 38, fontWeight: '800', color: c.text, textAlign: 'center', letterSpacing: -0.8 },
    titleAccent: { color: c.primary },
    text: { marginTop: 12, fontSize: 16, lineHeight: 23, color: c.textMuted, textAlign: 'center', paddingHorizontal: 12 },
    art: { flex: 1, alignSelf: 'stretch', marginTop: 16 },
    artImage: { borderRadius: 28 },
    walletWrap: { borderRadius: 28, overflow: 'hidden' },
    wallet: { ...StyleSheet.absoluteFillObject, width: '100%', height: '100%' },
    earnCard: {
      position: 'absolute', left: '46.5%', width: '52.5%', top: '18.5%', height: '78%', justifyContent: 'center',
      backgroundColor: c.surface, borderRadius: 22, padding: 14,
      shadowColor: c.shadow, shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.14, shadowRadius: 24, elevation: 8,
    },
    earnLabel: { fontSize: 17, fontWeight: '800', color: c.text },
    earnRule: { height: 1, backgroundColor: c.border, marginVertical: 10 },
    earnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
    earnText: { flex: 1, fontSize: 14, fontWeight: '600', color: c.text },
    footer: { paddingHorizontal: 24, paddingBottom: 26, paddingTop: 8, gap: 18 },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 14, height: 10, alignItems: 'center' },
    dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.primary },
    navRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    skip: { fontSize: 17, fontWeight: '700', color: c.primary, paddingHorizontal: 6 },
    next: {
      height: 56, minWidth: 150, paddingHorizontal: 28, borderRadius: 28, backgroundColor: c.primary, flexDirection: 'row',
      alignItems: 'center', justifyContent: 'center', gap: 10,
      shadowColor: c.primaryDark, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.25, shadowRadius: 16, elevation: 6,
    },
    nextWide: { alignSelf: 'stretch' },
    nextText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
    community: { textAlign: 'center', fontSize: 14, fontWeight: '600', color: c.textMuted, marginTop: -6 },
    langBack: { position: 'absolute', top: 14, left: 16, zIndex: 2, width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface },
    langBody: { flex: 1, paddingHorizontal: 24, alignItems: 'center', justifyContent: 'center' },
    langGlobe: { width: 64, height: 64, borderRadius: 22, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
    langTitle: { fontSize: 28, fontWeight: '800', color: c.text, letterSpacing: -0.6, textAlign: 'center' },
    langTitleHi: { fontSize: 18, fontWeight: '700', color: c.primary, marginTop: 4, textAlign: 'center' },
    langCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, backgroundColor: c.surface,
      borderWidth: 1.5, borderColor: c.border,
      shadowColor: c.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.06, shadowRadius: 14, elevation: 2,
    },
    langCardOn: { borderColor: c.primary, backgroundColor: c.primaryFaint },
    langGlyph: { width: 52, height: 52, borderRadius: 16, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
    langGlyphOn: { backgroundColor: c.primary },
    langGlyphText: { fontSize: 24, fontWeight: '800', color: c.text },
    langName: { fontSize: 18, fontWeight: '800', color: c.text },
    langNote: { fontSize: 13.5, color: c.textMuted, marginTop: 2 },
    langRadio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c.border, alignItems: 'center', justifyContent: 'center' },
    langRadioOn: { borderColor: c.primary, backgroundColor: c.primary },
    langHint: { fontSize: 13, color: c.textSubtle, marginTop: 18, textAlign: 'center' },
  });

const LANGUAGES = [
  { code: 'en', glyph: 'A', name: 'English', note: 'Use the app in English' },
  { code: 'hi', glyph: 'अ', name: 'हिंदी', note: 'ऐप हिंदी में इस्तेमाल करें' },
];

/** Language choice. First screen of onboarding (before the walkthrough) and also reachable from Profile. */
/** Tapping a choice shows its tick for a moment, then moves on by itself (Continue still works). One move
 *  per screen, so a double tap can't skip the next screen. */
function useAutoAdvance() {
  const done = useRef(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (fn, delay = 280) => {
    if (done.current) return;
    done.current = true;
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, delay);
  };
}

export function LanguageScreen({ onDone, onBack }) {
  const s = useStyles(makeWalkStyles);
  const { colors } = useTheme();
  const { lang, setLang, t } = useT();
  const [choice, setChoice] = useState(lang);
  const advance = useAutoAdvance();
  const finish = (code, delay) =>
    advance(() => {
      setLang(code);
      onDone();
    }, delay);
  return (
    <View style={s.screen}>
      <View style={s.blobTop} pointerEvents="none" />
      <View style={s.blobBottom} pointerEvents="none" />
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={s.langBack} hitSlop={10} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </TouchableOpacity>
      ) : null}
      <Wordmark />
      <View style={s.langBody}>
        <View style={s.langGlobe}>
          <Ionicons name="language-outline" size={30} color={colors.primary} />
        </View>
        <Text style={s.langTitle}>Choose your language</Text>
        <Text style={s.langTitleHi}>अपनी भाषा चुनें</Text>
        <View style={{ gap: 14, marginTop: 28, alignSelf: 'stretch' }}>
          {LANGUAGES.map((l) => {
            const on = choice === l.code;
            return (
              <TouchableOpacity
                key={l.code}
                style={[s.langCard, on && s.langCardOn]}
                onPress={() => {
                  setChoice(l.code);
                  finish(l.code);
                }}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[s.langGlyph, on && s.langGlyphOn]}>
                  <Text style={[s.langGlyphText, on && { color: '#FFFFFF' }]}>{l.glyph}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.langName}>{l.name}</Text>
                  <Text style={s.langNote}>{l.note}</Text>
                </View>
                <View style={[s.langRadio, on && s.langRadioOn]}>{on ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}</View>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={s.langHint}>{t('You can change this later in Profile.')}</Text>
      </View>
      <View style={s.footer}>
        <TouchableOpacity
          style={[s.next, s.nextWide]}
          onPress={() => finish(choice, 0)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={s.nextText}>{choice === 'hi' ? 'आगे बढ़ें' : 'Continue'}</Text>
          <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const ROLES = [
  { key: 'rider', icon: 'bicycle', title: "I'm a Rider", hi: 'मैं राइडर हूँ', text: 'Earn money on the rides you already take' },
  { key: 'brand', icon: 'megaphone-outline', title: "I'm a Brand", hi: 'मैं ब्रांड हूँ', text: 'Advertise on bikes and autos in your area' },
];

/** "Who are you?": after the language, before the walkthrough. Two big cards; the choice decides which
 * walkthrough and start screen follow, and is remembered for next time. */
export function RoleChoiceScreen({ initial, onDone, onBack, onRedeem }) {
  const s = useStyles(makeWalkStyles);
  const r = useStyles(makeStyles);
  const { colors } = useTheme();
  const { t, lang } = useT();
  const [choice, setChoice] = useState(initial || 'rider');
  const advance = useAutoAdvance();
  return (
    <View style={s.screen}>
      <View style={s.blobTop} pointerEvents="none" />
      <View style={s.blobBottom} pointerEvents="none" />
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={s.langBack} hitSlop={10} accessibilityLabel={t('Back')}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </TouchableOpacity>
      ) : null}
      <Wordmark />
      <View style={s.langBody}>
        <Text style={s.langTitle}>{t('Who are you?')}</Text>
        {lang !== 'hi' ? <Text style={s.langTitleHi}>आप कौन हैं?</Text> : null}
        <View style={{ gap: 16, marginTop: 28, alignSelf: 'stretch' }}>
          {ROLES.map((role) => {
            const on = choice === role.key;
            return (
              <TouchableOpacity
                key={role.key}
                style={[r.roleCard, on && r.roleCardOn]}
                onPress={() => {
                  setChoice(role.key);
                  advance(() => onDone(role.key));
                }}
                activeOpacity={0.85}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
              >
                <View style={[r.roleIcon, on && r.roleIconOn]}>
                  <Ionicons name={role.icon} size={34} color={on ? '#FFFFFF' : colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={r.roleTitle}>{t(role.title)}</Text>
                  {lang !== 'hi' ? <Text style={r.roleHi}>{role.hi}</Text> : null}
                  <Text style={r.roleText}>{t(role.text)}</Text>
                </View>
                <View style={[s.langRadio, on && s.langRadioOn, { alignSelf: 'flex-start' }]}>
                  {on ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
                </View>
              </TouchableOpacity>
            );
          })}
          {onRedeem ? (
            <TouchableOpacity style={r.redeemCard} onPress={onRedeem} activeOpacity={0.85} accessibilityRole="button">
              <View style={r.redeemIcon}>
                <Ionicons name="ticket" size={30} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={r.redeemTitle}>{t('Redeem Offer')}</Text>
                <Text style={r.roleText}>{t('Spotted a FlexRiders ad? Get a discount')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
        <Text style={s.langHint}>{t('You can switch later.')}</Text>
      </View>
      <View style={s.footer}>
        <TouchableOpacity style={[s.next, s.nextWide]} onPress={() => advance(() => onDone(choice), 0)} activeOpacity={0.85} accessibilityRole="button">
          <Text style={s.nextText}>{t('Continue')}</Text>
          <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** Start screen after the walkthrough, one per role. Same page as the language and "Who are you?" screens:
 * logo on top, the role's picture in the middle, and the same big buttons at the bottom.
 * Riders: Login, Create account, Look around as guest. Brands: Login, Create brand account. */
export function StartScreen({ role = 'rider', onLogin, onSignup, onGuest, onChangeRole, onBack, onRedeem }) {
  const s = useStyles(makeStyles);
  const w = useStyles(makeWalkStyles);
  const { colors } = useTheme();
  const { t } = useT();
  const brand = role === 'brand';
  const art = brand ? BRAND_SLIDES[0] : RIDER_SLIDES[0];
  return (
    <View style={w.screen}>
      <View style={w.blobTop} pointerEvents="none" />
      <View style={w.blobBottom} pointerEvents="none" />
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={w.langBack} hitSlop={10} accessibilityLabel={t('Back')}>
          <Ionicons name="chevron-back" size={24} color={colors.text} />
        </TouchableOpacity>
      ) : null}
      <Wordmark />
      <View style={s.startBody}>
        <Text style={w.langTitle}>{brand ? t('Welcome, brand') : t('Welcome, rider')}</Text>
        <Text style={s.startSub}>
          {brand
            ? t('Login to your campaigns, or create a brand account to start one.')
            : t('Login, or create your free account in about 2 minutes.')}
        </Text>
        <FitArt ratio={art.ratio}>
          {(aw, ah) => <Image source={art.image} style={[w.artImage, { width: aw, height: ah }]} resizeMode="cover" />}
        </FitArt>
      </View>
      <View style={[w.footer, { gap: 12 }]}>
        <TouchableOpacity style={[w.next, w.nextWide]} onPress={onLogin} activeOpacity={0.85} accessibilityRole="button">
          <Text style={w.nextText}>{t('Login')}</Text>
          <Ionicons name="arrow-forward" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity style={[w.next, w.nextWide, s.pillSoft]} onPress={onSignup} activeOpacity={0.85} accessibilityRole="button">
          <Ionicons name={brand ? 'business-outline' : 'person-add-outline'} size={19} color={colors.primary} />
          <Text style={[w.nextText, { color: colors.primary }]}>{brand ? t('Create brand account') : t('Create account')}</Text>
        </TouchableOpacity>
        {!brand && onGuest ? (
          <TouchableOpacity style={[w.next, w.nextWide, s.pillOutline]} onPress={onGuest} activeOpacity={0.85} accessibilityRole="button">
            <Ionicons name="eye-outline" size={19} color={colors.primary} />
            <Text style={[w.nextText, { color: colors.text }]}>{t('Look around as guest')}</Text>
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity onPress={onChangeRole} style={s.changeRow} hitSlop={8} accessibilityRole="button">
          <Text style={s.changeText}>
            {brand ? t('Not a brand?') : t('Not a rider?')} <Text style={s.changeStrong}>{t('Change')}</Text>
          </Text>
        </TouchableOpacity>
        {onRedeem ? (
          <TouchableOpacity onPress={onRedeem} style={[s.changeRow, { marginTop: -4 }]} hitSlop={8} accessibilityRole="button">
            <Text style={s.changeText}>
              <Ionicons name="ticket-outline" size={14} color="#5B3BE8" /> {t('Spotted a FlexRiders ad?')} <Text style={[s.changeStrong, { color: '#5B3BE8' }]}>{t('Redeem Offer')}</Text>
            </Text>
          </TouchableOpacity>
        ) : null}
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
    centerTitle: { fontSize: 20, fontWeight: '700', color: c.text, textAlign: 'center', marginTop: 24 },
    bigTitle: { fontSize: 28, fontWeight: '800', color: c.text, lineHeight: 34 },
    bigSub: { fontSize: 16, color: c.textMuted, marginTop: 10, marginBottom: 28, lineHeight: 22 },
    notNow: { color: c.textMuted, fontSize: 16, fontWeight: '700' },
    guestLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
    startBody: { flex: 1, paddingHorizontal: 24, paddingTop: 18, alignItems: 'center' },
    startSub: { fontSize: 16, lineHeight: 23, color: c.textMuted, textAlign: 'center', marginTop: 8, marginBottom: 16, paddingHorizontal: 8 },
    pillSoft: { backgroundColor: c.primarySoft, shadowOpacity: 0, elevation: 0 },
    pillOutline: { backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.border, shadowOpacity: 0, elevation: 0 },
    guestBtn: {
      height: 54, borderRadius: 16, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    },
    guestBtnText: { fontSize: 16.5, fontWeight: '800', color: c.text },
    changeRow: { alignItems: 'center', paddingVertical: 4 },
    changeText: { fontSize: 14.5, color: c.textMuted },
    changeStrong: { color: c.primary, fontWeight: '800' },
    roleBadge: {
      alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6,
      borderRadius: 999, backgroundColor: c.primarySoft, marginBottom: 10,
    },
    roleBadgeText: { fontSize: 13.5, fontWeight: '800', color: c.primary },
    roleCard: {
      flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 22, backgroundColor: c.surface,
      borderWidth: 2, borderColor: c.border,
      shadowColor: c.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.07, shadowRadius: 14, elevation: 2,
    },
    roleCardOn: { borderColor: c.primary, backgroundColor: c.primaryFaint },
    roleIcon: { width: 64, height: 64, borderRadius: 18, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    roleIconOn: { backgroundColor: c.primary },
    roleTitle: { fontSize: 19, fontWeight: '800', color: c.text },
    redeemCard: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    redeemIcon: { width: 56, height: 56, borderRadius: 16, backgroundColor: '#6D4AFF', alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-12deg' }] },
    redeemTitle: { fontSize: 18, fontWeight: '800', color: '#5B3BE8' },
    roleHi: { fontSize: 14, fontWeight: '700', color: c.textMuted, marginTop: 1 },
    roleText: { fontSize: 14, color: c.textMuted, marginTop: 4, lineHeight: 19 },
    guestText: { fontSize: 15, fontWeight: '700', color: c.primary },
    perk: { flex: 1, fontSize: 14.5, fontWeight: '600', color: c.text, lineHeight: 20 },
    perkCard: { backgroundColor: c.primaryFaint, borderRadius: 20, paddingHorizontal: 16, borderWidth: 1, borderColor: c.border },
    perkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
    perkDivider: { borderTopWidth: 1, borderTopColor: c.border },
    orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
    orLine: { flex: 1, height: 1, backgroundColor: c.border },
    orText: { fontSize: 13, color: c.textSubtle, fontWeight: '600' },
    brandBtn: {
      height: 50, borderRadius: 14, borderWidth: 1.5, borderColor: c.border, backgroundColor: c.surface,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    },
    brandBtnText: { fontSize: 15.5, fontWeight: '700', color: c.text },
    brandLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
    brandText: { fontSize: 14, color: c.textMuted },
    brandStrong: { color: c.primary, fontWeight: '700' },
    pinHalo: { width: 170, height: 170, borderRadius: 85, backgroundColor: c.primarySoft, alignItems: 'center', justifyContent: 'center' },
    pin: { width: 110, height: 110, borderRadius: 55, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' },
    note: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 12, padding: 10, marginTop: -10 },
    noteText: { fontSize: 12, color: c.textMuted },
  });
