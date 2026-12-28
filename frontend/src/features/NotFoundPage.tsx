import { LinkButton } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { Screen } from '../components/Screen';

export function NotFoundPage() {
  return (
    <Screen>
      <PageHeader title="Page not found" backTo="/" backLabel="Back to customers" />
      <main className="flex-1 px-4 pb-safe-content pt-5">
        <EmptyState title="That page does not exist">
          Head back to your customer list.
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
