import { useRef, useState, type ChangeEvent } from 'react';
import {
  buildBackup,
  countBackup,
  importBackup,
  parseBackup,
  type BackupCounts,
  type BackupFile,
  type ImportMode,
} from '../../db/backup';
import { cx } from '../../lib/cx';
import { errorMessage } from '../../lib/errors';
import { downloadTextFile } from '../../lib/files';
import { formatDisplayDate, localDateString } from '../../lib/time';
import { Button } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { Notice } from '../../components/Notice';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { hintClass, labelClass } from '../../components/formStyles';

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function describeCounts(counts: BackupCounts): string {
  return `${plural(counts.customers, 'customer')}, ${plural(
    counts.fields,
    'field',
  )} and ${plural(counts.measurementSets, 'measurement set')}`;
}

export function BackupPage() {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const [pending, setPending] = useState<BackupFile | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState(false);

  const pendingCounts = pending ? countBackup(pending, { liveOnly: true }) : null;

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    setExportMessage(null);

    try {
      const backup = await buildBackup();
      const filename = `mg-fit-book-backup-${localDateString()}.json`;
      downloadTextFile(filename, JSON.stringify(backup, null, 2));
      const counts = countBackup(backup, { liveOnly: true });
      setExportMessage(
        `Backup created: ${describeCounts(
          counts,
        )}. Your phone will name the file ${filename}.`,
      );
    } catch (error) {
      setExportError(errorMessage(error, 'Could not create the backup file. Please try again.'));
    } finally {
      setExporting(false);
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so the same file can be picked again after a failed import.
    event.target.value = '';
    if (!file) return;

    setPending(null);
    setParseError(null);
    setImportError(null);
    setImportMessage(null);
    setImportMode('merge');

    try {
      const text = await file.text();
      setPending(parseBackup(text));
    } catch (error) {
      setParseError(
        errorMessage(error, 'Could not read that file. Choose an MG Fit Book JSON backup.'),
      );
    }
  }

  function handleImportClick() {
    if (!pending || importing) return;
    setImportMessage(null);
    setImportError(null);
    if (importMode === 'replace') {
      setConfirmReplaceOpen(true);
      return;
    }
    void runImport('merge');
  }

  async function runImport(mode: ImportMode) {
    if (!pending || importing) return;
    setImporting(true);
    setImportError(null);
    setImportMessage(null);

    const counts = countBackup(pending, { liveOnly: true });

    try {
      const summary = await importBackup(pending, mode);
      setPending(null);
      setConfirmReplaceOpen(false);
      setImportMode('merge');
      setImportMessage(
        mode === 'replace'
          ? `Backup restored: ${describeCounts(counts)}.`
          : `Backup merged: ${summary.written} ${
              summary.written === 1 ? 'record' : 'records'
            } written from the backup${
              summary.keptLocal > 0
                ? `, ${summary.keptLocal} local ${
                    summary.keptLocal === 1 ? 'record' : 'records'
                  } kept (already newer or identical)`
                : ''
            }.`,
      );
    } catch (error) {
      setImportError(errorMessage(error, 'Could not import the backup. Nothing was changed.'));
    } finally {
      setImporting(false);
    }
  }

  function cancelPending() {
    if (importing) return;
    setPending(null);
    setParseError(null);
    setImportError(null);
    setImportMode('merge');
  }

  function cancelReplace() {
    if (importing) return;
    setConfirmReplaceOpen(false);
    setImportError(null);
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="Settings"
        title="Backup & restore"
        backTo="/settings"
        backLabel="Back to settings"
      />

      <main className="flex-1 space-y-5 px-4 pb-safe-content pt-5">
        <section className="rounded-2xl border border-border bg-surface p-4">
          <h2 className="text-lg font-semibold text-text">Export backup</h2>
          <p className={cx(hintClass, 'mb-4')}>
            Save all customers, fields and measurement history to one JSON file. The file is not
            encrypted, so keep it somewhere safe.
          </p>
          <Button
            size="lg"
            fullWidth
            onClick={() => {
              void handleExport();
            }}
            disabled={exporting}
          >
            {exporting ? 'Preparing backup…' : 'Export backup'}
          </Button>
          {exportMessage ? (
            <Notice tone="success" className="mt-3">
              {exportMessage}
            </Notice>
          ) : null}
          {exportError ? (
            <Notice tone="error" className="mt-3">
              {exportError}
            </Notice>
          ) : null}
          <p className={cx(hintClass, 'mt-3')}>
            On iPhone, the file is saved to Downloads in the Files app (or the share sheet opens).
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-surface p-4">
          <h2 className="text-lg font-semibold text-text">Import backup</h2>
          <p className={cx(hintClass, 'mb-4')}>
            Choose a backup file made by MG Fit Book. The whole file is checked before anything
            on this device changes.
          </p>

          {pending && pendingCounts ? (
            <div>
              <div className="rounded-2xl border border-border bg-bg p-4">
                <p className="text-base font-semibold text-text">Ready to import</p>
                <p className="mt-1 text-sm text-muted">
                  Backup from {formatDisplayDate(pending.exported_at)}
                </p>
                <p className="mt-2 text-base text-text">
                  {plural(pendingCounts.customers, 'customer')} ·{' '}
                  {plural(pendingCounts.fields, 'field')} ·{' '}
                  {plural(pendingCounts.measurementSets, 'measurement set')}
                </p>
              </div>

              <fieldset className="mt-4">
                <legend className={labelClass}>How should it be imported?</legend>
                <div className="mt-2 space-y-2">
                  <label
                    className={cx(
                      'flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border bg-bg p-3',
                      importMode === 'merge' ? 'border-accent' : 'border-border',
                    )}
                  >
                    <input
                      type="radio"
                      name="import-mode"
                      value="merge"
                      checked={importMode === 'merge'}
                      onChange={() => {
                        setImportMode('merge');
                        if (importError) setImportError(null);
                      }}
                      disabled={importing}
                      className="mt-1 h-5 w-5 shrink-0 accent-accent"
                    />
                    <span className="min-w-0">
                      <span className="block text-base font-semibold text-text">
                        Merge with my data
                      </span>
                      <span className="mt-0.5 block text-sm text-muted">
                        Keeps local records. Where both sides have the same record, the most
                        recently updated one wins.
                      </span>
                    </span>
                  </label>

                  <label
                    className={cx(
                      'flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border bg-bg p-3',
                      importMode === 'replace' ? 'border-accent' : 'border-border',
                    )}
                  >
                    <input
                      type="radio"
                      name="import-mode"
                      value="replace"
                      checked={importMode === 'replace'}
                      onChange={() => {
                        setImportMode('replace');
                        if (importError) setImportError(null);
                      }}
                      disabled={importing}
                      className="mt-1 h-5 w-5 shrink-0 accent-accent"
                    />
                    <span className="min-w-0">
                      <span className="block text-base font-semibold text-text">
                        Replace everything
                      </span>
                      <span className="mt-0.5 block text-sm text-muted">
                        Deletes all data on this device, then restores the backup. You will be
                        asked to confirm.
                      </span>
                    </span>
                  </label>
                </div>
              </fieldset>

              {importError && !confirmReplaceOpen ? (
                <Notice tone="error" className="mt-3">
                  {importError}
                </Notice>
              ) : null}

              <div className="mt-4 flex flex-col gap-2">
                <Button size="lg" fullWidth onClick={handleImportClick} disabled={importing}>
                  {importing ? 'Importing…' : 'Import backup'}
                </Button>
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={cancelPending}
                  disabled={importing}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => {
                  void handleFileChange(event);
                }}
              />
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                onClick={() => fileInputRef.current?.click()}
              >
                Choose backup file
              </Button>
            </>
          )}

          {parseError ? (
            <Notice tone="error" className="mt-3">
              {parseError}
            </Notice>
          ) : null}
          {importMessage ? (
            <Notice tone="success" className="mt-3">
              {importMessage}
            </Notice>
          ) : null}
        </section>
      </main>

      <ConfirmDialog
        open={confirmReplaceOpen}
        title="Replace all local data?"
        confirmLabel="Replace everything"
        tone="danger"
        busy={importing}
        error={importError}
        onCancel={cancelReplace}
        onConfirm={() => {
          void runImport('replace');
        }}
      >
        {pending
          ? `All customers, fields, measurement sets and unsaved drafts on this device will be deleted, then replaced with the backup from ${formatDisplayDate(
              pending.exported_at,
            )}. This cannot be undone.`
          : ''}
      </ConfirmDialog>
    </Screen>
  );
}
