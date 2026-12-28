import { beforeEach, describe, expect, it } from 'vitest';
import {
  addField,
  listAllFields,
  listFields,
  moveField,
  renameField,
  softDeleteField,
} from './fields';
import { createCustomer } from './customers';
import { createMeasurementSet, listMeasurementSets } from './measurementSets';
import { db } from './db';
import { UUID_PATTERN } from '../lib/ids';
import { SEED_FIELDS } from './seedFields';
import { customerInput } from '../test/factories';
import { resetDatabase, SEED_TIME } from '../test/db';

const T1 = '2026-01-01T09:00:00.000Z';
const T2 = '2026-01-02T09:00:00.000Z';
const T3 = '2026-01-03T09:00:00.000Z';

const maleNames = () => listFields('M').then((fields) => fields.map((field) => field.name));

beforeEach(async () => {
  await resetDatabase();
});

describe('field list', () => {
  it('returns only the requested gender, in position order', async () => {
    const male = await listFields('M');
    const female = await listFields('F');

    expect(male).toHaveLength(14);
    expect(female).toHaveLength(13);
    expect(male.every((field) => field.gender === 'M')).toBe(true);
    expect(female.every((field) => field.gender === 'F')).toBe(true);
    expect(male[0].name).toBe('neck');
    expect(female[0].name).toBe('shoulder');
  });
});

describe('addField', () => {
  it('adds a field at the end of that gender only', async () => {
    const field = await addField('M', '  inseam  ', T2);
    const female = await addField('F', 'neck', T2); // same name is fine in the other gender

    expect(field).toMatchObject({
      name: 'inseam',
      gender: 'M',
      position: 14,
      created_at: T2,
      updated_at: T2,
      deleted_at: null,
    });
    expect(field.id).toMatch(UUID_PATTERN);
    expect(female.position).toBe(13);
    expect(await maleNames()).toHaveLength(15);
    expect((await maleNames()).at(-1)).toBe('inseam');
    expect(await listFields('F')).toHaveLength(14);
  });

  it('rejects empty names and duplicates within the same gender', async () => {
    await expect(addField('M', '   ', T2)).rejects.toThrow('Field name is required.');
    await expect(addField('M', 'Waist', T2)).rejects.toThrow('already exists');
    await expect(addField('F', 'WAIST', T2)).rejects.toThrow('already exists');
  });

  it('allows a name that a deleted field used to have', async () => {
    const waist = (await listFields('F')).find((field) => field.name === 'waist')!;
    await softDeleteField(waist.id, T2);

    const replacement = await addField('F', 'waist', T3);
    expect(replacement.id).not.toBe(waist.id);
    expect(replacement.position).toBe(13);
    expect((await listFields('F')).filter((field) => field.name === 'waist')).toHaveLength(1);
  });
});

describe('renameField', () => {
  it('renames by id, bumps updated_at, and keeps the field order', async () => {
    const [neck, shoulder] = await listFields('M');
    const renamed = await renameField(neck.id, '  Neck width  ', T2);

    expect(renamed).toMatchObject({
      id: neck.id,
      name: 'Neck width',
      position: 0,
      created_at: SEED_TIME,
      updated_at: T2,
    });
    expect(renamed.id).toBe(neck.id);
    expect((await listFields('M'))[1].id).toBe(shoulder.id);
  });

  it('allows changing only the capitalisation of the same field', async () => {
    const neck = (await listFields('M'))[0];
    await expect(renameField(neck.id, 'Neck', T2)).resolves.toMatchObject({ name: 'Neck' });
  });

  it('rejects empty names and clashes with another live field', async () => {
    const neck = (await listFields('M'))[0];
    await expect(renameField(neck.id, '  ', T2)).rejects.toThrow('Field name is required.');
    await expect(renameField(neck.id, 'CHEST', T2)).rejects.toThrow('already exists');
    await expect(renameField('missing', 'Anything', T2)).rejects.toThrow('Field not found.');
  });

  it('does not clash with a soft-deleted field of the same name', async () => {
    const shoulder = (await listFields('F')).find((field) => field.name === 'shoulder')!;
    const bust = (await listFields('F')).find((field) => field.name === 'bust')!;
    await softDeleteField(shoulder.id, T2);

    await expect(renameField(bust.id, 'shoulder', T3)).resolves.toMatchObject({
      name: 'shoulder',
    });
  });
});

