/**
 * Small pieces used on several ticket pages.
 */
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { PRIORITY, STATUS } from '../lib/tickets';
import { Badge } from './ui';

export function StatusBadge({ status }) {
  const s = STATUS[status] || { label: status, tone: 'slate' };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PriorityBadge({ priority }) {
  const p = PRIORITY[priority] || { label: priority, tone: 'slate' };
  return <Badge tone={p.tone}>{p.label}</Badge>;
}

/**
 * Shows a ticket photo. Photos are private, so the image is fetched with the
 * signed-in user's token and shown from a temporary browser URL.
 */
export function AuthImage({ src, alt, className }) {
  const [url, setUrl] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl;
    let cancelled = false;
    api
      .get(src, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  if (failed) return <div className={`flex items-center justify-center bg-slate-100 text-xs text-slate-500 ${className}`}>Not available</div>;
  if (!url) return <div className={`animate-pulse bg-slate-100 ${className}`} />;
  return <img src={url} alt={alt} className={`object-cover ${className}`} />;
}

export function TextArea({ label, name, error, hint, optional, ...props }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">
        {label}
        {optional && <span className="font-normal text-slate-400"> (optional)</span>}
      </span>
      <textarea
        name={name}
        rows={3}
        {...props}
        className={`mt-1.5 block w-full rounded-lg border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-brand-500/40 ${
          error ? 'border-red-400' : 'border-slate-300 focus:border-brand-500'
        }`}
      />
      {error ? (
        <span className="mt-1 block text-xs text-red-600">{error}</span>
      ) : (
        hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>
      )}
    </label>
  );
}

/** A row of selectable pills, e.g. device type or priority. */
export function ChoicePills({ label, value, onChange, options, error }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">{label}</legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
            className={`rounded-full border px-3 py-1.5 text-sm ${
              value === o.value
                ? 'border-brand-600 bg-white font-semibold text-brand-800 ring-1 ring-brand-600'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </fieldset>
  );
}
