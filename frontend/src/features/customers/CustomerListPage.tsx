import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { listCustomers } from '../../db/customers';
import { searchCustomers } from '../../lib/customerSearch';
import { LinkButton } from '../../components/Button';
import { BottomBar, Screen } from '../../components/Screen';
import { PageHeader } from '../../components/PageHeader';
import { inputClass } from '../../components/formStyles';
import { EmptyState } from '../../components/EmptyState';
import { PlusIcon } from '../../components/icons';

export function CustomerListPage() {
  const [query, setQuery] = useState('');

  // useLiveQuery re-runs listCustomers() whenever the customers table changes,
  // so the list updates by itself after adds, edits and deletes.
  const customers = useLiveQuery(() => listCustomers(), []);

  const matches = useMemo(
    () => searchCustomers(customers ?? [], query),
    [customers, query],
  );
  const hasQuery = query.trim() !== '';

  return (
    <Screen>
      <PageHeader
        eyebrow="MG Fit Book"
        title="Customers"
        action={
          <LinkButton to="/settings" variant="secondary" className="px-3">
            Settings
          </LinkButton>
        }
      />

      <main className="flex-1 px-4 pb-6 pt-4">
        <label htmlFor="customer-search" className="sr-only">
          Search customers by name or phone
        </label>
        <input
          id="customer-search"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="Search by name or phone"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className={inputClass}
        />

        {customers === undefined ? (
          <p className="py-10 text-center text-base text-muted" aria-busy="true">
            Loading customers…
          </p>
        ) : customers.length === 0 ? (
          <div className="mt-5">
            <EmptyState title="No customers yet">
              Add your first customer to start taking measurements.
            </EmptyState>
          </div>
        ) : matches.length === 0 ? (
          <div className="mt-5">
            <EmptyState title={`No customers match “${query.trim()}”`}>
              Try part of a name or a phone number.
            </EmptyState>
          </div>
        ) : (
          <>
            {hasQuery ? (
              <p className="mt-3 text-sm text-muted" aria-live="polite">
                {matches.length} {matches.length === 1 ? 'customer' : 'customers'} found
              </p>
            ) : null}
            <ul className="mt-3 space-y-3">
              {matches.map((customer) => (
                <li key={customer.id}>
                  <Link
                    to={`/customers/${customer.id}`}
                    className="block rounded-2xl border border-border bg-surface p-4 transition active:bg-bg"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold text-text">
                          {customer.name}
                        </p>
                        <p className="mt-0.5 break-words text-sm text-muted">
                          {customer.phone || 'No phone number'}
                        </p>
                      </div>
                      <span className="mt-0.5 shrink-0 rounded-full border border-border bg-bg px-2.5 py-1 text-xs font-semibold text-accent">
                        {customer.gender === 'F' ? 'Female' : 'Male'}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      <BottomBar>
        <LinkButton to="/customers/new" size="lg" fullWidth>
          <PlusIcon className="h-5 w-5" />
          Add customer
        </LinkButton>
      </BottomBar>
    </Screen>
  );
}
