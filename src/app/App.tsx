import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider, useApp } from './store.tsx';
import { Layout } from './Layout.tsx';
import { WelcomePage } from '../pages/Welcome.tsx';
import { StudioPage } from '../pages/Studio.tsx';
import { HistoryPage } from '../pages/History.tsx';
import { KeysPage } from '../pages/Keys.tsx';
import { Toaster } from '../components/Toaster.tsx';

function Shell() {
  const { ready, error, keys, settings } = useApp();

  if (error) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="panel max-w-md p-6 text-center">
          <p className="text-[15px] font-semibold text-t1">无法连接本地服务</p>
          <p className="mt-2 text-[13px] text-t2">{error}</p>
          <p className="mt-3 text-[12px] leading-relaxed text-t3">
            请在项目目录执行 <code className="rounded bg-bg3 px-1.5 py-0.5 font-mono">npm run dev</code>，
            或先 <code className="rounded bg-bg3 px-1.5 py-0.5 font-mono">npm run build</code> 再{' '}
            <code className="rounded bg-bg3 px-1.5 py-0.5 font-mono">npm start</code>，然后刷新页面。
          </p>
        </div>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-4 p-8">
        <div className="skeleton h-8 w-44" />
        <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <div className="skeleton aspect-video" />
          <div className="skeleton h-96" />
        </div>
      </div>
    );
  }

  const hasAccess = keys.length > 0 || settings.demoMode;

  return (
    <Routes>
      {!hasAccess ? (
        <Route path="*" element={<WelcomePage />} />
      ) : (
        <>
          <Route element={<Layout />}>
            <Route path="/" element={<StudioPage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/keys" element={<KeysPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </>
      )}
    </Routes>
  );
}

export function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Shell />
        <Toaster />
      </BrowserRouter>
    </AppProvider>
  );
}
