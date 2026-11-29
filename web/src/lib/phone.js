/**
 * Phone number helpers built on libphonenumber-js with full metadata (Google's per-country rules).
 * Numbers are sent to the API in international E.164 format, e.g. +923001234567.
 * The same file is used by the web and mobile apps.
 *
 * kind: 'mobile' → only that country's mobile numbers (people's phones)
 *       'any'    → mobile or landline (shop phones)
 */
import { Metadata } from 'libphonenumber-js/core';
import metadata from 'libphonenumber-js/metadata.max.json';
import { AsYouType, getExampleNumber, parsePhoneNumberFromString } from 'libphonenumber-js/max';
import examples from 'libphonenumber-js/examples.mobile.json';
import { findCountry } from './countries';

export const DEFAULT_COUNTRY = 'PK';
const meta = new Metadata(metadata);

/** Allowed digit counts (after the country code, without a leading 0) and the trunk prefix, e.g. PK mobile → { lengths: [10], prefix: '0' }. */
export function digitRules(country, kind = 'mobile') {
  meta.selectNumberingPlan(country);
  const plan = meta.numberingPlan;
  const of = (type) => plan.type(type)?.possibleLengths() || [];
  let lengths = kind === 'mobile' ? of('MOBILE') : [...of('MOBILE'), ...of('FIXED_LINE')];
  if (!lengths.length) lengths = plan.possibleLengths();
  lengths = [...new Set(lengths)].sort((a, b) => a - b);
  return { lengths, min: lengths[0], max: lengths.at(-1), prefix: plan.nationalPrefix() || '' };
}

/** Digits that count towards the length: a typed leading trunk prefix (0 in Pakistan) is not counted. */
function significant(country, digits, kind) {
  const { prefix } = digitRules(country, kind);
  return prefix && digits.startsWith(prefix) ? digits.slice(prefix.length) : digits;
}

/** Highest number of digits the user may type for this country (allows a leading 0). */
export function maxTypedDigits(country, digits, kind = 'mobile') {
  const { max, prefix } = digitRules(country, kind);
  return prefix && digits.startsWith(prefix) ? max + prefix.length : max;
}

/** Split a stored number (+923001234567) into { country: 'PK', digits: '3001234567' } for editing. */
export function splitPhone(value, fallbackCountry = DEFAULT_COUNTRY) {
  const parsed = value ? parsePhoneNumberFromString(String(value), fallbackCountry) : null;
  if (!parsed) return { country: fallbackCountry, digits: '' };
  return { country: parsed.country || fallbackCountry, digits: parsed.nationalNumber };
}

/** Combine country + typed digits into E.164. Empty digits give ''. */
export function buildPhone(country, digits) {
  if (!digits) return '';
  const parsed = parsePhoneNumberFromString(digits, country);
  return parsed ? parsed.number : `+${findCountry(country).dial}${digits}`;
}

/** Placeholder and help text for a country, e.g. PK mobile → { example: '301 2345678', text: 'Pakistan mobile: 10 digits after +92' }. */
export function countryHint(country, kind = 'mobile') {
  const c = findCountry(country);
  const { min, max } = digitRules(country, kind);
  const count = min === max ? `${min} digits` : `${min}–${max} digits`;
  const ex = getExampleNumber(country, examples);
  return {
    example: ex ? new AsYouType(country).input(ex.nationalNumber) : '',
    text: `${c.name}${kind === 'mobile' ? ' mobile' : ''}: ${count} after +${c.dial}`,
  };
}

/**
 * Check typed digits for a country.
 * Returns { state: 'empty' | 'valid' | 'short' | 'long' | 'invalid', message }.
 */
export function checkPhone(country, digits, kind = 'mobile') {
  const c = findCountry(country);
  if (!digits) return { state: 'empty', message: '' };
  const { min, max } = digitRules(country, kind);
  const n = significant(country, digits, kind).length;
  const what = kind === 'mobile' ? `${c.name} mobile numbers` : `${c.name} numbers`;
  const count = min === max ? `${min} digits` : `${min} to ${max} digits`;
  if (n < min) return { state: 'short', message: `Too few digits: ${what} have ${count} after +${c.dial}.` };
  if (n > max) return { state: 'long', message: `Too many digits: ${what} have ${count} after +${c.dial}.` };

  const parsed = parsePhoneNumberFromString(digits, country);
  const type = parsed?.getType();
  const okType = kind !== 'mobile' || type === 'MOBILE' || type === 'FIXED_LINE_OR_MOBILE';
  if (!parsed || !parsed.isValid() || !okType) {
    return { state: 'invalid', message: `This is not a valid ${kind === 'mobile' ? `${c.name} mobile` : c.name} number.` };
  }
  return { state: 'valid', message: `Valid ${kind === 'mobile' ? `${c.name} mobile` : c.name} number` };
}

/** Display a stored number nicely: +923001234567 → +92 300 1234567. */
export function formatPhone(value) {
  if (!value) return '';
  const parsed = parsePhoneNumberFromString(String(value));
  return parsed ? parsed.formatInternational() : String(value);
}
