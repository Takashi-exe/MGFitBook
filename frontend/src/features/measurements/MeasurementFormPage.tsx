import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { Customer, MeasurementField, MeasurementSet, Unit } from '../../db/types';
import { getCustomer } from '../../db/customers';
import { listFields } from '../../db/fields';
import {
  applyDraftToForm,
  buildMeasurementPrefill,
  createMeasurementSet,
  getLatestMeasurementSet,
  type MeasurementFormValues,
} from '../../db/measurementSets';
import { deleteDraft, getDraft, saveDraft } from '../../db/drafts';
import { cx } from '../../lib/cx';
import { errorMessage } from '../../lib/errors';
import { parseMeasurementInput } from '../../lib/numbers';
import {
  formatDisplayDate,
  localDateString,
  nowIso,
  takenAtFromDate,
} from '../../lib/time';
import { Button, LinkButton } from '../../components/Button';
import { BottomBar, Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { SegmentedControl, type SegmentOption } from '../../components/SegmentedControl';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import {
  errorClass,
  hintClass,
  inputClass,
  labelClass,
  textareaClass,
} from '../../components/formStyles';

type LoadState =
  | { status: 'loading' }
  | { status: 'not-found' }
  | { status: 'error'; message: string }
  | {
      status: 'ready';
      customer: Customer;
      fields: MeasurementField[];
      latest: MeasurementSet | undefined;
    };

const UNIT_OPTIONS: readonly SegmentOption<Unit>[] = [
  { value: 'in', label: 'Inches (in)' },
  { value: 'cm', label: 'Centimetres (cm)' },
];

export function MeasurementFormPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const cameFromCustomer = Boolean(
    (location.state as { fromCustomer?: boolean } | null)?.fromCustomer,
  );

  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [form, setForm] = useState<MeasurementFormValues | null>(null);
  const [restoredDraft, setRestoredDraft] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [draftWarning, setDraftWarning] = useState(false);
  const [saving, setSaving] = useState(false);

  const [discardOpen, setDiscardOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [discardError, setDiscardError] = useState<string | null>(null);

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  // Synchronous guard: stops handlers from writing a draft while a save is in flight.
  const savingRef = useRef(false);

  // Load once when the screen opens: customer, live fields, latest set, draft.
  useEffect(() => {
    if (!customerId) {
      setLoad({ status: 'not-found' });
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const customer = await getCustomer(customerId);
        if (cancelled) return;
        if (!customer) {
          setLoad({ status: 'not-found' });
          return;
        }

        const [fields, latest, draft] = await Promise.all([
          listFields(customer.gender),
          getLatestMeasurementSet(customerId),
          getDraft(customerId),
        ]);
        if (cancelled) return;

        const prefill = buildMeasurementPrefill(fields, latest, localDateString());
        const hasDraft = draft !== undefined;

        savingRef.current = false;
        setSaving(false);
        setLoad({ status: 'ready', customer, fields, latest });
        setForm(hasDraft ? applyDraftToForm(draft, fields) : prefill);
        setRestoredDraft(hasDraft);
        setFieldErrors({});
        setFormError(null);
        setDraftWarning(false);
      } catch (error) {
        if (cancelled) return;
        setForm(null);
        setLoad({
          status: 'error',
          message: errorMessage(error, 'Could not open the measurement form.'),
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [customerId]);

  function persistDraft(next: MeasurementFormValues) {
    if (!customerId) return;
    void saveDraft({
      customer_id: customerId,
      taken_date: next.taken_date,
      unit: next.unit,
      inputs: next.inputs,
      notes: next.notes,
      updated_at: nowIso(),
    })
      .then(() => setDraftWarning(false))
      .catch(() => setDraftWarning(true));
  }

  /** Update the form and write the draft immediately, so an interruption loses nothing. */
  function updateForm(next: MeasurementFormValues) {
    if (savingRef.current) return;
    setForm(next);
    persistDraft(next);
  }

  function handleValueChange(fieldId: string, value: string) {
    if (!form || savingRef.current) return;
    updateForm({ ...form, inputs: { ...form.inputs, [fieldId]: value } });
    if (fieldErrors[fieldId]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[fieldId];
        return next;
      });
    }
    if (formError) setFormError(null);
  }

  function handleUnitChange(unit: Unit) {
    if (!form || savingRef.current || unit === form.unit) return;
    updateForm({ ...form, unit });
  }

  function handleDateChange(takenDate: string) {
    if (!form || savingRef.current) return;
    updateForm({ ...form, taken_date: takenDate });
    if (formError) setFormError(null);
  }

  function handleNotesChange(notes: string) {
    if (!form || savingRef.current) return;
    updateForm({ ...form, notes });
  }

  async function handleDiscardDraft() {
    if (load.status !== 'ready' || !customerId || discarding) return;
    setDiscarding(true);
    setDiscardError(null);

    try {
      await deleteDraft(customerId);
      const prefill = buildMeasurementPrefill(load.fields, load.latest, localDateString());
      setForm(prefill);
      setRestoredDraft(false);
      setFieldErrors({});
      setFormError(null);
      setDraftWarning(false);
      setDiscardOpen(false);
    } catch (error) {
      setDiscardError(errorMessage(error, 'Could not discard the draft. Please try again.'));
    } finally {
      setDiscarding(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || load.status !== 'ready' || savingRef.current) return;

    setFormError(null);

    const errors: Record<string, string> = {};
    const values: Record<string, number> = {};
    let firstInvalidId: string | null = null;

    for (const field of load.fields) {
      const parsed = parseMeasurementInput(form.inputs[field.id] ?? '');
      if (parsed.kind === 'invalid') {
        errors[field.id] = 'Enter a number like 15.25';
        if (firstInvalidId === null) firstInvalidId = field.id;
      } else if (parsed.kind === 'valid') {
        values[field.id] = parsed.value;
      }
    }

    setFieldErrors(errors);
    if (firstInvalidId !== null) {
      setFormError('Some measurements need fixing before saving.');
      inputRefs.current[firstInvalidId]?.focus();
      return;
    }
    if (Object.keys(values).length === 0) {
      setFormError('Enter at least one measurement before saving.');
      return;
    }

    let takenAt: string;
    try {
      takenAt = takenAtFromDate(form.taken_date);
    } catch (error) {
      setFormError(errorMessage(error, 'Enter a valid date.'));
      return;
    }

    savingRef.current = true;
    setSaving(true);

    try {
      await createMeasurementSet({
        customer_id: load.customer.id,
        taken_at: takenAt,
        unit: form.unit,
        values,
        notes: form.notes,
      });
      if (cameFromCustomer) {
        navigate(-1);
      } else {
        navigate(`/customers/${load.customer.id}`, { replace: true });
      }
    } catch (error) {
      savingRef.current = false;
      setSaving(false);
      setFormError(
        errorMessage(error, 'Could not save these measurements. Please try again.'),
      );
    }
  }

  if (load.status !== 'ready' || form === null) {
    const backTo =
      load.status === 'not-found' ? '/' : customerId ? `/customers/${customerId}` : '/';
    const backLabel = load.status === 'not-found' ? 'Back to customers' : 'Back to customer';

    return (
      <Screen>
        <PageHeader title="Take measurements" backTo={backTo} backLabel={backLabel} />
        <main className="flex-1 space-y-4 px-4 pb-safe-content pt-5">
          {load.status === 'loading' || load.status === 'ready' ? (
            <p className="py-8 text-center text-base text-muted" aria-busy="true">
              Loading customer…
            </p>
          ) : null}
          {load.status === 'not-found' ? (
            <>
              <EmptyState title="This customer no longer exists">
                They may have been deleted on this device.
              </EmptyState>
              <LinkButton to="/" variant="secondary" fullWidth>
                Back to customers
              </LinkButton>
            </>
          ) : null}
          {load.status === 'error' ? (
            <>
              <Notice tone="error">{load.message}</Notice>
              <LinkButton to="/" variant="secondary" fullWidth>
                Back to customers
              </LinkButton>
            </>
          ) : null}
        </main>
      </Screen>
    );
  }

  const genderLabel = load.customer.gender === 'F' ? 'female' : 'male';
  const hasFields = load.fields.length > 0;

  return (
    <>
      <Screen>
        <PageHeader
          eyebrow="New measurement set"
          title={load.customer.name}
          backTo={`/customers/${load.customer.id}`}
          backLabel="Back to customer"
        />

        {!hasFields ? (
          <main className="flex-1 space-y-4 px-4 pb-safe-content pt-5">
            <EmptyState title="No measurement fields">
              All fields for {genderLabel} customers have been deleted. Add a field before taking
              measurements.
            </EmptyState>
            <LinkButton to="/settings/fields" variant="secondary" fullWidth>
              Manage measurement fields
            </LinkButton>
          </main>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
            <main className="flex-1 space-y-5 px-4 pb-6 pt-4">
              {restoredDraft ? (
                <Notice tone="info" className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1">
                    Draft restored — your last unsaved entries are still here.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDiscardError(null);
                      setDiscardOpen(true);
                    }}
                    className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-accent underline underline-offset-2"
                  >
                    Discard draft
                  </button>
                </Notice>
              ) : null}

              {draftWarning ? (
                <Notice tone="error">
                  This device could not save the draft. Keep this screen open until you save the
                  measurements.
                </Notice>
              ) : null}

              {formError ? <Notice tone="error">{formError}</Notice> : null}

              <section className="space-y-4 rounded-2xl border border-border bg-surface p-4">
                <div>
                  <label htmlFor="taken-date" className={labelClass}>
                    Date taken
                  </label>
                  <input
                    id="taken-date"
                    type="date"
                    value={form.taken_date}
                    onChange={(event) => handleDateChange(event.target.value)}
                    disabled={saving}
                    className={cx(inputClass, 'mt-1.5')}
                  />
                </div>
                <div>
                  <p className={labelClass}>Unit</p>
                  <div className="mt-1.5">
                    <SegmentedControl
                      label="Measurement unit"
                      value={form.unit}
                      options={UNIT_OPTIONS}
                      onChange={handleUnitChange}
                      disabled={saving}
                    />
                  </div>
                  <p className={hintClass}>
                    Numbers are saved in this unit exactly as typed. Changing the unit does not
                    convert them.
                  </p>
                </div>
              </section>

              {!restoredDraft ? (
                <p className="text-sm text-muted">
                  {load.latest
                    ? `Pre-filled from the set taken on ${formatDisplayDate(
                        load.latest.taken_at,
                      )}. Change anything that is different; blank fields are fine.`
                    : 'No previous measurements yet. Fill in what you measured; blank fields are fine.'}
                </p>
              ) : null}

              <section
                aria-label="Measurements"
                className="rounded-2xl border border-border bg-surface px-4 py-1"
              >
                {load.fields.map((field, index) => {
                  const inputId = `measurement-${field.id}`;
                  const error = fieldErrors[field.id];

                  return (
                    <div
                      key={field.id}
                      className="border-b border-border py-2 last:border-b-0"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <label
                          htmlFor={inputId}
                          className="min-w-0 flex-1 break-words text-base font-medium text-text"
                        >
                          {field.name}
                        </label>
                        <div className="w-28 shrink-0">
                          <input
                            ref={(node) => {
                              inputRefs.current[field.id] = node;
                            }}
                            id={inputId}
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            autoCorrect="off"
                            autoCapitalize="off"
                            spellCheck={false}
                            enterKeyHint={
                              index === load.fields.length - 1 ? 'done' : 'next'
                            }
                            placeholder="—"
                            value={form.inputs[field.id] ?? ''}
                            onChange={(event) =>
                              handleValueChange(field.id, event.target.value)
                            }
                            disabled={saving}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={error ? `${inputId}-error` : undefined}
                            className={cx(
                              inputClass,
                              'text-right tabular-nums',
                              error && 'border-danger',
                            )}
                          />
                        </div>
                      </div>
                      {error ? (
                        <p
                          id={`${inputId}-error`}
                          role="alert"
                          className={cx(errorClass, 'text-right')}
                        >
                          {error}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </section>

              <div>
                <label htmlFor="measurement-notes" className={labelClass}>
                  Notes <span className="font-normal text-muted">(optional)</span>
                </label>
                <textarea
                  id="measurement-notes"
                  rows={3}
                  value={form.notes}
                  onChange={(event) => handleNotesChange(event.target.value)}
                  disabled={saving}
                  placeholder="Fitting notes, adjustments, fabric…"
                  className={cx(textareaClass, 'mt-1.5')}
                />
              </div>
            </main>

            <BottomBar>
              <Button type="submit" size="lg" fullWidth disabled={saving}>
                {saving ? 'Saving…' : 'Save measurements'}
              </Button>
            </BottomBar>
          </form>
        )}
      </Screen>

      <ConfirmDialog
        open={discardOpen}
        title="Discard this draft?"
        confirmLabel="Discard draft"
        tone="danger"
        busy={discarding}
        error={discardError}
        onCancel={() => {
          if (discarding) return;
          setDiscardOpen(false);
          setDiscardError(null);
        }}
        onConfirm={() => {
          void handleDiscardDraft();
        }}
      >
        The form will reset to your last saved measurements, and anything typed since then will
        be lost.
      </ConfirmDialog>
    </>
  );
}
