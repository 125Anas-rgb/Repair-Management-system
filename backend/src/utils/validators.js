/**
 * Reusable Zod field rules, so every form checks names, phones, emails and passwords the same way.
 */
const { z } = require('zod');
const { normalizePhone, isValidPhone, isValidMobile } = require('./phone');

const fullName = z
  .string({ required_error: 'Enter a name.' })
  .trim()
  .min(2, 'Name must be at least 2 characters.')
  .max(120, 'Name is too long.');

// Any country: checked with that country's digit rules, stored as +<country code><number>.
// `phone` accepts mobile or landline (shops); `mobilePhone` only mobiles (people).
const phone = z
  .string({ required_error: 'Enter a phone number.' })
  .trim()
  .min(1, 'Enter a phone number.')
  .refine(isValidPhone, 'Enter a valid phone number for the selected country.')
  .transform(normalizePhone);

const mobilePhone = z
  .string({ required_error: 'Enter a mobile number.' })
  .trim()
  .min(1, 'Enter a mobile number.')
  .refine(isValidMobile, 'Enter a valid mobile number for the selected country.')
  .transform(normalizePhone);

// Optional email: empty string becomes null; otherwise stored in lower case.
const optionalEmail = z
  .union([z.literal(''), z.null(), z.string().trim().toLowerCase().email('Enter a valid email address.').max(160)])
  .optional()
  .transform((v) => (v === undefined ? undefined : v || null)); // missing stays missing; empty becomes null

const requiredEmail = z
  .string({ required_error: 'Enter an email address.' })
  .trim()
  .toLowerCase()
  .email('Enter a valid email address.')
  .max(160);

// At least 8 characters with a letter and a number (NFR-03).
const password = z
  .string({ required_error: 'Enter a password.' })
  .min(8, 'Password must be at least 8 characters.')
  .max(72, 'Password must be at most 72 characters.')
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), 'Password needs at least one letter and one number.');

const uuid = z.string().uuid('Invalid id.');

/** Required free text with a friendly message, e.g. requiredText('reported issue', 5, 2000). */
const requiredText = (label, min, max) =>
  z
    .string({ required_error: `Enter the ${label}.` })
    .trim()
    .min(min, min > 1 ? `The ${label} needs at least ${min} characters.` : `Enter the ${label}.`)
    .max(max, `The ${label} is too long (max ${max} characters).`);

/** Optional free text. Missing stays missing (no change); an empty string clears the field. */
const optionalText = (label, max) =>
  z
    .union([z.literal(''), z.null(), z.string().trim().max(max, `The ${label} is too long (max ${max} characters).`)])
    .optional()
    .transform((v) => (v === undefined ? undefined : v || null));

module.exports = { z, fullName, phone, mobilePhone, optionalEmail, requiredEmail, password, uuid, requiredText, optionalText };
