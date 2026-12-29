import { useEffect } from 'react';
import { Route, Routes, useLocation } from 'react-router';
import { CustomerListPage } from './features/customers/CustomerListPage';
import { CustomerFormPage } from './features/customers/CustomerFormPage';
import { CustomerDetailPage } from './features/customers/CustomerDetailPage';
import { MeasurementFormPage } from './features/measurements/MeasurementFormPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { SyncPage } from './features/sync/SyncPage';
import { InstallPage } from './features/install/InstallPage';
import { FieldsPage } from './features/fields/FieldsPage';
import { BackupPage } from './features/backup/BackupPage';
import { NotFoundPage } from './features/NotFoundPage';

/** Start each new screen at the top, like a native app pushing a page. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<CustomerListPage />} />
        <Route path="/customers/new" element={<CustomerFormPage />} />
        <Route path="/customers/:customerId" element={<CustomerDetailPage />} />
        <Route path="/customers/:customerId/edit" element={<CustomerFormPage />} />
        <Route path="/customers/:customerId/measure" element={<MeasurementFormPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/sync" element={<SyncPage />} />
        <Route path="/settings/install" element={<InstallPage />} />
        <Route path="/settings/fields" element={<FieldsPage />} />
        <Route path="/settings/backup" element={<BackupPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}
