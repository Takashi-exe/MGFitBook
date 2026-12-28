import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  createCustomer,
  getCustomer,
  listCustomers,
  softDeleteCustomer,
  updateCustomer,
  type CustomerInput,
} from '../../db/customers';
import type { Gender } from '../../db/types';
import { findDuplicatePhones } from '../../lib/customerSearch';
import { cx } from '../../lib/cx';
import { errorMessage } from '../../lib/errors';
import { Button, LinkButton } from '../../components/Button';
import { BottomBar, Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { FormField } from '../../components/FormField';
import { SegmentedControl } from '../../components/SegmentedControl';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import {
  hintClass,
  inputClass,
  labelClass,
  textareaClass,
} from '../../components/formStyles';

const EMPTY_FORM: CustomerInput = { name: '', phone: '', gender: 'F', notes: '' };

const GENDER_OPTIONS = [
  { value: 'F', label: 'Female' },
  { value: 'M', label: 'Male' },
] as const satisfies readonly { value: Gender; label: string }[];

/** /customers/new and /customers/:customerId/edit share this screen. */
export function CustomerFormPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const isEdit = customerId !== undefined;
  const navigate = useNavigate();

  const loaded = useLiveQuery(async () => {
    if (!customerId) return { customer: null };
    return { customer: (await getCustomer(customerId)) ?? null };
  }, [customerId]);
  const allCustomers = useLiveQuery(() => listCustomers(), []);

  const [form, setForm] = useState<CustomerInput | null>(isEdit ? null : EMPTY_FORM);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const initializedId = useRef<string | null>(null);
  const customer = loaded?.customer ?? null;

  // Fill the form once when editing an existing customer. Typing later never
  // gets overwritten by background database updates.
  useEffect(() => {
    if (!customerId || !customer || initializedId.current === customer.id) return;
    initializedId.current = customer.id;
    setForm({
      name: customer.name,
      phone: customer.phone,
      gender: customer.gender,
      notes: customer.notes,
    });
  }, [customerId, customer]);

  const duplicates = useMemo(() => {
    if (!form || !allCustomers) return [];
    return findDuplicatePhones(allCustomers, form.phone, customerId);
  }, [form, allCustomers, customerId]);

  function updateField<K extends keyof CustomerInput>(key: K, value: CustomerInput[K]) {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || saving) return;

    setSaveError(null);
    if (form.name.trim() === '') {
      setNameError('Enter the customer’s name.');
      return;
    }
    setNameError(null);
    setSaving(true);

    try {
      if (customerId) {
        await updateCustomer(customerId, form);
        navigate(`/customers/${customerId}`, { replace: true });
      } else {
        const created = await createCustomer(form);
        navigate(`/customers/${created.id}`, { replace: true });
      }
    } catch (error) {
      setSaveError(errorMessage(error, 'Could not save the customer. Please try again.'));
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!customerId || deleting) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      await softDeleteCustomer(customerId);
      setDeleteOpen(false);
      navigate('/', { replace: true });
    } catch (error) {
      setDeleteError(errorMessage(error, 'Could not delete the customer. Please try again.'));
      setDeleting(false);
    }
  }

  if (isEdit && loaded === undefined) {
    return (
      <Screen>
        <PageHeader title="Edit customer" backTo={`/customers/${customerId}`} />
        <main className="flex-1 px-4 py-10">
          <p className="text-center text-base text-muted" aria-busy="true">
            Loading customer…
          </p>
        </main>
      </Screen>
    );
  }

  if (isEdit && customer === null) {
    return (
      <Screen>
        <PageHeader title="Customer not found" backTo="/" backLabel="Back to customers" />
        <main className="flex-1 px-4 pb-safe-content pt-5">
          <EmptyState title="This customer no longer exists">
            They may have been deleted on this device.
          </EmptyState>
          <div className="mt-4">
            <LinkButton to="/" variant="secondary" fullWidth>
              Back to customers
            </LinkButton>
          </div>
        </main>
      </Screen>
    );
  }

  if (!form) {
    return (
      <Screen>
        <PageHeader title="Edit customer" backTo={`/customers/${customerId}`} />
        <main className="flex-1 px-4 py-10">
          <p className="text-center text-base text-muted" aria-busy="true">
            Loading customer…
          </p>
        </main>
      </Screen>
    );
  }

  const genderChanged = customer !== null && customer.gender !== form.gender;
  const newGenderLabel = form.gender === 'F' ? 'female' : 'male';

  return (
    <>
      <Screen>
        <PageHeader
          eyebrow={isEdit ? (customer?.name ?? 'Customers') : 'Customers'}
          title={isEdit ? 'Edit customer' : 'New customer'}
          backTo={isEdit && customerId ? `/customers/${customerId}` : '/'}
          backLabel={isEdit ? 'Back to customer' : 'Back to customers'}
        />

        <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
          <main className="flex-1 space-y-5 px-4 pb-6 pt-5">
            {saveError ? <Notice tone="error">{saveError}</Notice> : null}

            <FormField id="customer-name" label="Name" error={nameError}>
              <input
                id="customer-name"
                type="text"
                autoComplete="name"
                autoCapitalize="words"
                enterKeyHint="next"
                value={form.name}
                onChange={(event) => {
                  updateField('name', event.target.value);
                  if (nameError) setNameError(null);
                }}
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? 'customer-name-error' : undefined}
                className={inputClass}
              />
            </FormField>

            <div>
              <label htmlFor="customer-phone" className={labelClass}>
                Phone <span className="font-normal text-muted">(optional)</span>
              </label>
              <input
                id="customer-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                enterKeyHint="next"
                placeholder="e.g. 0803 123 4567"
                value={form.phone}
                onChange={(event) => updateField('phone', event.target.value)}
                className={cx(inputClass, 'mt-1.5')}
              />
              {duplicates.length > 0 ? (
                <Notice tone="warning" className="mt-2">
                  Duplicate number —{' '}
                  {duplicates.length === 1
                    ? `${duplicates[0].name} already uses this number.`
                    : `${duplicates.length} other customers already use this number (${duplicates
                        .map((item) => item.name)
                        .join(', ')}).`}{' '}
                  You can still save.
                </Notice>
              ) : (
                <p className={hintClass}>
                  Not required. More than one customer can share a number; we’ll warn you if it
                  matches someone else.
                </p>
              )}
            </div>

            <div>
              <p className={labelClass}>Gender</p>
              <div className="mt-1.5">
                <SegmentedControl
                  label="Gender"
                  value={form.gender}
                  options={GENDER_OPTIONS}
                  onChange={(gender) => updateField('gender', gender)}
                  disabled={saving}
                />
              </div>
              <p className={hintClass}>Measurement forms use the fields for this gender.</p>
              {genderChanged ? (
                <Notice tone="warning" className="mt-2">
                  Existing measurement sets keep their fields and stay in history. New forms will
                  use {newGenderLabel} fields. Any unsaved measurement draft for this customer is
                  discarded when you save.
                </Notice>
              ) : null}
            </div>

            <FormField id="customer-notes" label="Notes (optional)">
              <textarea
                id="customer-notes"
                rows={3}
                value={form.notes}
                onChange={(event) => updateField('notes', event.target.value)}
                placeholder="Style preferences, fabric, anything to remember"
                className={textareaClass}
              />
            </FormField>

            {isEdit && customerId ? (
              <div className="border-t border-border pt-5">
                <Button
                  variant="danger"
                  fullWidth
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                  disabled={saving}
                >
                  Delete customer
                </Button>
                <p className={cx(hintClass, 'text-center')}>
                  Removes the customer and any unsaved draft. Saved measurements stay in the
                  local database for backups and sync.
                </p>
              </div>
            ) : null}
          </main>

          <BottomBar>
            <Button type="submit" size="lg" fullWidth disabled={saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Add customer'}
            </Button>
          </BottomBar>
        </form>
      </Screen>

      <ConfirmDialog
        open={deleteOpen}
        title={customer ? `Delete ${customer.name}?` : 'Delete customer?'}
        confirmLabel="Delete customer"
        tone="danger"
        busy={deleting}
        error={deleteError}
        onCancel={() => {
          if (deleting) return;
          setDeleteOpen(false);
          setDeleteError(null);
        }}
        onConfirm={() => {
          void handleDelete();
        }}
      >
        They will disappear from your customer list. Saved measurement sets stay in the local
        database so backups and future sync keep their history.
      </ConfirmDialog>
    </>
  );
}
