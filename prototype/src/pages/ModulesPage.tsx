import React from 'react';
import { Card, Icon } from '../components/ui';
import { resetPrototype } from '../data/platformStore';
import { usePresenterMode } from '../data/presenter';

type Capability = { name: string; text: string; icon: string; page: string; who: string };

const GROUPS: { title: string; blurb: string; items: Capability[] }[] = [
  {
    title: 'People and institutions',
    blurb: 'Who may use the platform, and which institutions are trusted to issue.',
    items: [
      { name: 'User & Access Management', text: 'Sign-in, roles, a permission matrix, live sessions and a full access history.', icon: 'users', page: 'inst-team', who: 'Institution' },
      { name: 'Institution Management', text: 'Apply, review evidence, approve, suspend and archive institutions.', icon: 'building', page: 'admin-institutions', who: 'Platform administrator' },
    ],
  },
  {
    title: 'Issue and protect',
    blurb: 'From a prepared certificate to a signed, QR-stamped credential.',
    items: [
      { name: 'Credential Management', text: 'Credential types, the full register with search, status and detail.', icon: 'document', page: 'inst-credentials', who: 'Institution' },
      { name: 'Digital Document Issuance', text: 'Upload a whole class, match people, place the QR and generate everything in one go.', icon: 'upload', page: 'inst-bulk', who: 'Institution' },
      { name: 'Cryptographic Signing', text: 'Every credential is signed with the institution key; keys can be rotated safely.', icon: 'key', page: 'inst-signing', who: 'Institution' },
      { name: 'Unique QR Code', text: 'One QR code per credential: generate, preview, download, regenerate, follow.', icon: 'qr', page: 'inst-qr', who: 'Institution' },
    ],
  },
  {
    title: 'Verify and detect',
    blurb: 'Anyone can check a document; any change after issuing is caught.',
    items: [
      { name: 'Document Verification', text: 'Type the ID, upload the file or scan the QR: authentic, revoked, replaced or tampered.', icon: 'shield-check', page: 'verify', who: 'Public' },
      { name: 'Validation & Tamper Detection', text: 'Re-check every credential against its signature and fingerprint; alerts and recovery.', icon: 'alert', page: 'inst-validation', who: 'Institution' },
      { name: 'Credential History', text: 'The full life of each credential: issued, verified, revoked, replaced.', icon: 'clock', page: 'inst-history', who: 'Institution' },
      { name: 'Tracking', text: 'Follow every credential from submission to its first public check.', icon: 'list', page: 'inst-tracking', who: 'Institution' },
    ],
  },
  {
    title: 'Insight and control',
    blurb: 'What management needs to see, and what the platform needs to stay safe.',
    items: [
      { name: 'Dashboard', text: 'What needs attention today, usage against the plan, trends and results.', icon: 'chart', page: 'inst-overview', who: 'Institution' },
      { name: 'Reporting', text: 'Issuance, verification and audit reports for any period, exportable.', icon: 'clipboard', page: 'inst-reports', who: 'Institution' },
      { name: 'Audit & Traceability', text: 'A tamper-evident record of who did what, on which credential, and when.', icon: 'eye', page: 'inst-audit', who: 'Institution and platform' },
      { name: 'System Administration', text: 'Health, backups, maintenance mode, API keys and the security policy.', icon: 'cog', page: 'admin-system', who: 'Platform administrator' },
    ],
  },
];

const FLOW = ['Institution', 'Digital credential', 'Signature', 'QR code', 'Verification', 'Tamper check', 'Result', 'Audit record'];

const WALKTHROUGH: { label: string; text: string; page: string }[] = [
  { label: 'An institution applies', text: 'Three short steps, with the accreditation evidence.', page: 'register-institution' },
  { label: 'The platform reviews it', text: 'Evidence, checklist, approve or reject.', page: 'admin-institutions' },
  { label: 'Issue a class at once', text: 'Upload, match, choose the QR corner, generate, print.', page: 'inst-bulk' },
  { label: 'Check a certificate', text: 'By ID, file or QR, as an employer would.', page: 'verify' },
  { label: 'Catch an altered copy', text: 'Upload the edited file and see it flagged.', page: 'verify' },
  { label: 'Revoke and watch it spread', text: 'The public result changes instantly.', page: 'inst-credentials' },
  { label: 'Follow it in the audit trail', text: 'Every step is chained and checkable.', page: 'inst-audit' },
];

