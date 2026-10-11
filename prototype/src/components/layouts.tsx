import { isLive, usePlatform } from '../data/platformStore';
import React, { useState } from 'react';
import { Icon, DropdownMenu } from './ui';

// A navigation count that follows the live platform (pending approvals, applications waiting) instead of a fixed number.
const NavBadge = ({ id, fallback, tone }: { id: string; fallback?: number; tone: 'soft' | 'solid' }) => {
  const platform = usePlatform();
  const live = id === 'inst-pending'
    ? platform.credentials.filter(item => item.status === 'pending').length
    : id === 'admin-institutions'
      ? platform.institutions.filter(item => item.status === 'pending').length
      : fallback;
  if (!live) return null;
  return <span className={`text-[10px] font-bold rounded px-1.5 ${tone === 'soft' ? 'bg-amber-100 text-amber-700' : 'bg-amber-500 text-white'}`}>{live}</span>;
};

// ── DDVS Logo ─────────────────────────────────────────────────────────────────
export const DDVSLogo = ({ compact = false, white = false, tagline = true }: { compact?: boolean; white?: boolean; tagline?: boolean }) => (
  <div className="flex items-center gap-2">
    <div className={`flex items-center justify-center w-8 h-8 rounded-lg ${white ? 'bg-white/20' : 'bg-[#0A5FA3]'}`}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
        <rect x="3" y="1" width="10" height="13" rx="1.5" fill={white ? 'white' : '#EEF8FF'} />
        <path d="M5 5h6M5 7.5h6M5 10h4" stroke={white ? '#0A5FA3' : '#0A5FA3'} strokeWidth="1.2" strokeLinecap="round" />
        <circle cx="13" cy="12" r="3.5" fill={white ? '#34D399' : '#16A34A'} />
        <path d="M11.5 12l1 1 2-2" stroke="white" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
    {!compact && (
      <div className="min-w-0">
        <span className={`block font-bold text-xs leading-tight tracking-tight ${white ? 'text-white' : 'text-[#082F4D]'}`}>Digital Document Verification System (DDVS)</span>
        {tagline && <span className={`block text-[9px] leading-tight ${white ? 'text-white/70' : 'text-[#6B7A8D]'} font-medium`}>Secure Digital Credential Issuance, Verification &amp; Tamper Detection Platform</span>}
      </div>
    )}
  </div>
);

export const PrototypeHomeButton = ({ navigate, light = false }: { navigate: (p: string) => void; light?: boolean }) => (
  <button
    onClick={() => navigate('home')}
    className={`fixed top-4 left-4 z-50 flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold border shadow-sm transition-colors ${
      light ? 'border-white/20 bg-white/10 text-white hover:bg-white/20' : 'border-[#D7DEE7] bg-white text-[#0A5FA3] hover:bg-[#EEF8FF]'
    }`}
  >
    <Icon name="arrow_left" size={14} />
    Back to Home
  </button>
);

// ── Public Nav ────────────────────────────────────────────────────────────────
export const PublicNav = ({ navigate, currentPage }: { navigate: (p: string) => void; currentPage: string }) => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const platform = usePlatform();
  const publicNotice = platform.announcements.find(item => isLive(item) && item.target !== 'institutions');
  const links = [
    { id: 'verify', label: 'Verify' },
    { id: 'institutions', label: 'Institutions' },
    { id: 'how-it-works', label: 'How It Works' },
    { id: 'platform', label: 'Platform' },
    { id: 'holder-login', label: 'My Documents' },
  ];
  return (
    <nav className="sticky top-0 z-40 bg-white border-b border-[#D7DEE7] shadow-sm">
      {!bannerDismissed && publicNotice && (
        <div className="bg-[#082F4D] text-white px-6 py-1.5 flex items-center gap-3">
          <Icon name="bell" size={13} className="text-white/70 shrink-0" />
          <p className="text-xs flex-1 truncate">
            <strong>{publicNotice?.title}:</strong> {publicNotice?.message}
          </p>
          <button onClick={() => setBannerDismissed(true)} className="text-white/50 hover:text-white shrink-0">
            <Icon name="x" size={14} />
          </button>
        </div>
      )}
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center gap-4">
        <button onClick={() => navigate('home')} className="shrink-0"><DDVSLogo tagline={false} /></button>
        <div className="hidden md:flex items-center gap-1 flex-1 justify-center">
          {links.map(l => (
            <button
              key={l.id}
              onClick={() => navigate(l.id)}
              className={`px-3 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-colors
                ${currentPage === l.id ? 'text-[#0A5FA3] bg-[#EEF8FF]' : 'text-[#4A5A6D] hover:text-[#0C1B2A] hover:bg-[#F4F6F8]'}`}
            >
              {l.label}
            </button>
          ))}
        </div>
        <div className="hidden md:flex items-center gap-2 shrink-0">
          <button
            onClick={() => navigate('institution-login')}
            className="px-4 py-2 text-sm font-semibold text-[#0A5FA3] border border-[#0A5FA3]/30 hover:bg-[#EEF8FF] rounded-lg whitespace-nowrap transition-colors"
          >
            Institution Login
          </button>
          <button
            onClick={() => navigate('register-institution')}
            className="px-4 py-2 text-sm font-semibold bg-[#0A5FA3] text-white rounded-lg hover:bg-[#0B6DB7] whitespace-nowrap transition-colors"
          >
            Register Institution
          </button>
        </div>
        <button className="md:hidden ml-auto" onClick={() => setMobileOpen(!mobileOpen)}>
          <Icon name="menu" size={20} />
        </button>
      </div>
      {mobileOpen && (
        <div className="md:hidden border-t border-[#D7DEE7] px-4 py-3 flex flex-col gap-1 bg-white">
          {links.map(l => (
            <button key={l.id} onClick={() => { navigate(l.id); setMobileOpen(false); }}
              className="text-left px-3 py-2 rounded-lg text-sm font-semibold text-[#0C1B2A] hover:bg-[#F4F6F8]">{l.label}</button>
          ))}
          <button onClick={() => navigate('institution-login')} className="text-left px-3 py-2 rounded-lg text-sm font-semibold text-[#0A5FA3]">Institution Login</button>
          <button onClick={() => navigate('register-institution')} className="text-left px-3 py-2 rounded-lg text-sm font-semibold bg-[#0A5FA3] text-white mt-1">Register Institution</button>
        </div>
      )}
    </nav>
  );
};

