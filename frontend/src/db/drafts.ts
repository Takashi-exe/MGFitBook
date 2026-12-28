import { db } from './db';
import type { MeasurementDraft } from './types';

/** The in-progress measurement form for a customer, if one was left unsaved. */
export async function getDraft(customerId: string): Promise<MeasurementDraft | undefined> {
  return db.measurement_drafts.get(customerId);
}

export async function saveDraft(draft: MeasurementDraft): Promise<void> {
  await db.measurement_drafts.put(draft);
}

export async function deleteDraft(customerId: string): Promise<void> {
  await db.measurement_drafts.delete(customerId);
}
