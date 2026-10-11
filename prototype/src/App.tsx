import React, { useEffect, useState } from 'react';

// Layouts
import { PublicNav, InstitutionLayout, AdminLayout, HolderLayout, DDVSLogo } from './components/layouts';

// Public pages
import HomePage from './pages/public/HomePage';
import VerifyPage from './pages/public/VerifyPage';
import VerifyResultPage from './pages/public/VerifyResultPage';
import InstitutionsPage from './pages/public/InstitutionsPage';
import RegisterInstitutionPage from './pages/public/RegisterInstitutionPage';
import HowItWorksPage from './pages/public/HowItWorksPage';

// Auth pages
import { InstitutionLoginPage, AdminLoginPage, HolderLoginPage } from './pages/auth/LoginPage';

// Institution pages
import InstOverviewPage from './pages/institution/OverviewPage';
import CredentialsPage from './pages/institution/CredentialsPage';
import UploadPage from './pages/institution/UploadPage';
import BulkUploadPage from './pages/institution/BulkUploadPage';
import PendingApprovalsPage from './pages/institution/PendingApprovalsPage';
import HoldersPage from './pages/institution/HoldersPage';
import BillingPage from './pages/institution/BillingPage';
import VerificationsPage from './pages/institution/VerificationsPage';
import TeamUsersPage from './pages/institution/TeamUsersPage';
import SettingsPage from './pages/institution/SettingsPage';
import ReportsPage from './pages/institution/ReportsPage';
import SigningKeysPage from './pages/institution/SigningKeysPage';
import QrManagementPage from './pages/institution/QrManagementPage';
import ValidationTrackingPage from './pages/institution/ValidationTrackingPage';
import { CredentialHistoryPage, TrackingPage } from './pages/institution/HistoryTrackingPages';

// Admin pages
import AdminOverviewPage from './pages/admin/AdminOverviewPage';
import AdminInstitutionsPage from './pages/admin/AdminInstitutionsPage';
import AdminPaymentsPage from './pages/admin/AdminPaymentsPage';
import AdminAnnouncementsPage from './pages/admin/AdminAnnouncementsPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminMessagesPage from './pages/admin/AdminMessagesPage';
import AdminAuditPage from './pages/admin/AdminAuditPage';
import AdminDocumentsPage from './pages/admin/AdminDocumentsPage';
import AdminDisputesPage from './pages/admin/AdminDisputesPage';
import AdminSecurityPage from './pages/admin/AdminSecurityPage';
import AdminSystemPage from './pages/admin/AdminSystemPage';
import SupportPage from './pages/institution/SupportPage';

// Holder pages
import HolderDocumentsPage from './pages/holder/HolderDocumentsPage';

// â”€â”€ Public layout wrapper â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const PUBLIC_PAGES = ['platform', 'home', 'verify', 'verify-result', 'institutions', 'how-it-works', 'register-institution'];
const INSTITUTION_PAGES = ['inst-overview','inst-credentials','inst-upload','inst-bulk','inst-pending','inst-holders','inst-verifications','inst-validation','inst-history','inst-tracking','inst-qr','inst-signing','inst-reports','inst-audit','inst-team','inst-settings','inst-billing','inst-support'];
const ADMIN_PAGES = ['admin-overview','admin-audit','admin-security','admin-system','admin-institutions','admin-documents','admin-disputes','admin-users','admin-payments','admin-announcements','admin-messages'];
const HOLDER_PAGES = ['holder-documents'];
const AUTH_PAGES = ['institution-login','admin-login','holder-login','forgot-password'];

// â”€â”€ Demo start screen removed â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// â”€â”€ Main App â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
import ModulesPage from './pages/ModulesPage';
import { togglePresenterMode, usePresenterMode } from './data/presenter';