// ── Institution Sidebar ───────────────────────────────────────────────────────
const INST_NAV = [
  { id: 'inst-overview', label: 'Overview', icon: 'chart' },
  { id: 'inst-bulk', label: 'Bulk issuance', icon: 'upload' },
  { id: 'inst-upload', label: 'Single issuance', icon: 'edit' },
  { id: 'inst-holders', label: 'Student register', icon: 'users' },
  { id: 'inst-credentials', label: 'All Credentials', icon: 'document-check' },
  { id: 'inst-pending', label: 'Pending Approvals', icon: 'clock', badge: 2 },
  { id: 'inst-verifications', label: 'Verifications', icon: 'shield-check' },
  { id: 'inst-validation', label: 'Tamper detection', icon: 'shield' },
  { id: 'inst-history', label: 'Credential history', icon: 'clipboard' },
  { id: 'inst-tracking', label: 'Tracking', icon: 'chart' },
  { id: 'inst-qr', label: 'QR Code Management', icon: 'qr' },
  { id: 'inst-signing', label: 'Signing & Keys', icon: 'key' },
  { id: 'inst-reports', label: 'Reports', icon: 'chart' },
  { id: 'inst-audit', label: 'Audit Logs', icon: 'clipboard' },
  { id: 'inst-team', label: 'Team Users', icon: 'users' },
  { id: 'inst-settings', label: 'Settings & Logo', icon: 'cog' },
  { id: 'inst-billing', label: 'Plan & Billing', icon: 'credit_card' },
  { id: 'inst-support', label: 'Support', icon: 'support' },
];

