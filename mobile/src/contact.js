// FlexRiders call / WhatsApp number. Temporary (owner, 2026-11-17) while +91 93063 20278 is blocked. Same number as on flexriders.in.
import { Alert, Linking } from 'react-native';

export const SUPPORT_PHONE = {
  display: '+91 70155 46885',
  tel: '+917015546885',
  whatsapp: '917015546885',
};

const openOr = (url, fallback) =>
  Linking.openURL(url).catch(() => Alert.alert('Contact FlexRiders', fallback));

/** Opens WhatsApp chat with FlexRiders (with an optional first message); falls back to showing the number. */
export const openWhatsApp = (text = 'Hi FlexRiders') =>
  openOr(`https://wa.me/${SUPPORT_PHONE.whatsapp}?text=${encodeURIComponent(text)}`, `WhatsApp us on ${SUPPORT_PHONE.display}`);

/** Opens the phone dialler with the FlexRiders number. */
export const callSupport = () => openOr(`tel:${SUPPORT_PHONE.tel}`, `Call us on ${SUPPORT_PHONE.display}`);