function AppInner() {
  const [page, setPage] = useState(() => {
    try { return sessionStorage.getItem('ddvs-prototype-page') || 'home'; } catch { return 'home'; }
  });
  const [institutionRole] = useState('Admin');

  const navigate = (p: string) => {
    setPage(p);
    try { sessionStorage.setItem('ddvs-prototype-page', p); } catch { /* ignore */ }
    window.scrollTo(0, 0);
  };

  // Public pages
  if (PUBLIC_PAGES.includes(page)) {
    const content = (() => {
      switch (page) {
        case 'platform':         return <ModulesPage navigate={navigate} />;
        case 'home':             return <HomePage navigate={navigate} />;
        case 'verify':           return <VerifyPage navigate={navigate} />;
        case 'verify-result':    return <VerifyResultPage navigate={navigate} />;
        case 'institutions':     return <InstitutionsPage navigate={navigate} />;
        case 'how-it-works':     return <HowItWorksPage navigate={navigate} />;
        case 'register-institution': return <RegisterInstitutionPage navigate={navigate} />;
        default:                 return null;
      }
    })();
    return (
      <div>
        <PublicNav navigate={navigate} currentPage={page} />
        {content}
      </div>
    );
  }

  // Auth pages
  if (AUTH_PAGES.includes(page)) {
    switch (page) {
      case 'institution-login': return <InstitutionLoginPage navigate={navigate} />;
      case 'admin-login':       return <AdminLoginPage navigate={navigate} />;
      case 'holder-login':      return <HolderLoginPage navigate={navigate} />;
      case 'forgot-password':
        return (
          <div className="min-h-screen bg-[#F4F6F8] flex items-center justify-center px-6">
            <div className="w-full max-w-sm bg-white border border-[#D7DEE7] rounded-2xl p-6">
              <DDVSLogo />
              <h1 className="text-lg font-bold text-[#082F4D] mt-4 mb-1">Reset your password</h1>
              <p className="text-sm text-[#6B7A8D] mb-4">Enter your email and we'll send you a reset link.</p>
              <input className="w-full px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm mb-3" placeholder="your@email.example" />
              <button onClick={() => navigate('institution-login')} className="w-full px-4 py-2 bg-[#0A5FA3] text-white rounded-lg text-sm font-semibold hover:bg-[#0B6DB7]">Send reset link</button>
              <button onClick={() => navigate('institution-login')} className="w-full mt-3 text-sm text-[#6B7A8D] hover:text-[#0A5FA3]">â† Back to sign in</button>
              <button onClick={() => navigate('home')} className="w-full mt-2 text-sm text-[#6B7A8D] hover:text-[#0A5FA3]">Back to Home</button>
            </div>
          </div>
        );
      default: return null;
    }
  }

  // Institution pages
  if (INSTITUTION_PAGES.includes(page)) {
    const content = (() => {
      switch (page) {
        case 'inst-overview':     return <InstOverviewPage navigate={navigate} />;
        case 'inst-credentials':  return <CredentialsPage navigate={navigate} />;
        case 'inst-upload':       return <UploadPage navigate={navigate} role={institutionRole} />;
        case 'inst-bulk':         return <BulkUploadPage navigate={navigate} />;
        case 'inst-pending':      return <PendingApprovalsPage navigate={navigate} />;
        case 'inst-holders':      return <HoldersPage navigate={navigate} />;
        case 'inst-billing':      return <BillingPage navigate={navigate} />;
        case 'inst-verifications':return <VerificationsPage navigate={navigate} />;
        case 'inst-validation':   return <ValidationTrackingPage navigate={navigate} />;
        case 'inst-history':      return <CredentialHistoryPage />;
        case 'inst-tracking':     return <TrackingPage />;
        case 'inst-qr':           return <QrManagementPage navigate={navigate} />;
        case 'inst-signing':      return <SigningKeysPage navigate={navigate} />;
        case 'inst-reports':      return <ReportsPage navigate={navigate} />;
        case 'inst-audit':        return <AdminAuditPage navigate={navigate} />;
        case 'inst-team':         return <TeamUsersPage navigate={navigate} />;
        case 'inst-settings':     return <SettingsPage navigate={navigate} />;
        case 'inst-support':      return <SupportPage navigate={navigate} />;
        default:                  return null;
      }
    })();
    return <InstitutionLayout navigate={navigate} currentPage={page} role={institutionRole}>{content}</InstitutionLayout>;
  }

  // Admin pages
  if (ADMIN_PAGES.includes(page)) {
    const content = (() => {
      switch (page) {
        case 'admin-overview':       return <AdminOverviewPage navigate={navigate} />;
        case 'admin-institutions':   return <AdminInstitutionsPage navigate={navigate} />;
        case 'admin-payments':       return <AdminPaymentsPage navigate={navigate} />;
        case 'admin-announcements':  return <AdminAnnouncementsPage navigate={navigate} />;
        case 'admin-users':          return <AdminUsersPage navigate={navigate} />;
        case 'admin-audit':          return <AdminAuditPage navigate={navigate} scope="platform" />;
        case 'admin-documents':      return <AdminDocumentsPage navigate={navigate} />;
        case 'admin-disputes':       return <AdminDisputesPage navigate={navigate} />;
        case 'admin-security':       return <AdminSecurityPage navigate={navigate} />;
        case 'admin-system':         return <AdminSystemPage navigate={navigate} />;
        case 'admin-messages':       return <AdminMessagesPage navigate={navigate} />;
        default:                     return null;
      }
    })();
    return <AdminLayout navigate={navigate} currentPage={page}>{content}</AdminLayout>;
  }

  // Holder pages
  if (HOLDER_PAGES.includes(page)) {
    return (
      <HolderLayout navigate={navigate}>
        <HolderDocumentsPage navigate={navigate} />
      </HolderLayout>
    );
  }

  // Fallback â€” demo start
  return null;
}

export default function App() {
  const presenter = usePresenterMode();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'd') {
        event.preventDefault();
        togglePresenterMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <AppInner />
      {presenter && (
        <div className="fixed bottom-3 left-3 z-[60] rounded-full bg-[#082F4D]/90 text-white text-[11px] font-semibold px-3 py-1 shadow-lg pointer-events-none">
          Presenter tools on · Ctrl+Shift+D to hide
        </div>
      )}
    </>
  );
}