export const InstitutionLayout = ({
  children, navigate, currentPage, role = 'Admin'
}: {
  children: React.ReactNode;
  navigate: (p: string) => void;
  currentPage: string;
  role?: string;
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const visibleNav = INST_NAV.filter(item => {
    if (role === 'Registrar') return ['inst-overview', 'inst-credentials', 'inst-upload', 'inst-bulk', 'inst-holders', 'inst-verifications', 'inst-validation', 'inst-history', 'inst-tracking', 'inst-qr', 'inst-reports', 'inst-support'].includes(item.id);
    if (role === 'Auditor') return ['inst-overview', 'inst-credentials', 'inst-verifications', 'inst-validation', 'inst-history', 'inst-tracking', 'inst-qr', 'inst-signing', 'inst-reports', 'inst-audit', 'inst-support'].includes(item.id);
    return true;
  });
  return (
    <div className="flex h-screen bg-[#F4F6F8] overflow-hidden">
      {/* Sidebar */}
      <aside className={`flex flex-col bg-white border-r border-[#D7DEE7] transition-all duration-200 shrink-0 ${collapsed ? 'w-16' : 'w-60'}`}>
        {/* Logo */}
        <div className="h-16 flex items-center px-4 border-b border-[#D7DEE7] gap-3">
          {collapsed ? <DDVSLogo compact /> : <DDVSLogo />}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className={`ml-auto text-[#9BA8B5] hover:text-[#0C1B2A] transition-colors ${collapsed ? 'hidden' : ''}`}
          >
            <Icon name="menu" size={16} />
          </button>
        </div>
        {/* Institution badge */}
        {!collapsed && (
          <div className="mx-3 mt-3 px-3 py-2 rounded-lg bg-[#EEF8FF] border border-[#C0DEFF]">
            <p className="text-xs font-bold text-[#0A5FA3] truncate">Kigali Learning Institute</p>
            <p className="text-[10px] text-[#6B7A8D] mt-0.5">{role} · KLI</p>
          </div>
        )}
        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-2">
          {visibleNav.map(item => (
            <button
              key={item.id}
              onClick={() => navigate(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium mb-0.5 transition-all
                ${currentPage === item.id
                  ? 'bg-[#EEF8FF] text-[#0A5FA3] font-semibold'
                  : 'text-[#6B7A8D] hover:text-[#0C1B2A] hover:bg-[#F4F6F8]'
                } ${collapsed ? 'justify-center' : ''}`}
            >
              <Icon name={item.icon} size={17} className="shrink-0" />
              {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
              {!collapsed && <NavBadge id={item.id} fallback={item.badge} tone="soft" />}
            </button>
          ))}
        </nav>
        {/* Footer */}
        <div className="border-t border-[#D7DEE7] p-3">
          <button
            onClick={() => navigate('home')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#6B7A8D] hover:text-[#0A5FA3] hover:bg-[#EEF8FF] transition-all ${collapsed ? 'justify-center' : ''}`}
          >
            <Icon name="arrow_left" size={16} />
            {!collapsed && 'Back to Home'}
          </button>
          <button
            onClick={() => navigate('home')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-[#6B7A8D] hover:text-red-600 hover:bg-red-50 transition-all ${collapsed ? 'justify-center' : ''}`}
          >
            <Icon name="logout" size={16} />
            {!collapsed && 'Sign Out'}
          </button>
        </div>
      </aside>
      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="h-16 bg-white border-b border-[#D7DEE7] flex items-center px-6 gap-4 shrink-0">
          {collapsed && (
            <button onClick={() => setCollapsed(false)} className="text-[#6B7A8D] hover:text-[#0C1B2A]">
              <Icon name="menu" size={18} />
            </button>
          )}
          <div className="flex-1" />
          <button onClick={() => navigate('inst-support')} title="Open support and notifications" className="relative text-[#6B7A8D] hover:text-[#0C1B2A] p-1.5 rounded-lg hover:bg-[#F4F6F8]">
            <Icon name="bell" size={18} />
            <span className="absolute top-1 right-1 w-2 h-2 bg-amber-500 rounded-full" />
          </button>
          <DropdownMenu
            trigger={
              <button className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl hover:bg-[#F4F6F8] transition-colors">
                <div className="w-7 h-7 rounded-full bg-[#0A5FA3] flex items-center justify-center text-white text-xs font-bold">JH</div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-semibold text-[#0C1B2A] leading-none">Dr. Jean-Paul</p>
                  <p className="text-[10px] text-[#6B7A8D] mt-0.5">{role}</p>
                </div>
                <Icon name="chevron_down" size={13} className="text-[#9BA8B5]" />
              </button>
            }
            items={[
              { label: 'Change Password', icon: 'lock', onClick: () => navigate('inst-settings') },
              { label: 'Sign Out', icon: 'logout', onClick: () => navigate('home'), danger: true },
            ]}
          />
        </header>
        {/* Content */}
        <main className="flex-1 overflow-y-auto p-6 sm:p-8">
          {children}
        </main>
      </div>
    </div>
  );
};

// ── Admin Sidebar ─────────────────────────────────────────────────────────────
const ADMIN_NAV = [
  {
    group: 'Workspace',
    items: [
      { id: 'admin-overview', label: 'Overview', icon: 'chart' },
      { id: 'admin-audit', label: 'Audit Logs', icon: 'clipboard' },
      { id: 'admin-security', label: 'Security & MFA', icon: 'shield' },
      { id: 'admin-system', label: 'System Configuration', icon: 'cog' },
    ],
  },
  {
    group: 'Institutions',
    items: [
      { id: 'admin-institutions', label: 'Institutions', icon: 'building' },
      { id: 'admin-documents', label: 'Global Documents', icon: 'document-check' },
      { id: 'admin-disputes', label: 'Disputes', icon: 'dispute', badge: 1 },
    ],
  },
  {
    group: 'Operations',
    items: [
      { id: 'admin-users', label: 'All Users', icon: 'users' },
      { id: 'admin-payments', label: 'Payments & Trials', icon: 'credit_card', badge: 1 },
      { id: 'admin-announcements', label: 'Announcements', icon: 'bell' },
      { id: 'admin-messages', label: 'Messages', icon: 'mail', badge: 2 },
    ],
  },
];

export const AdminLayout = ({
  children, navigate, currentPage
}: {
  children: React.ReactNode;
  navigate: (p: string) => void;
  currentPage: string;
}) => {
  return (
    <div className="flex h-screen bg-[#F4F6F8] overflow-hidden">
      {/* Sidebar */}
      <aside className="flex flex-col bg-[#082F4D] w-60 shrink-0">
        {/* Logo */}
        <div className="h-16 flex items-center px-5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <DDVSLogo compact white />
            <span className="font-bold text-white text-lg tracking-wide">DDVS</span>
          </div>
          <span className="ml-auto text-[10px] font-bold bg-white/20 text-white px-2 py-0.5 rounded">ADMIN</span>
        </div>
        {/* User */}
        <div className="px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-full bg-[#0A5FA3] flex items-center justify-center text-white text-xs font-bold shrink-0">SA</div>
            <div>
              <p className="text-xs font-semibold text-white leading-none">System Admin</p>
              <p className="text-[10px] text-white/50 mt-0.5">admin@ddvs.example.test</p>
            </div>
          </div>
        </div>
        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3 px-3">
          {ADMIN_NAV.map(group => (
            <div key={group.group} className="mb-4">
              <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-widest text-white/40">{group.group}</p>
              {group.items.map(item => (
                <button
                  key={item.id}
                  onClick={() => navigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium mb-0.5 transition-all
                    ${currentPage === item.id
                      ? 'bg-white/15 text-white font-semibold'
                      : 'text-white/60 hover:text-white hover:bg-white/10'
                    }`}
                >
                  <Icon name={item.icon} size={16} className="shrink-0" />
                  <span className="flex-1 text-left">{item.label}</span>
                  <NavBadge id={item.id} fallback={item.badge} tone="solid" />
                </button>
              ))}
            </div>
          ))}
        </nav>
        {/* Footer */}
        <div className="border-t border-white/10 p-3">
          <button
            onClick={() => navigate('home')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-white/60 hover:text-white hover:bg-white/10 transition-all"
          >
            <Icon name="arrow_left" size={16} />
            Back to Home
          </button>
          <button
            onClick={() => navigate('home')}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-white/50 hover:text-white hover:bg-white/10 transition-all"
          >
            <Icon name="logout" size={16} />
            Sign Out
          </button>
        </div>
      </aside>
      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 bg-white border-b border-[#D7DEE7] flex items-center px-6 gap-4 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold bg-[#082F4D] text-white px-2 py-0.5 rounded">Platform Administration</span>
          </div>
          <div className="flex-1" />
          <button onClick={() => navigate('admin-announcements')} title="Open announcements" className="text-[#6B7A8D] hover:text-[#0C1B2A] p-1.5 rounded-lg hover:bg-[#F4F6F8]">
            <Icon name="bell" size={18} />
          </button>
          <DropdownMenu
            trigger={
              <button className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl hover:bg-[#F4F6F8] transition-colors">
                <div className="w-7 h-7 rounded-full bg-[#082F4D] flex items-center justify-center text-white text-xs font-bold">SA</div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-semibold text-[#0C1B2A] leading-none">System Admin</p>
                  <p className="text-[10px] text-[#6B7A8D] mt-0.5">Platform Administrator</p>
                </div>
                <Icon name="chevron_down" size={13} className="text-[#9BA8B5]" />
              </button>
            }
            items={[
              { label: 'Security Settings', icon: 'shield', onClick: () => navigate('admin-security') },
              { label: 'Sign Out', icon: 'logout', onClick: () => navigate('home'), danger: true },
            ]}
          />
        </header>
        <main className="flex-1 overflow-y-auto p-6 sm:p-8">
          {children}
        </main>
      </div>
    </div>
  );
};

// ── Holder Layout ─────────────────────────────────────────────────────────────
export const HolderLayout = ({
  children, navigate
}: {
  children: React.ReactNode;
  navigate: (p: string) => void;
}) => (
  <div className="min-h-screen bg-[#F4F6F8]">
    <header className="bg-white border-b border-[#D7DEE7] sticky top-0 z-40">
      <div className="max-w-3xl mx-auto px-6 h-14 flex items-center gap-4">
        <DDVSLogo />
        <div className="flex-1" />
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-[#0A5FA3] flex items-center justify-center text-white text-xs font-bold">AM</div>
          <span className="text-sm font-semibold text-[#0C1B2A] hidden sm:block">Aline Mukamana</span>
        </div>
        <button
          onClick={() => navigate('home')}
          className="flex items-center gap-1.5 text-sm text-[#6B7A8D] hover:text-red-600 transition-colors"
        >
          <Icon name="logout" size={15} />
          <span className="hidden sm:block">Back to Home</span>
        </button>
      </div>
    </header>
    <main className="max-w-3xl mx-auto px-6 py-8">{children}</main>
  </div>
);
