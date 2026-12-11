import { Calendar, LogOut, Menu, ShieldCheck, Ticket, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useEscapeKey } from '../hooks/useEscapeKey';

export function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const navigate = useNavigate();

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);
  useEscapeKey(mobileMenuOpen, closeMobileMenu);

  if (!isAuthenticated || !user) {
    return null;
  }

  const handleLogout = () => {
    logout();
    setMobileMenuOpen(false);
    navigate('/login', { replace: true });
  };

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors ${
      isActive
        ? 'bg-indigo-50 text-indigo-700'
        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link to="/" className="flex shrink-0 items-center gap-2 text-lg font-bold text-slate-900">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Ticket className="h-5 w-5" aria-hidden="true" />
          </span>
          <span>StagePass</span>
        </Link>

        <nav
          className="hidden items-center gap-1.5 md:flex lg:gap-2"
          aria-label="Primary navigation"
        >
          <NavLink to="/" end className={navLinkClass}>
            <Calendar className="h-4 w-4" aria-hidden="true" />
            Events
          </NavLink>
          <NavLink to="/bookings" className={navLinkClass}>
            <Ticket className="h-4 w-4" aria-hidden="true" />
            My Bookings
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={navLinkClass}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              Admin
            </NavLink>
          )}
        </nav>

        <div className="hidden shrink-0 items-center gap-3 md:flex">
          <div className="text-right">
            <p className="max-w-[140px] truncate text-sm font-medium text-slate-900 lg:max-w-[200px]">
              {user.name}
            </p>
            <p className="text-xs text-slate-600">
              {user.role === 'ADMIN' ? 'Administrator' : 'Member'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Logout
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileMenuOpen((prev) => !prev)}
          className="inline-flex items-center justify-center rounded-lg p-2 text-slate-700 hover:bg-slate-100 md:hidden"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileMenuOpen}
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileMenuOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">{user.name}</p>
              <p className="truncate text-xs text-slate-600">{user.email}</p>
            </div>
            <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
              {user.role}
            </span>
          </div>
          <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
            <NavLink to="/" end className={navLinkClass} onClick={closeMobileMenu}>
              <Calendar className="h-4 w-4" aria-hidden="true" />
              Events
            </NavLink>
            <NavLink to="/bookings" className={navLinkClass} onClick={closeMobileMenu}>
              <Ticket className="h-4 w-4" aria-hidden="true" />
              My Bookings
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" className={navLinkClass} onClick={closeMobileMenu}>
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                Admin
              </NavLink>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Logout
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
