// Indian mobile numbers: every phone box keeps digits only, at most 10. A pasted or autofilled
// "+91 98765 43210" or "098765 43210" becomes "9876543210".
export function onlyPhone(value: string): string {
  const raw = String(value || '').trim();
  let digits = raw.replace(/\D/g, '');
  if (digits.length > 10) {
    if (raw.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) digits = digits.slice(2);
    else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  }
  return digits.slice(0, 10);
}

/** For "mobile number or email" boxes: an email is kept as typed, anything else is treated as a phone. */
export function phoneOrEmail(value: string): string {
  return /[a-zA-Z@]/.test(String(value || '')) ? value : onlyPhone(value);
}
