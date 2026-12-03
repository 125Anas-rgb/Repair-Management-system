import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

/**
 * Gate for signed-in pages. In order:
 * 1. not signed in → /login
 * 2. admin-set password → /change-password (must pick their own first)
 * 3. platform owner → /platform (their panel comes in the second half)
 * 4. no shop yet → /register (FR-72)
 * 5. `roles` given and the user has none of them → "no access" message
 */
export default function ProtectedRoute({ roles, allowNoShop = false }) {
  const { user, shop, roles: myRoles, checking } = useAuth();
  const location = useLocation();

  if (checking) {
    return <div className="flex h-full items-center justify-center text-sm text-slate-500">Loading your workspace…</div>;
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }
  if (!allowNoShop && !shop) {
    return <Navigate to={user.platformRole === 'PLATFORM_OWNER' ? '/platform' : '/register'} replace />;
  }
  if (roles && !myRoles.some((r) => roles.includes(r))) {
    return (
      <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="font-semibold">You don't have access to this page</p>
        <p className="mt-1 text-sm text-slate-500">Ask your shop admin if you need it.</p>
      </div>
    );
  }
  return <Outlet />;
}
