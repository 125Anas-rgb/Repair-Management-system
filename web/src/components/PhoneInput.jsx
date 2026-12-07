import { useState } from 'react';
import { COUNTRIES, findCountry } from '../lib/countries';
import { buildPhone, checkPhone, countryHint, maxTypedDigits, splitPhone } from '../lib/phone';

/**
 * Phone number field: pick the country first, its calling code appears,
 * then type the number. Digits are checked against that country's rules as you type.
 *
 * kind="mobile" (default) accepts only that country's mobile numbers; kind="any" also landlines.
 * Typing stops at the country's maximum digits.
 *
 * Works like a normal input for forms: onChange receives { target: { name, value } }
 * where value is the full international number (+923001234567), or '' when empty.
 */
export default function PhoneInput({ label, name, value, onChange, error, optional, kind = 'mobile' }) {
  const [initial] = useState(() => splitPhone(value));
  const [country, setCountry] = useState(initial.country);
  const [digits, setDigits] = useState(initial.digits);
  const [touched, setTouched] = useState(false);

  const c = findCountry(country);
  const sample = countryHint(country, kind);
  const check = checkPhone(country, digits, kind);

  const emit = (nextCountry, nextDigits) => onChange({ target: { name, value: buildPhone(nextCountry, nextDigits) } });

  const onCountry = (e) => {
    const next = e.target.value;
    const trimmed = digits.slice(0, maxTypedDigits(next, digits, kind)); // new country may allow fewer digits
    setCountry(next);
    setDigits(trimmed);
    emit(next, trimmed);
  };

  const onDigits = (e) => {
    const next = e.target.value.replace(/\D/g, '');
    if (next.length > maxTypedDigits(country, next, kind)) return; // stop at the country's digit limit
    setDigits(next);
    emit(country, next);
  };

  // Only three states under the field: empty (nothing), valid, invalid. A server error (e.g. already used) wins.
  // "Invalid" shows once the user has left the field, so it does not flash while they are still typing.
  const shownError = error || (touched && check.state !== 'valid' && check.state !== 'empty' ? 'Invalid number' : null);
  const borderClass = shownError
    ? 'border-red-400'
    : 'border-slate-300 focus-within:border-brand-500';

  return (
    <div>
      <label htmlFor={`${name}-number`} className="text-sm font-medium text-slate-700">
        {label}
        {optional && <span className="font-normal text-slate-400"> (optional)</span>}
      </label>
      <div className={`mt-1.5 flex overflow-hidden rounded-lg border bg-white focus-within:ring-2 focus-within:ring-brand-500/40 ${borderClass}`}>
        {/* Visible flag + code; the real <select> sits invisibly on top, so it stays keyboard and screen-reader friendly. */}
        <div className="relative flex shrink-0 items-center gap-1.5 border-r border-slate-200 bg-slate-50 px-3 text-sm">
          <span aria-hidden="true">{c.flag}</span>
          <span className="font-medium tabular-nums text-slate-700">+{c.dial}</span>
          <span aria-hidden="true" className="text-xs text-slate-400">▾</span>
          <select
            aria-label={`${label}: country`}
            value={country}
            onChange={onCountry}
            className="absolute inset-0 cursor-pointer opacity-0"
          >
            {COUNTRIES.map((x) => (
              <option key={x.code} value={x.code}>
                {x.flag} {x.name} (+{x.dial})
              </option>
            ))}
          </select>
        </div>
        <input
          id={`${name}-number`}
          name={name}
          inputMode="tel"
          autoComplete="tel-national"
          placeholder={sample?.example || ''}
          value={digits}
          onChange={onDigits}
          onBlur={() => setTouched(true)}
          className="min-w-0 flex-1 px-3 py-2 text-sm tabular-nums outline-none"
        />
      </div>
      {shownError ? (
        <span className="mt-1 block text-xs text-red-600">{shownError}</span>
      ) : check.state === 'valid' ? (
        <span className="mt-1 block text-xs text-emerald-700">✓ Valid number</span>
      ) : null}
    </div>
  );
}
