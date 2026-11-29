import { useState } from 'react';
import PhoneInput from './PhoneInput';
import { Field } from './ui';

/**
 * "Sign in with phone or email" field with a small switch.
 * onChange receives the identifier to send: +923001234567 or name@example.com.
 */
export default function IdentifierInput({ value, onChange, error }) {
  const [mode, setMode] = useState(value && value.includes('@') ? 'email' : 'phone');

  const switchTo = (next) => {
    setMode(next);
    onChange(''); // clear when switching so a half-typed phone is not sent as an email
  };

  return (
    <div>
      <div role="tablist" aria-label="Sign in with" className="mb-3 inline-flex rounded-lg border border-slate-200 bg-white p-1 text-sm">
        {[
          ['phone', 'Phone number'],
          ['email', 'Email'],
        ].map(([key, text]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => switchTo(key)}
            className={`rounded-md px-3 py-1.5 font-medium ${mode === key ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
          >
            {text}
          </button>
        ))}
      </div>
      {mode === 'phone' ? (
        <PhoneInput key="phone" label="Phone number" name="identifier" value={value} onChange={(e) => onChange(e.target.value)} error={error} />
      ) : (
        <Field
          key="email"
          label="Email"
          name="identifier"
          type="email"
          autoComplete="email"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          error={error}
        />
      )}
    </div>
  );
}
