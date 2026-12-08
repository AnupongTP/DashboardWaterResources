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
