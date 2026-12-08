import crypto from 'node:crypto';

export const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export const PASSWORD_LENGTH = 10;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
const DIGITS = '23456789';

export function generateAccountPassword(randomInt = crypto.randomInt) {
  const chars = new Array(PASSWORD_LENGTH);
  for (let i = 0; i < PASSWORD_LENGTH; i += 1) {
    chars[i] = PASSWORD_ALPHABET[randomInt(0, PASSWORD_ALPHABET.length)];
  }
  const hasLetter = chars.some((ch) => /[A-Za-z]/.test(ch));
  const hasDigit = chars.some((ch) => /[0-9]/.test(ch));
  if (!hasLetter || !hasDigit) {
    const posDigit = randomInt(0, PASSWORD_LENGTH);
    const posLetter = (posDigit + 1) % PASSWORD_LENGTH;
    chars[posDigit] = DIGITS[randomInt(0, DIGITS.length)];
    chars[posLetter] = LETTERS[randomInt(0, LETTERS.length)];
  }
  return chars.join('');
}

// Rules for a password the SA types in (spec: user asked 2026-12-08). Returns null when OK, else an error code.
// - 6–128 chars (village password() rule, lowered from 8 by the user 2026-12-08), no leading/trailing spaces
// - at least one letter AND one digit: an all-digit value is turned into a number by Google Sheets
//   (leading zeros lost → the DE login compare would fail)
// - must not start with = + - @ (Sheets would treat it as a formula)
export function validateCustomPassword(value) {
  if (typeof value !== 'string') return 'password_invalid';
  if (value !== value.trim()) return 'password_spaces';
  if (value.length < 6 || value.length > 128) return 'password_length';
  if (/^[=+\-@]/.test(value)) return 'password_formula';
  if (!/[A-Za-z\u0E00-\u0E7F]/.test(value) || !/[0-9]/.test(value)) return 'password_letter_digit';
  return null;
}
