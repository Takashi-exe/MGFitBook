import type { Gender } from './types';
import { db, SYNC_TIMESTAMP } from './db';

export interface SeedFieldDefinition {
  id: string;
  name: string;
  gender: Gender;
  position: number;
}

/**
 * Fixed, hard-coded UUIDs (UUID v5 of "field/<gender>/<slug>").
 * Every device and the server (backend/sync/seed.py) must use these exact IDs.
 * Never regenerate them: measurement sets refer to fields by these IDs.
 */
export const SEED_FIELDS: readonly SeedFieldDefinition[] = [
  // Male
  { id: '127cd312-2d58-57c8-b73a-814dc1f10922', name: 'neck', gender: 'M', position: 0 },
  { id: 'e8b22f6c-7c1b-594b-bcc3-1a65f9aee79a', name: 'shoulder', gender: 'M', position: 1 },
  { id: '60bcf7ce-512f-5b46-a1e5-2524c5d08d2c', name: 'chest', gender: 'M', position: 2 },
  { id: '2dda333e-0d6c-5a45-99e9-b05a8455e9ef', name: 'sleeve length', gender: 'M', position: 3 },
  { id: '673b9596-5698-512f-9903-64f0fa782ee3', name: 'round sleeve', gender: 'M', position: 4 },
  { id: '1608caf6-de43-5786-a2ad-85ab84faed8d', name: 'wrist', gender: 'M', position: 5 },
  { id: 'cd978afe-0842-510c-b42a-389482378b4e', name: 'top length', gender: 'M', position: 6 },
  { id: '9fa66c8a-b326-5775-930b-fd70ca05bb3f', name: 'waist', gender: 'M', position: 7 },
  { id: 'a9b68a14-17c8-5198-9b4e-752788d8f2ca', name: 'hip', gender: 'M', position: 8 },
  { id: 'b38613e0-0750-56f3-9c89-875f465c2e7b', name: 'thigh', gender: 'M', position: 9 },
  { id: '516a0a8c-ccf9-5a04-9c15-bfc1941fa882', name: 'knee', gender: 'M', position: 10 },
  { id: '13bc63d8-6f2a-57e0-9009-687d036e18c1', name: 'trouser length', gender: 'M', position: 11 },
  { id: '3c613e8c-2ec6-5aa1-9398-742f868dc20d', name: 'ankle', gender: 'M', position: 12 },
  { id: 'ce9ae951-73af-5174-97a8-aa788729cfdc', name: 'cap', gender: 'M', position: 13 },

  // Female
  { id: 'd6120c63-f4fc-5cec-83dd-3b9484ac21cd', name: 'shoulder', gender: 'F', position: 0 },
  { id: 'b95e05c8-1a5e-5381-8380-82dab1bfe70f', name: 'bust', gender: 'F', position: 1 },
  { id: '412424b2-1328-5d3c-82ea-20ed775a0f4f', name: 'underbust', gender: 'F', position: 2 },
  { id: 'e4202cb6-17a0-527c-af29-9d0e7ae18d0c', name: 'shoulder to bust point', gender: 'F', position: 3 },
  { id: '10a65766-61aa-592a-a5fe-b1e2c730db6c', name: 'nipple to nipple', gender: 'F', position: 4 },
  { id: 'b7c45b15-f7e0-5317-9417-b478f14e28f3', name: 'half length', gender: 'F', position: 5 },
  { id: '125e684f-50e6-53f3-b0d5-aa5b749afd3f', name: 'waist', gender: 'F', position: 6 },
  { id: 'd57ae193-c9e2-5765-9093-23ae5ffc0960', name: 'hip', gender: 'F', position: 7 },
  { id: 'ca2f99d9-3683-5678-8e5e-7db06aa6d4bd', name: 'sleeve length', gender: 'F', position: 8 },
  { id: 'e1b82e88-6c15-5b68-a3fd-4da3464fa375', name: 'round arm', gender: 'F', position: 9 },
  { id: 'e413601a-0eb4-5f3e-88ab-b5e1b6751dd9', name: 'blouse length', gender: 'F', position: 10 },
  { id: '34feaaba-5701-59c7-83d7-a5ebe4ac4ae5', name: 'skirt length', gender: 'F', position: 11 },
  { id: 'e498ee9d-ee18-5f4c-933d-4d9457b50c5e', name: 'gown length', gender: 'F', position: 12 },
];

/**
 * Insert any seed field whose fixed ID is not in the database yet.
 * Existing rows are never overwritten, so a renamed or deleted seed field
 * stays renamed/deleted across launches.
 *
 * Seed rows are not customer edits: they are not queued in the outbox. They
 * get the shared fixed timestamp (matching backend/sync/seed.py) so a fresh
 * device's untouched seeds never outrank changes synced from another device.
 */
export async function seedFields(at: string = SYNC_TIMESTAMP): Promise<void> {
  await db.transaction('rw', db.fields, async () => {
    const existing = await db.fields.bulkGet(SEED_FIELDS.map((field) => field.id));
    const missing = SEED_FIELDS.filter((_, index) => existing[index] === undefined).map(
      (field) => ({
        ...field,
        created_at: at,
        updated_at: at,
        deleted_at: null,
      }),
    );
    if (missing.length > 0) {
      await db.fields.bulkAdd(missing);
    }
  });
}
