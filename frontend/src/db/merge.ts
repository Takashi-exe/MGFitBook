/**
 * Newest updated_at wins. Returns only the incoming records that should be
 * written; on an exact timestamp tie the local copy is kept, so replaying a
 * sync or backup import changes nothing.
 */
export function pickNewerRecords<T extends { id: string; updated_at: string }>(
  localRows: readonly (T | undefined)[],
  incoming: readonly T[],
): { toPut: T[]; keptLocal: number } {
  const toPut: T[] = [];
  let keptLocal = 0;

  incoming.forEach((record, index) => {
    const local = localRows[index];
    if (local === undefined || Date.parse(record.updated_at) > Date.parse(local.updated_at)) {
      toPut.push(record);
    } else {
      keptLocal += 1;
    }
  });

  return { toPut, keptLocal };
}
