import { Outlet } from 'react-router-dom';
import { Header } from './Header';

export function Layout() {
  return (
    <div className="app-layout flex min-h-dvh min-w-0 flex-col">
      <Header />
      {/* Phones: leave room for the floating bottom bar (60px + 12px gap + safe area + 12px)
          so it never covers the end of the page. */}
      <div className="app-layout__outlet min-w-0 flex-1 pb-[calc(84px+env(safe-area-inset-bottom))] sm:pb-0">
        <Outlet />
      </div>
    </div>
  );
}
