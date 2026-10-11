import React, { useState, useRef, useEffect, useId } from 'react';
import { qrCells } from '../lib/qrCells';

export const downloadTextFile = (filename: string, content: string, type = 'text/plain;charset=utf-8') => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

export const sharePrototype = async (title: string, text: string) => {
  const url = window.location.href;
  if (navigator.share) {
    await navigator.share({ title, text, url });
    return 'shared';
  }
  await navigator.clipboard.writeText(`${text} ${url}`);
  return 'copied';
};

export const CredentialQr = ({ value, size = 120 }: { value: string; size?: number }) => {
  const cells = qrCells(value);
  return (
    <div
      role="img"
      aria-label={`Unique QR verification reference for ${value}`}
      className="grid grid-cols-11 gap-px bg-white border-4 border-white shadow-sm"
      style={{ width: size, height: size }}
    >
      {cells.map((filled, index) => <span key={index} className={filled ? 'bg-[#082F4D]' : 'bg-white'} />)}
    </div>
  );
};

// ── Icons ────────────────────────────────────────────────────────────────────
export const Icon = ({ name, size = 16, className = '' }: { name: string; size?: number; className?: string }) => {
  const icons: Record<string, string> = {
    check: 'M5 13l4 4L19 7',
    'check-circle': 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
    x: 'M6 18L18 6M6 6l12 12',
    'x-circle': 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
    alert: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
    info: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
    clock: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
    document: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
    'document-check': 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
    shield: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
    'shield-check': 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
    upload: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12',
    download: 'M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4',
    search: 'M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z',
    filter: 'M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z',
    users: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z',
    user: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z',
    building: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4',
    chart: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
    cog: 'M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z M15 12a3 3 0 11-6 0 3 3 0 016 0z',
    bell: 'M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9',
    logout: 'M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1',
    eye: 'M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z',
    'eye-off': 'M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21',
    qr: 'M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h4.01M16 20h4M4 12h4m12 0h.01M5 8h2a1 1 0 001-1V5a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1zm12 0h2a1 1 0 001-1V5a1 1 0 00-1-1h-2a1 1 0 00-1 1v2a1 1 0 001 1zM5 20h2a1 1 0 001-1v-2a1 1 0 00-1-1H5a1 1 0 00-1 1v2a1 1 0 001 1z',
    printer: 'M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z',
    share: 'M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z',
    clipboard: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
    arrow_left: 'M10 19l-7-7m0 0l7-7m-7 7h18',
    arrow_right: 'M14 5l7 7m0 0l-7 7m7-7H3',
    chevron_down: 'M19 9l-7 7-7-7',
    chevron_right: 'M9 5l7 7-7 7',
    plus: 'M12 4v16m8-8H4',
    edit: 'M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z',
    trash: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
    mail: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
    lock: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z',
    key: 'M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z',
    menu: 'M4 6h16M4 12h16M4 18h16',
    dots_v: 'M12 5v.01M12 12v.01M12 19v.01M12 6a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2zm0 7a1 1 0 110-2 1 1 0 010 2z',
    credit_card: 'M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z',
    refresh: 'M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15',
    link: 'M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1',
    support: 'M18.364 5.636l-3.536 3.536m0 5.656l3.536 3.536M9.172 9.172L5.636 5.636m3.536 9.192l-3.536 3.536M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-5 0a4 4 0 11-8 0 4 4 0 018 0z',
    dispute: 'M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z',
    external: 'M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14',
    list: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01',
  };
  const d = icons[name] || icons['document'];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {d.split(' M').map((path, i) => <path key={i} d={i === 0 ? path : 'M' + path} />)}
    </svg>
  );
};

