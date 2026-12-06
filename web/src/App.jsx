import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';
import LoginPage from './pages/LoginPage';
import RegisterShopPage from './pages/RegisterShopPage';
import DashboardPage from './pages/DashboardPage';
import StaffPage from './pages/StaffPage';
import ShopSettingsPage from './pages/ShopSettingsPage';
import TicketsPage from './pages/TicketsPage';
import NewTicketPage from './pages/NewTicketPage';
import TicketDetailPage from './pages/TicketDetailPage';
import TicketReceiptPage from './pages/TicketReceiptPage';
import TrackPage from './pages/TrackPage';
import { ChangePasswordPage, ForgotPasswordPage, PlatformPage, ResetPasswordPage } from './pages/PasswordPages';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Public pages */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterShopPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          {/* Customer tracking page opened from the QR code (no sign-in) */}
          <Route path="/track/:token" element={<TrackPage />} />

          {/* Signed in, shop not required */}
          <Route element={<ProtectedRoute allowNoShop />}>
            <Route path="/change-password" element={<ChangePasswordPage />} />
            <Route path="/platform" element={<PlatformPage />} />
          </Route>

          {/* Signed in with a shop */}
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="/tickets" element={<TicketsPage />} />
              <Route path="/tickets/:id" element={<TicketDetailPage />} />
              <Route path="/tickets/:id/receipt" element={<TicketReceiptPage />} />
              <Route element={<ProtectedRoute roles={['FRONT_DESK']} />}>
                <Route path="/tickets/new" element={<NewTicketPage />} />
              </Route>
              <Route element={<ProtectedRoute roles={['SHOP_ADMIN']} />}>
                <Route path="/staff" element={<StaffPage />} />
                <Route path="/settings" element={<ShopSettingsPage />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

function NotFound() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2">
      <p className="text-lg font-semibold">Page not found</p>
      <Link to="/" className="text-sm text-brand-700 underline">
        Back to dashboard
      </Link>
    </div>
  );
}