export default function ModulesPage({ navigate }: { navigate: (page: string) => void }) {
  const presenter = usePresenterMode();
  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <p className="text-[11px] font-bold uppercase tracking-wider text-[#0A5FA3] mb-1">Digital Document Verification System</p>
      <h1 className="text-2xl font-bold text-[#082F4D]">One platform, from issuing to proof</h1>
      <p className="text-sm text-[#6B7A8D] mt-1 mb-6 max-w-3xl">Institutions issue signed, QR-stamped credentials. Anyone can verify them in seconds. Anything altered afterwards is caught, and every action leaves a record that cannot be quietly changed. Each area opens its working screen, and what you do in one place shows up in the others.</p>

      <Card className="p-4 mb-8">
        <p className="text-xs font-bold text-[#082F4D] mb-3">How a document travels</p>
        <div className="flex flex-wrap items-center gap-2">
          {FLOW.map((step, index) => (
            <React.Fragment key={step}>
              <span className="text-xs font-semibold text-[#0A5FA3] bg-[#EEF8FF] border border-[#C0DEFF] rounded-lg px-2.5 py-1.5">{step}</span>
              {index < FLOW.length - 1 && <Icon name="arrow_right" size={14} className="text-[#9BA8B5]" />}
            </React.Fragment>
          ))}
        </div>
      </Card>

      <div className="space-y-8">
        {GROUPS.map(group => (
          <section key={group.title} aria-labelledby={group.title}>
            <h2 id={group.title} className="text-sm font-bold text-[#082F4D]">{group.title}</h2>
            <p className="text-xs text-[#6B7A8D] mb-3">{group.blurb}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {group.items.map(item => (
                <button key={item.name} onClick={() => navigate(item.page)} className="text-left bg-white border border-[#D7DEE7] rounded-xl p-4 hover:border-[#0A5FA3] hover:bg-[#F8FBFF] transition-colors">
                  <div className="flex items-start gap-3">
                    <span className="w-9 h-9 rounded-lg bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center shrink-0"><Icon name={item.icon} size={18} /></span>
                    <div className="flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-bold text-[#082F4D]">{item.name}</h3>
                        <span className="text-[10px] font-bold uppercase tracking-wide text-[#6B7A8D] shrink-0">{item.who}</span>
                      </div>
                      <p className="text-xs text-[#6B7A8D] mt-1">{item.text}</p>
                      <span className="inline-block mt-2 text-xs font-semibold text-[#0A5FA3]">Open →</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {presenter && <section className="mt-10">
        <h2 className="text-sm font-bold text-[#082F4D]">Presenter walkthrough</h2>
        <p className="text-xs text-[#6B7A8D] mb-3">Follow one document through the whole system. Each step opens the real screen.</p>
        <ol className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {WALKTHROUGH.map((step, index) => (
            <li key={step.label}>
              <button onClick={() => navigate(step.page)} className="w-full text-left bg-white border border-[#D7DEE7] rounded-xl p-3 flex items-start gap-3 hover:border-[#0A5FA3]">
                <span className="w-6 h-6 rounded-full bg-[#0A5FA3] text-white text-xs font-bold flex items-center justify-center shrink-0">{index + 1}</span>
                <span><span className="block text-sm font-semibold text-[#082F4D]">{step.label}</span><span className="block text-xs text-[#6B7A8D]">{step.text}</span></span>
              </button>
            </li>
          ))}
        </ol>
      </section>}

      {presenter && <div className="mt-10 border-t border-[#D7DEE7] pt-4 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-[#9BA8B5]">Prototype note: everything you do is kept for this browser tab only, and nothing leaves your computer.</p>
        <button onClick={() => { resetPrototype(); window.location.reload(); }} className="text-xs font-semibold text-[#6B7A8D] hover:text-red-600 underline">Reset to the starting state</button>
      </div>}
    </div>
  );
}