// ── Status Badge ──────────────────────────────────────────────────────────────
export const StatusBadge = ({ status }: { status: string }) => {
  const map: Record<string, { label: string; color: string; icon: string }> = {
    verified:   { label: 'Verified',   color: 'bg-green-50 text-green-700 border border-green-200',  icon: 'check-circle' },
    approved:   { label: 'Approved',   color: 'bg-green-50 text-green-700 border border-green-200',  icon: 'check-circle' },
    active:     { label: 'Active',     color: 'bg-green-50 text-green-700 border border-green-200',  icon: 'check-circle' },
    pending:    { label: 'Pending',    color: 'bg-amber-50 text-amber-700 border border-amber-200',  icon: 'clock' },
    revoked:    { label: 'Revoked',    color: 'bg-red-50 text-red-700 border border-red-200',        icon: 'x-circle' },
    rejected:   { label: 'Rejected',   color: 'bg-red-50 text-red-700 border border-red-200',        icon: 'x-circle' },
    suspended:  { label: 'Suspended',  color: 'bg-red-50 text-red-700 border border-red-200',        icon: 'x-circle' },
    superseded: { label: 'Replaced',   color: 'bg-blue-50 text-blue-700 border border-blue-200',     icon: 'refresh' },
    expired:    { label: 'Expired',    color: 'bg-gray-100 text-gray-600 border border-gray-200',    icon: 'clock' },
    tampered:   { label: 'Tampered',   color: 'bg-red-50 text-red-700 border border-red-200',        icon: 'alert' },
    disputed:   { label: 'Disputed',   color: 'bg-orange-50 text-orange-700 border border-orange-200', icon: 'alert' },
    confirmed:  { label: 'Confirmed',  color: 'bg-green-50 text-green-700 border border-green-200',  icon: 'check-circle' },
    published:  { label: 'Published',  color: 'bg-blue-50 text-blue-700 border border-blue-200',     icon: 'check-circle' },
    withdrawn:  { label: 'Withdrawn',  color: 'bg-gray-100 text-gray-600 border border-gray-200',    icon: 'x-circle' },
    'not found': { label: 'Not Found', color: 'bg-gray-100 text-gray-600 border border-gray-200',    icon: 'x-circle' },
  };
  const cfg = map[status?.toLowerCase()] ?? { label: status, color: 'bg-gray-100 text-gray-600 border border-gray-200', icon: 'info' };
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-semibold ${cfg.color}`}>
      <Icon name={cfg.icon} size={11} />
      {cfg.label}
    </span>
  );
};

// ── Button ────────────────────────────────────────────────────────────────────
type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
export const Button = ({
  children, variant = 'primary', size = 'md', onClick, disabled, loading, className = '', type = 'button', icon
}: {
  children: React.ReactNode; variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg';
  onClick?: () => void; disabled?: boolean; loading?: boolean; className?: string; type?: 'button' | 'submit';
  icon?: string;
}) => {
  const base = 'inline-flex items-center justify-center gap-2 font-semibold rounded-lg transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 cursor-pointer select-none';
  const sizes = { sm: 'px-3 py-1.5 text-sm', md: 'px-4 py-2 text-sm', lg: 'px-6 py-2.5 text-base' };
  const variants: Record<ButtonVariant, string> = {
    primary:   'bg-[#0A5FA3] text-white hover:bg-[#0B6DB7] active:bg-[#084D85] focus-visible:outline-[#0A5FA3] disabled:opacity-50',
    secondary: 'bg-[#EEF8FF] text-[#0A5FA3] hover:bg-[#D8EFFF] active:bg-[#C0E4FF] border border-[#C0DEFF]',
    danger:    'bg-red-600 text-white hover:bg-red-700 active:bg-red-800 focus-visible:outline-red-600 disabled:opacity-50',
    ghost:     'text-[#0C1B2A] hover:bg-[#F4F6F8] active:bg-[#E8EDF3]',
    outline:   'border border-[#D7DEE7] text-[#0C1B2A] hover:bg-[#F4F6F8] bg-white',
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={`${base} ${sizes[size]} ${variants[variant]} ${(disabled || loading) ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    >
      {loading && <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />}
      {icon && !loading && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
};

// ── Input ─────────────────────────────────────────────────────────────────────
export const Input = ({
  label, type = 'text', value, onChange, placeholder, error, hint, required, icon, rightAction
}: {
  label?: string; type?: string; value: string; onChange: (v: string) => void;
  placeholder?: string; error?: string; hint?: string; required?: boolean; icon?: string;
  rightAction?: React.ReactNode;
}) => {
  const [showPwd, setShowPwd] = useState(false);
  const fieldId = useId();
  const inputType = type === 'password' ? (showPwd ? 'text' : 'password') : type;
  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={fieldId} className="text-sm font-semibold text-[#0C1B2A]">
          {label}{required && <span className="text-red-500 ml-0.5">*</span>}
        </label>
      )}
      <div className="relative">
        {icon && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7A8D]"><Icon name={icon} size={16} /></span>}
        <input
          id={fieldId}
          aria-invalid={error ? true : undefined}
          required={required}
          type={inputType}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full px-3 py-2 text-sm rounded-lg border bg-white text-[#0C1B2A] placeholder-[#9BA8B5]
            focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 focus:border-[#0A5FA3] transition-all
            ${icon ? 'pl-9' : ''} ${type === 'password' ? 'pr-10' : ''} ${rightAction ? 'pr-24' : ''}
            ${error ? 'border-red-400 bg-red-50/30' : 'border-[#D7DEE7]'}`}
        />
        {type === 'password' && (
          <button
            type="button"
            onClick={() => setShowPwd(!showPwd)}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B7A8D] hover:text-[#0C1B2A]"
          >
            <Icon name={showPwd ? 'eye-off' : 'eye'} size={16} />
          </button>
        )}
        {rightAction && <div className="absolute right-2 top-1/2 -translate-y-1/2">{rightAction}</div>}
      </div>
      {error && <p className="text-xs text-red-600 flex items-center gap-1"><Icon name="x-circle" size={12} />{error}</p>}
      {hint && !error && <p className="text-xs text-[#6B7A8D]">{hint}</p>}
    </div>
  );
};

// ── Select ────────────────────────────────────────────────────────────────────
export const Select = ({ label, value, onChange, options, required }: {
  label?: string; value: string; onChange: (v: string) => void;
  options: { value: string; label: string }[]; required?: boolean;
}) => {
  const fieldId = useId();
  return (
  <div className="flex flex-col gap-1">
    {label && <label htmlFor={fieldId} className="text-sm font-semibold text-[#0C1B2A]">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</label>}
    <select
      id={fieldId}
      value={value}
      onChange={e => onChange(e.target.value)}
      className="w-full px-3 py-2 text-sm rounded-lg border border-[#D7DEE7] bg-white text-[#0C1B2A]
        focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 focus:border-[#0A5FA3] transition-all"
    >
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
  );
};

// ── Card ──────────────────────────────────────────────────────────────────────
export const Card = ({ children, className = '', onClick, hover = false }: {
  children: React.ReactNode; className?: string; onClick?: () => void; hover?: boolean;
}) => (
  <div
    onClick={onClick}
    className={`bg-white border border-[#D7DEE7] rounded-xl ${hover ? 'hover:border-[#0A5FA3]/40 hover:shadow-sm cursor-pointer transition-all' : ''} ${className}`}
  >
    {children}
  </div>
);

// ── Metric Card ───────────────────────────────────────────────────────────────
export const MetricCard = ({ label, value, sub, icon, color = 'blue', onClick }: {
  label: string; value: string | number; sub?: string; icon: string; color?: string; onClick?: () => void;
}) => {
  const colors: Record<string, string> = {
    blue:   'bg-[#EEF8FF] text-[#0A5FA3]',
    green:  'bg-green-50 text-green-600',
    amber:  'bg-amber-50 text-amber-600',
    red:    'bg-red-50 text-red-600',
    gray:   'bg-gray-100 text-gray-500',
  };
  return (
    <Card onClick={onClick} hover={!!onClick} className="p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#6B7A8D] mb-1">{label}</p>
          <p className="text-2xl font-bold text-[#082F4D]">{value}</p>
          {sub && <p className="text-xs text-[#6B7A8D] mt-0.5">{sub}</p>}
        </div>
        <span className={`p-2.5 rounded-lg ${colors[color]}`}>
          <Icon name={icon} size={20} />
        </span>
      </div>
    </Card>
  );
};

// ── Modal ─────────────────────────────────────────────────────────────────────
export const Modal = ({ title, children, onClose, actions, size = 'md' }: {
  title: string; children: React.ReactNode; onClose: () => void;
  actions?: React.ReactNode; size?: 'sm' | 'md' | 'lg';
}) => {
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />
      <div className={`relative bg-white rounded-2xl shadow-2xl w-full mx-4 animate-fadeIn ${widths[size]}`}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#D7DEE7]">
          <h2 className="text-base font-bold text-[#082F4D]">{title}</h2>
          <button onClick={onClose} className="text-[#6B7A8D] hover:text-[#0C1B2A] p-1 rounded-lg hover:bg-[#F4F6F8]">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="px-6 py-4">{children}</div>
        {actions && <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#D7DEE7]">{actions}</div>}
      </div>
    </div>
  );
};

// ── Alert Banner ──────────────────────────────────────────────────────────────
export const Alert = ({ type, message, onClose }: { type: 'success' | 'warning' | 'error' | 'info'; message: string; onClose?: () => void }) => {
  const styles = {
    success: 'bg-green-50 border-green-200 text-green-800',
    warning: 'bg-amber-50 border-amber-200 text-amber-800',
    error:   'bg-red-50 border-red-200 text-red-800',
    info:    'bg-[#EEF8FF] border-blue-200 text-blue-800',
  };
  const icons = { success: 'check-circle', warning: 'alert', error: 'x-circle', info: 'info' };
  return (
    <div className={`flex items-start gap-3 p-3 rounded-lg border text-sm ${styles[type]}`}>
      <Icon name={icons[type]} size={16} className="mt-0.5 shrink-0" />
      <p className="flex-1">{message}</p>
      {onClose && <button onClick={onClose} className="shrink-0 hover:opacity-70"><Icon name="x" size={14} /></button>}
    </div>
  );
};

// ── Tabs ──────────────────────────────────────────────────────────────────────
export const Tabs = ({ tabs, active, onChange }: {
  tabs: { id: string; label: string; count?: number }[];
  active: string; onChange: (id: string) => void;
}) => (
  <div className="flex gap-1 border-b border-[#D7DEE7]">
    {tabs.map(tab => (
      <button
        key={tab.id}
        onClick={() => onChange(tab.id)}
        className={`px-4 py-2.5 text-sm font-semibold transition-all border-b-2 -mb-px
          ${active === tab.id
            ? 'border-[#0A5FA3] text-[#0A5FA3]'
            : 'border-transparent text-[#6B7A8D] hover:text-[#0C1B2A] hover:border-[#D7DEE7]'
          }`}
      >
        {tab.label}
        {tab.count !== undefined && (
          <span className={`ml-1.5 px-1.5 py-0.5 rounded text-xs ${active === tab.id ? 'bg-[#EEF8FF] text-[#0A5FA3]' : 'bg-[#F4F6F8] text-[#6B7A8D]'}`}>
            {tab.count}
          </span>
        )}
      </button>
    ))}
  </div>
);

// ── Search Bar ────────────────────────────────────────────────────────────────
export const SearchBar = ({ value, onChange, placeholder = 'Search…' }: {
  value: string; onChange: (v: string) => void; placeholder?: string;
}) => (
  <div className="relative">
    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9BA8B5]"><Icon name="search" size={15} /></span>
    <input
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className="pl-9 pr-4 py-2 text-sm border border-[#D7DEE7] rounded-lg bg-white w-64
        focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 focus:border-[#0A5FA3] transition-all"
    />
  </div>
);

// ── Empty State ───────────────────────────────────────────────────────────────
export const EmptyState = ({ icon, title, description, action }: {
  icon: string; title: string; description?: string; action?: React.ReactNode;
}) => (
  <div className="flex flex-col items-center justify-center py-16 text-center">
    <span className="text-[#D7DEE7] mb-4"><Icon name={icon} size={48} /></span>
    <h3 className="text-base font-semibold text-[#082F4D] mb-1">{title}</h3>
    {description && <p className="text-sm text-[#6B7A8D] max-w-sm mb-4">{description}</p>}
    {action}
  </div>
);

// ── Stepper ───────────────────────────────────────────────────────────────────
export const Stepper = ({ steps, current }: { steps: string[]; current: number }) => (
  <div className="flex items-center gap-0">
    {steps.map((step, i) => (
      <React.Fragment key={i}>
        <div className="flex items-center gap-2">
          <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-all
            ${i < current ? 'bg-[#0A5FA3] text-white' : i === current ? 'bg-[#0A5FA3] text-white ring-4 ring-[#0A5FA3]/20' : 'bg-[#F4F6F8] text-[#9BA8B5] border border-[#D7DEE7]'}`}>
            {i < current ? <Icon name="check" size={13} /> : i + 1}
          </div>
          <span className={`text-sm font-medium hidden sm:block ${i === current ? 'text-[#0A5FA3]' : i < current ? 'text-[#0C1B2A]' : 'text-[#9BA8B5]'}`}>
            {step}
          </span>
        </div>
        {i < steps.length - 1 && (
          <div className={`flex-1 h-0.5 mx-3 min-w-8 ${i < current ? 'bg-[#0A5FA3]' : 'bg-[#D7DEE7]'}`} />
        )}
      </React.Fragment>
    ))}
  </div>
);

// ── Toast ─────────────────────────────────────────────────────────────────────
export const Toast = ({ message, type, onClose }: { message: string; type: 'success' | 'error' | 'info'; onClose: () => void }) => {
  useEffect(() => { const t = setTimeout(onClose, 4000); return () => clearTimeout(t); }, []);
  const styles = {
    success: 'bg-[#082F4D] text-white',
    error: 'bg-red-700 text-white',
    info: 'bg-[#082F4D] text-white',
  };
  return (
    <div className={`fixed bottom-6 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl text-sm font-medium animate-fadeIn ${styles[type]}`}>
      <Icon name={type === 'success' ? 'check-circle' : type === 'error' ? 'x-circle' : 'info'} size={16} />
      {message}
      <button onClick={onClose} className="ml-2 opacity-70 hover:opacity-100"><Icon name="x" size={14} /></button>
    </div>
  );
};

// ── Breadcrumbs ───────────────────────────────────────────────────────────────
export const Breadcrumbs = ({ items }: { items: { label: string; onClick?: () => void }[] }) => (
  <nav className="flex items-center gap-1.5 text-xs text-[#6B7A8D] mb-5">
    {items.map((item, i) => (
      <React.Fragment key={i}>
        {i > 0 && <Icon name="chevron_right" size={12} />}
        {item.onClick
          ? <button onClick={item.onClick} className="hover:text-[#0A5FA3] font-medium transition-colors">{item.label}</button>
          : <span className={i === items.length - 1 ? 'text-[#0C1B2A] font-semibold' : ''}>{item.label}</span>
        }
      </React.Fragment>
    ))}
  </nav>
);

// ── Page Header ───────────────────────────────────────────────────────────────
export const PageHeader = ({ title, description, action, breadcrumbs, eyebrow }: {
  title: string; description?: string; action?: React.ReactNode; eyebrow?: string;
  breadcrumbs?: { label: string; onClick?: () => void }[];
}) => (
  <div className="mb-6">
    {breadcrumbs && <Breadcrumbs items={breadcrumbs} />}
    <div className="flex items-start justify-between gap-4">
      <div>
        {eyebrow && <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A5FA3] mb-1">{eyebrow}</p>}
        <h1 className="text-xl font-bold text-[#082F4D]">{title}</h1>
        {description && <p className="text-sm text-[#6B7A8D] mt-0.5">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  </div>
);

// ── DropdownMenu ──────────────────────────────────────────────────────────────
export const DropdownMenu = ({ trigger, items }: {
  trigger: React.ReactNode;
  items: { label: string; icon?: string; onClick: () => void; danger?: boolean }[];
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  return (
    <div className="relative" ref={ref}>
      <div onClick={() => setOpen(!open)}>{trigger}</div>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 bg-white border border-[#D7DEE7] rounded-xl shadow-xl py-1 min-w-40 animate-fadeIn">
          {items.map((item, i) => (
            <button
              key={i}
              onClick={() => { item.onClick(); setOpen(false); }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm transition-colors
                ${item.danger ? 'text-red-600 hover:bg-red-50' : 'text-[#0C1B2A] hover:bg-[#F4F6F8]'}`}
            >
              {item.icon && <Icon name={item.icon} size={14} />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
