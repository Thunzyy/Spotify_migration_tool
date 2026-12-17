import '../global.css';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useLayoutEffect } from 'react';
import { AppProvider } from '@/lib/app-state';
import { I18nProvider } from '@/lib/i18n';
import { fixtureFromUrl } from '@/lib/fixtures';
import Home from './index';
import Setup from './setup';
import Transfer from './transfer';
import Settings from './settings';
import Activity from './activity';
import Callback from './callback';

function AppRoutes() {
  const { pathname } = useLocation();
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/setup" element={<Setup />} />
      <Route path="/transfer" element={<Transfer />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/activity" element={<Activity />} />
      <Route path="/callback" element={<Callback />} />
      <Route path="*" element={<Navigate replace to="/" />} />
    </Routes>
  );
}

if (location.hostname === 'localhost') {
  location.replace(location.href.replace('//localhost', '//127.0.0.1'));
} else {
  createRoot(document.getElementById('root')!).render(
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <I18nProvider>
        <AppProvider initial={import.meta.env.DEV ? fixtureFromUrl() : undefined}>
          <AppRoutes />
        </AppProvider>
      </I18nProvider>
    </BrowserRouter>
  );
}
