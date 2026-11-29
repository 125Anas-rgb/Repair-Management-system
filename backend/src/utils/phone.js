/**
 * Phone numbers are stored in international E.164 format, e.g. +923001234567,
 * so every number is unique worldwide and works for SMS later.
 *
 * Validation uses libphonenumber-js with full metadata (Google's phone number rules): it knows
 * how many digits each country uses, which prefixes exist, and which numbers are mobiles.
 *
 * Numbers typed without a country code ("0300 1234567") are read as DEFAULT_PHONE_COUNTRY
 * (Pakistan unless .env says otherwise), so older clients and quick logins still work.
 */
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');

const DEFAULT_COUNTRY = (process.env.DEFAULT_PHONE_COUNTRY || 'PK').toUpperCase();

function parsePhone(input) {
  if (input === undefined || input === null) return null;
  const raw = String(input).trim();
  if (!raw) return null;
  // "0092..." is the same as "+92...".
  const cleaned = raw.startsWith('00') ? `+${raw.slice(2)}` : raw;
  return parsePhoneNumberFromString(cleaned, DEFAULT_COUNTRY) || null;
}

/** Returns the E.164 form (+923001234567), or the trimmed input if it cannot be parsed. */
function normalizePhone(input) {
  if (input === undefined || input === null) return input;
  const parsed = parsePhone(input);
  return parsed ? parsed.number : String(input).trim();
}

/** True when the number has the right digits and prefix for its country (mobile or landline). */
function isValidPhone(input) {
  const parsed = parsePhone(input);
  return Boolean(parsed && parsed.isValid());
}

/** True only for a valid mobile number: used for people, who sign in and get SMS. */
function isValidMobile(input) {
  const parsed = parsePhone(input);
  if (!parsed || !parsed.isValid()) return false;
  const type = parsed.getType();
  return type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE';
}

module.exports = { normalizePhone, isValidPhone, isValidMobile, parsePhone, DEFAULT_COUNTRY };
