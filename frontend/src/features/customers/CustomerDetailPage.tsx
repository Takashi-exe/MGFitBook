import { useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { getCustomer } from '../../db/customers';
import { listAllFields } from '../../db/fields';
import { listMeasurementSets } from '../../db/measurementSets';
import type { MeasurementField, MeasurementSet } from '../../db/types';
import { formatNumberForInput } from '../../lib/numbers';
import { formatDisplayDate } from '../../lib/time';
import { LinkButton } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState } from '../../components/EmptyState';
import { PlusIcon, ChevronDownIcon } from '../../components/icons';

interface ValuesProps {
  set: MeasurementSet;
  fieldsById: Map<string, MeasurementField>;
}

/**
 * A set stores { fieldId: number }. Names (and order) are looked up from the
 * fields table, including soft-deleted fields, so old sets keep showing the
 * field names they were recorded with — and follow renames.
 */
function MeasurementValues({ set, fieldsById }: ValuesProps) {
  const entries = Object.entries(set.values)
    .map(([fieldId, value]) => ({ fieldId, value, field: fieldsById.get(fieldId) }))
    .sort((a, b) => {
      if (a.field && b.field) {
        return (
          a.field.position - b.field.position ||
          a.field.name.localeCompare(b.field.name, undefined, { sensitivity: 'base' })
        );
      }
      if (a.field) return -1;
      if (b.field) return 1;
      return a.fieldId.localeCompare(b.fieldId);
    });

  return (
    <dl className="divide-y divide-border">
      {entries.map(({ fieldId, value, field }) => (
        <div key={fieldId} className="flex min-h-11 items-center justify-between gap-4 py-2">
          <dt className="min-w-0 break-words text-base text-text">
            {field?.name ?? 'Unknown field'}
          </dt>
          <dd className="shrink-0 text-base font-semibold tabular-nums text-text">
            {formatNumberForInput(value)}{' '}
            <span className="text-sm font-medium text-muted">{set.unit}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SetNotes({ notes }: { notes: string }) {
  if (!notes) return null;
  return (
    <div className="mt-2 border-t border-border pt-3">
      <p className="text-sm font-semibold text-muted">Notes</p>
      <p className="mt-1 whitespace-pre-line break-words text-base text-text">{notes}</p>
    </div>
  );
}

export function CustomerDetailPage() {
  const { customerId } = useParams<{ customerId: string }>();

  const data = useLiveQuery(async () => {
    if (!customerId) {
      return {
        customer: null,
        sets: [] as MeasurementSet[],
        fields: [] as MeasurementField[],
      };
    }
    const customer = await getCustomer(customerId);
    if (!customer) {
      return {
        customer: null,
        sets: [] as MeasurementSet[],
        fields: [] as MeasurementField[],
      };
    }
    const [sets, fields] = await Promise.all([
      listMeasurementSets(customerId),
      listAllFields(),
    ]);
    return { customer, sets, fields };
  }, [customerId]);

  if (data === undefined) {
    return (
      <Screen>
        <PageHeader title="Customer" backTo="/" backLabel="Back to customers" />
        <main className="flex-1 px-4 py-10">
          <p className="text-center text-base text-muted" aria-busy="true">
            Loading customer…
          </p>
        </main>
      </Screen>
    );
  }

  if (data.customer === null) {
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

  const { customer, sets, fields } = data;
  const fieldsById = new Map(fields.map((field) => [field.id, field]));
  const latest = sets[0];
  const olderSets = sets.slice(1);
  const isFemale = customer.gender === 'F';

  return (
    <Screen>
      <PageHeader
        eyebrow="Customer"
        title={customer.name}
        backTo="/"
        backLabel="Back to customers"
        action={
          <LinkButton
            to={`/customers/${customer.id}/edit`}
            variant="secondary"
            className="px-3"
          >
            Edit
          </LinkButton>
        }
      />

      <main className="flex-1 space-y-6 px-4 pb-safe-content pt-4">
        <section className="rounded-2xl border border-border bg-surface p-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="rounded-full border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-accent">
              {isFemale ? 'Female' : 'Male'}
            </span>
            <span className="break-words text-sm text-muted">
              {customer.phone || 'No phone number'}
            </span>
          </div>
          {customer.notes ? (
            <>
              <p className="mt-3 text-sm font-semibold text-muted">Notes</p>
              <p className="mt-1 whitespace-pre-line break-words text-base text-text">
                {customer.notes}
              </p>
            </>
          ) : null}
        </section>

        <LinkButton
          to={`/customers/${customer.id}/measure`}
          state={{ fromCustomer: true }}
          size="lg"
          fullWidth
        >
          <PlusIcon className="h-5 w-5" />
          Take measurements
        </LinkButton>

        <section>
          <h2 className="text-lg font-semibold text-text">Latest measurements</h2>
          {latest ? (
            <div className="mt-3 rounded-2xl border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-muted">
                  {formatDisplayDate(latest.taken_at)}
                </p>
                <span className="rounded-full border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-accent">
                  {latest.unit === 'in' ? 'Inches' : 'Centimetres'}
                </span>
              </div>
              <div className="mt-1">
                <MeasurementValues set={latest} fieldsById={fieldsById} />
              </div>
              <SetNotes notes={latest.notes} />
            </div>
          ) : (
            <div className="mt-3">
              <EmptyState title="No measurements yet">
                Tap “Take measurements” above to record the first set. Blank fields are fine.
              </EmptyState>
            </div>
          )}
        </section>

        <section>
          <h2 className="text-lg font-semibold text-text">History</h2>
          {olderSets.length === 0 ? (
            <p className="mt-2 text-sm text-muted">
              {sets.length === 0
                ? 'Saved measurement sets will appear here.'
                : 'Older measurement sets will appear here as you add new ones.'}
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {olderSets.map((set) => {
                const valueCount = Object.keys(set.values).length;
                return (
                  <details
                    key={set.id}
                    className="group rounded-2xl border border-border bg-surface"
                  >
                    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-4 py-2.5">
                      <span className="text-base font-semibold text-text">
                        {formatDisplayDate(set.taken_at)}
                      </span>
                      <span className="flex shrink-0 items-center gap-2 text-sm font-medium text-muted">
                        {valueCount} {valueCount === 1 ? 'value' : 'values'}
                        <ChevronDownIcon className="h-5 w-5 transition-transform group-open:rotate-180" />
                      </span>
                    </summary>
                    <div className="border-t border-border px-4 pb-3 pt-1">
                      <MeasurementValues set={set} fieldsById={fieldsById} />
                      <SetNotes notes={set.notes} />
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </Screen>
  );
}
