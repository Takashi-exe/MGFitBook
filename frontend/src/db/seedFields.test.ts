import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  listAllFields,
  listFields,
  renameField,
  softDeleteField,
} from './fields';
import { SEED_FIELDS, seedFields } from './seedFields';
import { UUID_PATTERN } from '../lib/ids';
import { SEED_TIME, resetDatabase } from '../test/db';

const MALE_NAMES = [
  'neck',
  'shoulder',
  'chest',
  'sleeve length',
  'round sleeve',
  'wrist',
  'top length',
  'waist',
  'hip',
  'thigh',
  'knee',
  'trouser length',
  'ankle',
  'cap',
];

const FEMALE_NAMES = [
  'shoulder',
  'bust',
  'underbust',
  'shoulder to bust point',
  'nipple to nipple',
  'half length',
  'waist',
  'hip',
  'sleeve length',
  'round arm',
  'blouse length',
  'skirt length',
  'gown length',
];

beforeEach(async () => {
  await resetDatabase({ seed: false });
});

describe('seed field definitions', () => {
  it('contains the exact male and female fields in order with fixed UUIDs', () => {
    expect(SEED_FIELDS.filter((field) => field.gender === 'M').map((field) => field.name)).toEqual(
      MALE_NAMES,
    );
    expect(
      SEED_FIELDS.filter((field) => field.gender === 'F').map((field) => field.name),
    ).toEqual(FEMALE_NAMES);

    const ids = SEED_FIELDS.map((field) => field.id);
    expect(new Set(ids).size).toBe(SEED_FIELDS.length);
    for (const field of SEED_FIELDS) {
      expect(field.id).toMatch(UUID_PATTERN);
    }
  });

  it('numbers positions from 0 within each gender', () => {
    for (const gender of ['M', 'F'] as const) {
      const positions = SEED_FIELDS.filter((field) => field.gender === gender).map(
        (field) => field.position,
      );
      expect(positions).toEqual(positions.map((_, index) => index));
    }
  });

  it('keeps a few known IDs stable for the Phase 3 server to match', () => {
    expect(SEED_FIELDS[0]).toMatchObject({
      id: '127cd312-2d58-57c8-b73a-814dc1f10922',
      name: 'neck',
      gender: 'M',
      position: 0,
    });
    const femaleShoulder = SEED_FIELDS.find(
      (field) => field.gender === 'F' && field.name === 'shoulder',
    );
    expect(femaleShoulder?.id).toBe('d6120c63-f4fc-5cec-83dd-3b9484ac21cd');
  });
});

describe('seedFields', () => {
  it('inserts all 27 fields on a fresh database', async () => {
    await seedFields(SEED_TIME);

    expect(await db.fields.count()).toBe(27);
    const male = await listFields('M');
    const female = await listFields('F');
    expect(male.map((field) => field.name)).toEqual(MALE_NAMES);
    expect(female.map((field) => field.name)).toEqual(FEMALE_NAMES);
    expect(male[0]).toMatchObject({
      created_at: SEED_TIME,
      updated_at: SEED_TIME,
      deleted_at: null,
    });
  });

  it('is idempotent and never duplicates rows', async () => {
    await seedFields(SEED_TIME);
    await seedFields('2026-02-01T00:00:00.000Z');

    expect(await db.fields.count()).toBe(27);
    const neck = await db.fields.get(SEED_FIELDS[0].id);
    expect(neck?.updated_at).toBe(SEED_TIME);
  });

  it('does not overwrite a renamed seed field', async () => {
    await seedFields(SEED_TIME);
    await renameField(SEED_FIELDS[0].id, 'neck base', '2026-02-01T00:00:00.000Z');

    await seedFields('2026-03-01T00:00:00.000Z');

    const neck = await db.fields.get(SEED_FIELDS[0].id);
    expect(neck?.name).toBe('neck base');
    expect(await db.fields.count()).toBe(27);
  });

  it('does not bring back a soft-deleted seed field', async () => {
    await seedFields(SEED_TIME);
    const cap = SEED_FIELDS.find((field) => field.gender === 'M' && field.name === 'cap');
    await softDeleteField(cap!.id, '2026-02-01T00:00:00.000Z');

    await seedFields('2026-03-01T00:00:00.000Z');

    expect((await listFields('M')).some((field) => field.id === cap!.id)).toBe(false);
    const stored = await db.fields.get(cap!.id);
    expect(stored?.deleted_at).toBe('2026-02-01T00:00:00.000Z');
    expect((await listAllFields()).length).toBe(27);
  });
});
