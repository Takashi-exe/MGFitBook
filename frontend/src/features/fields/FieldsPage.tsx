import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  addField,
  listAllFields,
  moveField,
  renameField,
  softDeleteField,
} from '../../db/fields';
import type { Gender, MeasurementField } from '../../db/types';
import { cx } from '../../lib/cx';
import { errorMessage } from '../../lib/errors';
import { Button, IconButton } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { SegmentedControl } from '../../components/SegmentedControl';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { EmptyState } from '../../components/EmptyState';
import { Notice } from '../../components/Notice';
import { errorClass, hintClass, inputClass, labelClass } from '../../components/formStyles';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
} from '../../components/icons';

const GENDER_OPTIONS = [
  { value: 'F', label: 'Female' },
  { value: 'M', label: 'Male' },
] as const satisfies readonly { value: Gender; label: string }[];

export function FieldsPage() {
  const fields = useLiveQuery(() => listAllFields(), []);
  const [gender, setGender] = useState<Gender>('F');

  const [addName, setAddName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<MeasurementField | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // listAllFields is already in position order; filtering keeps that order.
  const liveFields = useMemo(
    () =>
      (fields ?? []).filter(
        (field) => field.gender === gender && field.deleted_at === null,
      ),
    [fields, gender],
  );

  function resetTransientState() {
    setAddName('');
    setAddError(null);
    setActionError(null);
    setEditingId(null);
    setEditName('');
    setEditError(null);
  }

  function handleGenderChange(next: Gender) {
    if (next === gender) return;
    setGender(next);
    resetTransientState();
  }

  async function handleAdd(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    setAddError(null);
    if (addName.trim() === '') {
      setAddError('Enter a name for the new field.');
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      await addField(gender, addName);
      setAddName('');
    } catch (error) {
      setAddError(errorMessage(error, 'Could not add the field. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  function startEditing(field: MeasurementField) {
    setActionError(null);
    setEditingId(field.id);
    setEditName(field.name);
    setEditError(null);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditName('');
    setEditError(null);
  }

  async function handleRename(event: FormEvent<HTMLFormElement>, field: MeasurementField) {
    event.preventDefault();
    if (busy) return;

    setEditError(null);
    if (editName.trim() === '') {
      setEditError('Field name is required.');
      return;
    }

    setBusy(true);
    setActionError(null);
    try {
      await renameField(field.id, editName);
      cancelEditing();
    } catch (error) {
      setEditError(errorMessage(error, 'Could not rename the field. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleMove(field: MeasurementField, direction: 'up' | 'down') {
    if (busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await moveField(field.id, direction);
    } catch (error) {
      setActionError(errorMessage(error, 'Could not reorder the fields. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const targetId = deleteTarget.id;
      await softDeleteField(targetId);
      setDeleteTarget(null);
      setActionError(null);
      if (editingId === targetId) cancelEditing();
    } catch (error) {
      setDeleteError(errorMessage(error, 'Could not delete the field. Please try again.'));
    } finally {
      setDeleting(false);
    }
  }

  const genderLabel = gender === 'F' ? 'female' : 'male';

  return (
    <Screen>
      <PageHeader
        eyebrow="Settings"
        title="Measurement fields"
        backTo="/settings"
        backLabel="Back to settings"
      />

      <main className="flex-1 space-y-5 px-4 pb-safe-content pt-4">
        <div>
          <SegmentedControl
            label="Field list"
            value={gender}
            options={GENDER_OPTIONS}
            onChange={handleGenderChange}
          />
          <p className={hintClass}>
            Female and male customers each have their own list. Fields appear on new measurement
            forms in this order.
          </p>
        </div>

        <form
          onSubmit={handleAdd}
          noValidate
          className="rounded-2xl border border-border bg-surface p-4"
        >
          <label htmlFor="new-field-name" className={labelClass}>
            Add a field for {genderLabel} customers
          </label>
          <div className="mt-1.5 flex items-start gap-2">
            <input
              id="new-field-name"
              type="text"
              autoComplete="off"
              autoCapitalize="words"
              enterKeyHint="done"
              placeholder="e.g. knee"
              value={addName}
              onChange={(event) => {
                setAddName(event.target.value);
                if (addError) setAddError(null);
              }}
              disabled={busy}
              aria-invalid={addError ? true : undefined}
              aria-describedby={addError ? 'new-field-error' : undefined}
              className={cx(inputClass, 'min-w-0 flex-1')}
            />
            <Button type="submit" disabled={busy} className="shrink-0">
              <PlusIcon className="h-5 w-5" />
              Add
            </Button>
          </div>
          {addError ? (
            <p id="new-field-error" role="alert" className={errorClass}>
              {addError}
            </p>
          ) : null}
        </form>

        {actionError ? <Notice tone="error">{actionError}</Notice> : null}

        {fields === undefined ? (
          <p className="py-8 text-center text-base text-muted" aria-busy="true">
            Loading fields…
          </p>
        ) : liveFields.length === 0 ? (
          <EmptyState title="No fields for this gender">
            Add one above — new measurement forms will show it straight away.
          </EmptyState>
        ) : (
          <ul className="rounded-2xl border border-border bg-surface px-3 py-1">
            {liveFields.map((field, index) => (
              <li
                key={field.id}
                className={cx('py-0.5', index > 0 && 'border-t border-border')}
              >
                {editingId === field.id ? (
                  <form
                    onSubmit={(event) => handleRename(event, field)}
                    noValidate
                    className="py-2"
                  >
                    <label htmlFor={`rename-${field.id}`} className="sr-only">
                      New name for {field.name}
                    </label>
                    <input
                      id={`rename-${field.id}`}
                      type="text"
                      autoFocus
                      autoComplete="off"
                      autoCapitalize="words"
                      enterKeyHint="done"
                      value={editName}
                      onChange={(event) => {
                        setEditName(event.target.value);
                        if (editError) setEditError(null);
                      }}
                      disabled={busy}
                      aria-invalid={editError ? true : undefined}
                      aria-describedby={editError ? `rename-error-${field.id}` : undefined}
                      className={inputClass}
                    />
                    {editError ? (
                      <p
                        id={`rename-error-${field.id}`}
                        role="alert"
                        className={errorClass}
                      >
                        {editError}
                      </p>
                    ) : null}
                    <div className="mt-2 flex gap-2">
                      <Button type="submit" disabled={busy} className="flex-1">
                        Save name
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy}
                        className="flex-1"
                        onClick={cancelEditing}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex min-h-12 items-center gap-1">
                    <span className="min-w-0 flex-1 break-words py-2.5 text-base text-text">
                      {field.name}
                    </span>
                    <IconButton
                      label={`Move ${field.name} up`}
                      disabled={busy || index === 0}
                      onClick={() => {
                        void handleMove(field, 'up');
                      }}
                    >
                      <ChevronUpIcon />
                    </IconButton>
                    <IconButton
                      label={`Move ${field.name} down`}
                      disabled={busy || index === liveFields.length - 1}
                      onClick={() => {
                        void handleMove(field, 'down');
                      }}
                    >
                      <ChevronDownIcon />
                    </IconButton>
                    <IconButton
                      label={`Rename ${field.name}`}
                      disabled={busy}
                      onClick={() => startEditing(field)}
                    >
                      <PencilIcon />
                    </IconButton>
                    <IconButton
                      label={`Delete ${field.name}`}
                      tone="danger"
                      disabled={busy}
                      onClick={() => {
                        setActionError(null);
                        setDeleteError(null);
                        setDeleteTarget(field);
                      }}
                    >
                      <TrashIcon />
                    </IconButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Delete “${deleteTarget.name}”?` : 'Delete field?'}
        confirmLabel="Delete field"
        tone="danger"
        busy={deleting}
        error={deleteError}
        onCancel={() => {
          if (deleting) return;
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onConfirm={() => {
          void handleDelete();
        }}
      >
        It will disappear from new measurement forms. Existing measurement sets keep their
        values and still show this field’s name.
      </ConfirmDialog>
    </Screen>
  );
}
