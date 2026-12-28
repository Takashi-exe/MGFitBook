import { db } from '../db/db';
import { seedFields } from '../db/seedFields';

export const SEED_TIME = '2026-01-01T08:00:00.000Z';

/**
 * Wipe IndexedDB and optionally re-seed the fixed fields.
 * Call in beforeEach so every test starts from the same state.
 */
export async function resetDatabase(options: { seed?: boolean } = {}): Promise<void> {
  await db.delete();
  await db.open();
  if (options.seed !== false) {
    await seedFields(SEED_TIME);
  }
}
