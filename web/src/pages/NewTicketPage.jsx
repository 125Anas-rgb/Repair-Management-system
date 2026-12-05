import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, readError } from '../lib/api';
import { checkPhone, splitPhone } from '../lib/phone';
import { DEVICE, PRIORITY, STATUS } from '../lib/tickets';
import { Alert, Button, Card, Field, PageHeader } from '../components/ui';
import PhoneInput from '../components/PhoneInput';
import { ChoicePills, TextArea } from '../components/TicketBits';

const MAX_PHOTOS = 5;
const MAX_BYTES = 5 * 1024 * 1024;

const EMPTY = {
  phone: '',
  fullName: '',
  email: '',
  category: 'PHONE',
  brand: '',
  model: '',
  serialImei: '',
  reportedIssue: '',
  intakeCondition: '',
  accessories: '',
  priority: 'NORMAL',
};

/**
 * Ticket intake at the counter (FR-08 to FR-11, FR-16).
 * Typing a known phone number fills in the customer; photos are uploaded right after the ticket is saved.
 */
export default function NewTicketPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [known, setKnown] = useState(null); // lookup result for the phone
  const [photos, setPhotos] = useState([]); // { file, url }
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setValue = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const fieldError = (key) => error?.fields?.[key];

  // Look up the customer once the phone number is complete and valid.
  useEffect(() => {
    const { country, digits } = splitPhone(form.phone);
    if (!form.phone || checkPhone(country, digits).state !== 'valid') {
      setKnown(null);
      return undefined;
    }
    let cancelled = false;
    api
      .get('/customers/lookup', { params: { phone: form.phone } })
      .then(({ data }) => {
        if (cancelled) return;
        setKnown(data);
        if (data.customer) {
          setForm((f) => ({ ...f, fullName: data.customer.fullName, email: data.customer.email || '' }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [form.phone]);

  // Free the preview URLs when the page closes (removed photos are freed in removePhoto).
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const addPhotos = (e) => {
    const chosen = [...e.target.files];
    e.target.value = '';
    const problems = [];
    const ok = chosen.filter((f) => {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) problems.push(`${f.name}: use JPEG, PNG or WebP.`);
      else if (f.size > MAX_BYTES) problems.push(`${f.name}: larger than 5 MB.`);
      else return true;
      return false;
    });
    const room = MAX_PHOTOS - photos.length;
    if (ok.length > room) problems.push(`Only ${MAX_PHOTOS} photos per ticket at intake.`);
    setPhotos((p) => [...p, ...ok.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    setError(problems.length ? { message: problems.join(' '), fields: {} } : null);
  };

  const removePhoto = (i) => {
    URL.revokeObjectURL(photos[i].url);
    setPhotos((p) => p.filter((_, j) => j !== i));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await api.post('/tickets', {
        customer: { phone: form.phone, fullName: form.fullName, email: form.email },
        device: { category: form.category, brand: form.brand, model: form.model, serialImei: form.serialImei },
        reportedIssue: form.reportedIssue,
        intakeCondition: form.intakeCondition,
        accessories: form.accessories,
        priority: form.priority,
      });
      let photoWarning = null;
      if (photos.length) {
        const body = new FormData();
        photos.forEach((p) => body.append('photos', p.file));
        try {
          await api.post(`/tickets/${data.ticket.id}/photos`, body);
        } catch (err) {
          photoWarning = `The ticket was saved, but the photos were not: ${readError(err).message} You can add them on the ticket page.`;
        }
      }
      navigate(`/tickets/${data.ticket.id}/receipt`, { replace: true, state: { tracking: data.tracking, justCreated: true, photoWarning } });
    } catch (err) {
      setError(readError(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <Link to="/tickets" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900">
        <span aria-hidden="true">←</span> Tickets
      </Link>
      <PageHeader title="New repair ticket" description="Book a device in at the counter. The customer gets a reference and a QR code to track the repair." />

      <form onSubmit={onSubmit} noValidate className="space-y-6">
        <Alert>{error?.message}</Alert>

        <Card title="Customer">
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <PhoneInput label="Customer's mobile number" name="phone" value={form.phone} onChange={set('phone')} error={fieldError('customer.phone')} />
              {known?.customer && (
                <div className="mt-3 rounded-lg border border-brand-100 bg-brand-50/60 px-3 py-2 text-sm">
                  <p className="font-medium">
                    Returning customer · {known.customer.ticketCount} previous repair{known.customer.ticketCount === 1 ? '' : 's'}
                  </p>
                  <ul className="mt-1 text-slate-600">
                    {known.recentTickets.map((t) => (
                      <li key={t.id}>
                        <span className="font-mono">{t.publicRef}</span> · {t.brand} {t.model} · {STATUS[t.status]?.label}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {known && !known.customer && <p className="mt-2 text-xs text-slate-500">New customer: their details are saved with this ticket.</p>}
            </div>
            <Field label="Full name" name="fullName" value={form.fullName} onChange={set('fullName')} error={fieldError('customer.fullName')} />
            <Field label="Email" name="email" type="email" optional value={form.email} onChange={set('email')} error={fieldError('customer.email')} />
          </div>
        </Card>

        <Card title="Device">
          <div className="space-y-5">
            <ChoicePills
              label="Device type"
              value={form.category}
              onChange={setValue('category')}
              options={Object.entries(DEVICE).map(([value, label]) => ({ value, label }))}
              error={fieldError('device.category')}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <Field label="Brand" name="brand" placeholder="e.g. Samsung" value={form.brand} onChange={set('brand')} error={fieldError('device.brand')} />
              <Field label="Model" name="model" placeholder="e.g. Galaxy A54" value={form.model} onChange={set('model')} error={fieldError('device.model')} />
              <div className="sm:col-span-2">
                <Field
                  label="Serial number / IMEI"
                  name="serialImei"
                  optional
                  hint="Phones: dial *#06# to show the IMEI."
                  value={form.serialImei}
                  onChange={set('serialImei')}
                  error={fieldError('device.serialImei')}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card title="Problem and condition">
          <div className="space-y-5">
            <TextArea
              label="What is wrong? (customer's description)"
              name="reportedIssue"
              rows={4}
              value={form.reportedIssue}
              onChange={set('reportedIssue')}
              error={fieldError('reportedIssue')}
            />
            <TextArea
              label="Condition at intake"
              name="intakeCondition"
              optional
              hint="Scratches, cracks, dents, missing screws: protects the shop and the customer."
              value={form.intakeCondition}
              onChange={set('intakeCondition')}
              error={fieldError('intakeCondition')}
            />
            <Field
              label="Accessories received"
              name="accessories"
              optional
              placeholder="e.g. Charger, case, SIM tray"
              value={form.accessories}
              onChange={set('accessories')}
              error={fieldError('accessories')}
            />
            <ChoicePills
              label="Priority"
              value={form.priority}
              onChange={setValue('priority')}
              options={Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }))}
            />
          </div>
        </Card>

        <Card title="Photos" description={`Up to ${MAX_PHOTOS} photos of the device as received (JPEG, PNG or WebP, max 5 MB each).`}>
          <div className="flex flex-wrap gap-3">
            {photos.map((p, i) => (
              <div key={p.url} className="group relative h-28 w-28 overflow-hidden rounded-lg border border-slate-200">
                <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  className="absolute right-1 top-1 rounded-full bg-white/90 px-2 text-xs font-semibold text-slate-700 shadow"
                  aria-label={`Remove photo ${i + 1}`}
                >
                  ✕
                </button>
              </div>
            ))}
            {photos.length < MAX_PHOTOS && (
              <label className="flex h-28 w-28 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-sm text-slate-500 hover:bg-slate-50">
                <span className="text-2xl leading-none">+</span>
                Add photos
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple capture="environment" onChange={addPhotos} className="sr-only" />
              </label>
            )}
          </div>
        </Card>

        <div className="flex justify-end gap-2">
          <Link to="/tickets" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
            Cancel
          </Link>
          <Button type="submit" busy={busy} className="px-6">
            Create ticket
          </Button>
        </div>
      </form>
    </div>
  );
}
