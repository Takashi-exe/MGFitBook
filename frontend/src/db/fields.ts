import { db } from './db';
import { enqueueChange } from './outbox';
import type { Gender, MeasurementField } from './types';
import { createId } from '../lib/ids';
import { nowIso } from '../lib/time';

function byPosition(a: MeasurementField, b: MeasurementField): number {
  return (
    a.position - b.position ||
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}

function cleanFieldName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new Error('Field name is required.');
  return trimmed;
}

function assertUniqueLiveName(
  liveFields: MeasurementField[],
  name: string,
  excludeId?: string,
): void {
  const key = name.toLowerCase();
  const clash = liveFields.some(
    (field) => field.id !== excludeId && field.name.trim().toLowerCase() === key,
  );
  if (clash) throw new Error(`A field named "${name}" already exists.`);
}

/** Every field, including soft-deleted ones, so old measurement sets can still show names. */
export async function listAllFields(): Promise<MeasurementField[]> {
  const all = await db.fields.toArray();
  return all.sort((a, b) => a.gender.localeCompare(b.gender) || byPosition(a, b));
}

/**
 * Fields for new measurements, in display order. Soft-deleted fields are
 * excluded unless includeDeleted is true.
 */
export async function listFields(
  gender: Gender,
  options: { includeDeleted?: boolean } = {},
): Promise<MeasurementField[]> {
  const fields = await db.fields.where('gender').equals(gender).toArray();
  const visible = options.includeDeleted
    ? fields
    : fields.filter((field) => field.deleted_at === null);
  return visible.sort(byPosition);
}

/** Add a field at the end of the gender's list. */
export async function addField(
  gender: Gender,
  name: string,
  at: string = nowIso(),
): Promise<MeasurementField> {
  const clean = cleanFieldName(name);

  return db.transaction('rw', db.fields, db.outbox, async () => {
    const live = (await db.fields.where('gender').equals(gender).toArray()).filter(
      (field) => field.deleted_at === null,
    );
    assertUniqueLiveName(live, clean);

    const position = live.reduce((max, field) => Math.max(max, field.position), -1) + 1;
    const field: MeasurementField = {
      id: createId(),
      name: clean,
      gender,
      position,
      created_at: at,
      updated_at: at,
      deleted_at: null,
    };
    await db.fields.add(field);
    await enqueueChange('fields', field.id, field.updated_at);
    return field;
  });
}

/**
 * Rename a field. Measurement sets store field IDs, so old sets immediately
 * display the new name everywhere.
 */
export async function renameField(
  id: string,
  name: string,
  at: string = nowIso(),
): Promise<MeasurementField> {
  const clean = cleanFieldName(name);

  return db.transaction('rw', db.fields, db.outbox, async () => {
    const existing = await db.fields.get(id);
    if (!existing || existing.deleted_at !== null) throw new Error('Field not found.');

    const live = (await db.fields.where('gender').equals(existing.gender).toArray()).filter(
      (field) => field.deleted_at === null,
    );
    assertUniqueLiveName(live, clean, id);

    const updated: MeasurementField = { ...existing, name: clean, updated_at: at };
    await db.fields.put(updated);
    await enqueueChange('fields', updated.id, updated.updated_at);
    return updated;
  });
}

/** Move a field one place up or down by swapping it with its neighbour. */
export async function moveField(
  id: string,
  direction: 'up' | 'down',
  at: string = nowIso(),
): Promise<void> {
  await db.transaction('rw', db.fields, db.outbox, async () => {
    const existing = await db.fields.get(id);
    if (!existing || existing.deleted_at !== null) throw new Error('Field not found.');

    const live = (await db.fields.where('gender').equals(existing.gender).toArray())
      .filter((field) => field.deleted_at === null)
      .sort(byPosition);

    const index = live.findIndex((field) => field.id === id);
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (index === -1 || targetIndex < 0 || targetIndex >= live.length) return;

    const reordered = [...live];
    const moved = reordered[index];
    reordered[index] = reordered[targetIndex];
    reordered[targetIndex] = moved;

    // Renumber 0..n-1 so positions always stay tidy.
    for (let position = 0; position < reordered.length; position += 1) {
      const field = reordered[position];
      if (field.position !== position) {
        const updated: MeasurementField = { ...field, position, updated_at: at };
        await db.fields.put(updated);
        await enqueueChange('fields', updated.id, updated.updated_at);
      }
    }
  });
}

/**
 * Soft delete a field. New forms no longer show it, but the row stays so
 * older measurement sets can still display its values and name.
 */
export async function softDeleteField(id: string, at: string = nowIso()): Promise<void> {
  await db.transaction('rw', db.fields, db.outbox, async () => {
    const existing = await db.fields.get(id);
    if (!existing || existing.deleted_at !== null) throw new Error('Field not found.');

    const deleted: MeasurementField = { ...existing, deleted_at: at, updated_at: at };
    await db.fields.put(deleted);
    await enqueueChange('fields', deleted.id, deleted.updated_at);
  });
}