describe('moveField', () => {
  it('swaps a field with its neighbour and renumbers positions', async () => {
    const male = await listFields('M');
    const third = male[2];

    await moveField(third.id, 'up', T2);

    const moved = await listFields('M');
    expect(moved.slice(0, 4).map((field) => field.name)).toEqual([
      'neck',
      'chest',
      'shoulder',
      'sleeve length',
    ]);
    expect(moved.map((field) => field.position)).toEqual(moved.map((_, index) => index));
    expect(moved[1]).toMatchObject({ id: third.id, updated_at: T2 });
    expect(moved[2]).toMatchObject({ id: male[1].id, updated_at: T2 });
    expect(moved[0].updated_at).toBe(SEED_TIME);
  });

  it('moves down as well', async () => {
    const male = await listFields('M');
    await moveField(male[0].id, 'down', T2);
    await moveField(male[0].id, 'down', T3); // now in second place → third

    const names = await maleNames();
    expect(names.slice(0, 4)).toEqual(['shoulder', 'chest', 'neck', 'sleeve length']);
  });

  it('does nothing at the ends and leaves the other gender alone', async () => {
    const male = await listFields('M');
    const femaleBefore = await listFields('F');

    await moveField(male[0].id, 'up', T2);
    await moveField(male[male.length - 1].id, 'down', T2);

    expect(await listFields('M')).toEqual(male);
    expect(await listFields('F')).toEqual(femaleBefore);
  });
});

describe('softDeleteField', () => {
  it('hides the field from new forms but keeps its name for older measurements', async () => {
    const customer = await createCustomer(customerInput({ gender: 'F' }), T1);
    const female = await listFields('F');
    const waist = female.find((field) => field.name === 'waist')!;
    const bust = female.find((field) => field.name === 'bust')!;

    const set = await createMeasurementSet(
      {
        customer_id: customer.id,
        taken_at: T1,
        unit: 'in',
        values: { [bust.id]: 36, [waist.id]: 30.5 },
        notes: 'first fitting',
      },
      T1,
    );

    await softDeleteField(waist.id, T2);

    const liveNames = (await listFields('F')).map((field) => field.name);
    expect(liveNames).not.toContain('waist');
    expect(liveNames).toHaveLength(12);

    const all = await listAllFields();
    const deleted = all.find((field) => field.id === waist.id);
    expect(deleted).toMatchObject({ name: 'waist', deleted_at: T2, updated_at: T2 });

    // The saved set itself is untouched; its field ID still resolves to the name.
    const sets = await listMeasurementSets(customer.id);
    expect(sets).toEqual([set]);
    const namesById = new Map(all.map((field) => [field.id, field.name]));
    expect(Object.fromEntries(Object.keys(sets[0].values).map((id) => [namesById.get(id), sets[0].values[id]]))).toEqual({
      bust: 36,
      waist: 30.5,
    });
  });

  it('can delete a seed field and does not allow deleting it twice', async () => {
    const cap = SEED_FIELDS.find((field) => field.gender === 'M' && field.name === 'cap')!;
    await softDeleteField(cap.id, T2);

    expect((await listFields('M')).some((field) => field.id === cap.id)).toBe(false);
    expect((await listFields('M', { includeDeleted: true })).some((field) => field.id === cap.id)).toBe(
      true,
    );
    await expect(softDeleteField(cap.id, T3)).rejects.toThrow('Field not found.');
    expect(await db.fields.count()).toBe(27);
  });

  it('does not move other fields when one is deleted', async () => {
    const male = await listFields('M');
    await softDeleteField(male[0].id, T2);

    const remaining = await listFields('M');
    expect(remaining.map((field) => field.name)).toEqual(male.slice(1).map((field) => field.name));
    expect(remaining[0].position).toBe(1);
  });
});
