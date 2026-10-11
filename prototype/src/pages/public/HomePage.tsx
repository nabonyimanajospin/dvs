import React, { useState, useEffect } from 'react';
import { Button, Icon, Card } from '../../components/ui';

const STATS = [
  { value: '12', label: 'Approved Institutions' },
  { value: '3,400+', label: 'Credentials Secured' },
  { value: '8,200+', label: 'Verifications Performed' },
];

const CREDENTIAL_TYPES = [
  { icon: 'document-check', label: 'Academic Transcripts' },
  { icon: 'shield-check', label: 'Degree Certificates' },
  { icon: 'document', label: 'Course Certificates' },
  { icon: 'clipboard', label: 'Short-Course Completions' },
  { icon: 'users', label: 'Professional Qualifications' },
  { icon: 'key', label: 'Training Records' },
];

const PREVIEW_INSTITUTIONS = [
  { name: 'Kigali Learning Institute', code: 'KLI', type: 'Private College', since: '2025' },
  { name: 'Rwanda Polytechnic University', code: 'RPU', type: 'University', since: '2025' },
];

// Animated verification demo widget
const DEMO_PHASES = [
  { id: 'type', label: 'Enter document ID', duration: 2000 },
  { id: 'verify', label: 'Verifying…', duration: 1000 },
  { id: 'result', label: 'Verified', duration: 2000 },
  { id: 'upload', label: 'Upload PDF to verify', duration: 1500 },
  { id: 'scan', label: 'Checking integrity…', duration: 1000 },
  { id: 'result2', label: 'Verified', duration: 2000 },
];

function VerifyDemoWidget() {
  const [phase, setPhase] = useState(0);
  const [typed, setTyped] = useState('');
  const docId = 'KLI-CRT-2026-001204';

  useEffect(() => {
    const current = DEMO_PHASES[phase];
    const timer = setTimeout(() => {
      setPhase(p => (p + 1) % DEMO_PHASES.length);
      setTyped('');
    }, current.duration);
    return () => clearTimeout(timer);
  }, [phase]);

  // Typing animation for 'type' phase
  useEffect(() => {
    if (DEMO_PHASES[phase].id !== 'type') return;
    if (typed.length >= docId.length) return;
    const t = setTimeout(() => setTyped(docId.slice(0, typed.length + 1)), 80);
    return () => clearTimeout(t);
  }, [phase, typed]);

  const current = DEMO_PHASES[phase];

  return (
    <div className="bg-[#082F4D]/80 backdrop-blur border border-white/15 rounded-2xl p-5 w-80 shadow-2xl">
      <div className="flex items-center gap-2 mb-3">
        <div className="w-2 h-2 rounded-full bg-red-400" />
        <div className="w-2 h-2 rounded-full bg-amber-400" />
        <div className="w-2 h-2 rounded-full bg-green-400" />
        <span className="text-white/40 text-xs ml-1">ddvs.rw/verify</span>
      </div>

      <div className="space-y-2">
        {(current.id === 'type' || current.id === 'verify' || current.id === 'result') && (
          <>
            <p className="text-white/60 text-xs mb-1">Document ID</p>
            <div className="flex gap-2">
              <div className="flex-1 bg-white/10 border border-white/20 rounded-lg px-3 py-2 text-xs font-mono text-white min-h-[32px] flex items-center">
                {current.id === 'type' ? typed : docId}
                {current.id === 'type' && <span className="ml-0.5 w-0.5 h-3 bg-white/70 animate-pulse inline-block" />}
              </div>
              <div className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${current.id === 'verify' ? 'bg-green-400 text-white animate-pulse' : 'bg-green-500 text-white'}`}>
                {current.id === 'verify' ? '…' : 'Verify'}
              </div>
            </div>
          </>
        )}

        {(current.id === 'upload' || current.id === 'scan') && (
          <>
            <p className="text-white/60 text-xs mb-1">Upload PDF to verify</p>
            <div className={`border-2 border-dashed rounded-xl py-4 text-center transition-all ${current.id === 'scan' ? 'border-green-400/60 bg-green-400/10' : 'border-white/20'}`}>
              {current.id === 'upload' ? (
                <>
                  <Icon name="upload" size={18} className="text-white/40 mx-auto mb-1" />
                  <p className="text-white/50 text-xs">transcript.pdf</p>
                </>
              ) : (
                <>
                  <div className="w-4 h-4 border-2 border-green-400 border-t-transparent rounded-full animate-spin mx-auto mb-1" />
                  <p className="text-green-300 text-xs">Checking integrity…</p>
                </>
              )}
            </div>
          </>
        )}

        {(current.id === 'result' || current.id === 'result2') && (
          <div className="bg-green-500/20 border border-green-400/40 rounded-xl p-3 animate-fadeIn">
            <div className="flex items-center gap-2 mb-1.5">
              <Icon name="check-circle" size={16} className="text-green-400" />
              <span className="text-green-300 font-bold text-sm">Verified</span>
            </div>
            <p className="text-white/70 text-xs">Kigali Learning Institute</p>
            <p className="text-white/50 text-xs">Aline Mukamana · Academic Transcript</p>
            <div className="mt-1.5 flex items-center gap-1 text-[10px] text-green-400/80">
              <Icon name="shield-check" size={10} />
              Cryptographic signature valid
            </div>
          </div>
        )}
      </div>

      <p className="text-white/30 text-[10px] text-center mt-3">
        {current.id === 'type' && 'Entering document ID…'}
        {current.id === 'verify' && 'Checking cryptographic signature…'}
        {current.id === 'result' && 'Document is authentic and active'}
        {current.id === 'upload' && 'Drop a PDF to check its integrity'}
        {current.id === 'scan' && 'Comparing hash against original…'}
        {current.id === 'result2' && 'File matches — no tampering detected'}
      </p>
    </div>
  );
}

export default function HomePage({ navigate }: { navigate: (p: string) => void }) {
  const [verifyId, setVerifyId] = useState('');
  const [verifyTab, setVerifyTab] = useState<'id' | 'pdf'>('id');

  const handleVerify = () => {
    if (verifyId.trim()) navigate('verify-result');
    else navigate('verify');
  };

  return (
    <div className="min-h-screen bg-white">
      {/* Hero */}
      <section className="bg-gradient-to-br from-[#082F4D] via-[#0A4D85] to-[#0A5FA3] text-white pt-12 pb-14 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-10 items-center">
            {/* Left — copy + verify widget */}
            <div>
              <h1 className="text-4xl lg:text-[2.6rem] font-bold leading-tight mb-4" style={{ fontFamily: "'Source Serif 4', Georgia, serif" }}>
                Credentials you can trust.
                <br />
                <span className="text-green-300">Verification anyone can use.</span>
              </h1>
              <p className="text-base xl:text-lg text-white/80 mb-6 font-light leading-relaxed">
                DDVS enables accredited institutions to issue cryptographically secured digital credentials and allows employers, agencies, and individuals to verify them instantly.
              </p>

              {/* Quick verify card */}
              <div className="bg-white/10 backdrop-blur border border-white/20 rounded-2xl p-5">
                {/* Tab switcher */}
                <div className="flex gap-1 mb-4 bg-white/10 rounded-xl p-1">
                  <button
                    onClick={() => setVerifyTab('id')}
                    className={`flex-1 py-1.5 text-sm font-semibold rounded-lg transition-all
                      ${verifyTab === 'id' ? 'bg-white text-[#082F4D]' : 'text-white/70 hover:text-white'}`}
                  >
                    <span className="inline-flex items-center justify-center gap-1.5"><Icon name="search" size={14} />Enter ID</span>
                  </button>
                  <button
                    onClick={() => setVerifyTab('pdf')}
                    className={`flex-1 py-1.5 text-sm font-semibold rounded-lg transition-all
                      ${verifyTab === 'pdf' ? 'bg-white text-[#082F4D]' : 'text-white/70 hover:text-white'}`}
                  >
                    <span className="inline-flex items-center justify-center gap-1.5"><Icon name="upload" size={14} />Upload PDF</span>
                  </button>
                </div>

                {verifyTab === 'id' ? (
                  <>
                    <p className="text-sm font-semibold text-white mb-2">Verify by document ID</p>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/50">
                          <Icon name="search" size={15} />
                        </span>
                        <input
                          value={verifyId}
                          onChange={e => setVerifyId(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && handleVerify()}
                          placeholder="e.g. KLI-CRT-2026-001204"
                          className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white/15 border border-white/30 text-white placeholder-white/50 text-sm focus:outline-none focus:ring-2 focus:ring-white/40 focus:bg-white/20"
                        />
                      </div>
                      <button
                        onClick={handleVerify}
                        className="px-5 py-2.5 bg-green-500 hover:bg-green-400 text-white font-semibold rounded-xl text-sm transition-colors shrink-0"
                      >
                        Verify
                      </button>
                    </div>
                    <p className="text-xs text-white/50 mt-2">Format: INST-CRT-YYYY-NNNNNN</p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-semibold text-white mb-2">Verify by uploading a PDF</p>
                    <div
                      onClick={() => navigate('verify')}
                      className="border-2 border-dashed border-white/30 hover:border-green-400/70 hover:bg-green-400/10 rounded-xl p-5 text-center cursor-pointer transition-all group"
                    >
                      <Icon name="upload" size={24} className="text-white/50 group-hover:text-green-300 mx-auto mb-2 transition-colors" />
                      <p className="text-sm font-semibold text-white/80 group-hover:text-white transition-colors">Drop PDF here or click to choose</p>
                      <p className="text-xs text-white/50 mt-1">The file's integrity hash is checked against the issuer's original</p>
                    </div>
                    <p className="text-xs text-white/50 mt-2">Any alteration to the file will be detected and shown as Tampered</p>
                  </>
                )}
              </div>
            </div>

            {/* Right — animated demo */}
            <div className="hidden lg:flex flex-col items-center gap-4">
              <p className="text-white/50 text-xs uppercase tracking-widest font-semibold">See how verification works</p>
              <VerifyDemoWidget />
              <p className="text-white/30 text-xs text-center max-w-xs">
                Real-time cryptographic verification · No account required · Results in seconds
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="border-b border-[#D7DEE7]">
        <div className="max-w-5xl mx-auto px-6 py-8 grid grid-cols-3 gap-8">
          {STATS.map(s => (
            <div key={s.label} className="text-center">
              <p className="text-3xl font-bold text-[#082F4D]">{s.value}</p>
              <p className="text-sm text-[#6B7A8D] mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="px-6 py-12 bg-white border-b border-[#D7DEE7]">
        <div className="max-w-6xl mx-auto">
          <p className="text-xs font-bold uppercase tracking-wider text-[#6B7A8D] text-center mb-6">Complete DDVS trust workflow</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
            {['Institution', 'Digital Credential', 'Cryptographic Signature', 'Unique QR Code', 'Verification', 'Tamper Detection', 'Authenticity Result', 'Audit Record'].map((step, index) => (
              <div key={step} className="relative p-3 rounded-lg bg-[#F4F6F8] border border-[#D7DEE7] text-center flex flex-col items-center justify-center min-h-[76px]">
                <span className="block text-[10px] font-bold text-[#0A5FA3] mb-1">{String(index + 1).padStart(2, '0')}</span>
                <span className="text-xs font-semibold text-[#082F4D] leading-snug">{step}</span>
                {index < 7 && <span className="hidden lg:block absolute -right-2.5 top-1/2 -translate-y-1/2 text-[#9BA8B5] text-sm z-10">›</span>}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="py-16 px-6 bg-[#F4F6F8]">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-[#082F4D] text-center mb-2">How DDVS works</h2>
          <p className="text-sm text-[#6B7A8D] text-center mb-10">Three steps from issuance to verified trust.</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                step: '01', icon: 'building',
                title: 'Institution Joins',
                desc: 'An accredited institution applies, is reviewed by the platform, and receives access to issue digital credentials.',
              },
              {
                step: '02', icon: 'shield-check',
                title: 'Document is Secured',
                desc: 'Authorized staff issue a credential. It is cryptographically signed and a unique QR code is generated. Any future alteration is detectable.',
              },
              {
                step: '03', icon: 'check-circle',
                title: 'Anyone Verifies',
                desc: 'Employers, agencies or the public enter a document ID or scan the QR code. They receive an immediate, trustworthy authenticity result.',
              },
            ].map(item => (
              <Card key={item.step} className="p-6 relative">
                <span className="text-5xl font-black text-[#D7DEE7] absolute top-4 right-4 leading-none">{item.step}</span>
                <div className="w-10 h-10 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center mb-4">
                  <Icon name={item.icon} size={20} />
                </div>
                <h3 className="text-base font-bold text-[#082F4D] mb-2">{item.title}</h3>
                <p className="text-sm text-[#6B7A8D] leading-relaxed">{item.desc}</p>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Credential types */}
      <section className="py-16 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-[#082F4D] mb-2">Supported credential types</h2>
          <p className="text-sm text-[#6B7A8D] mb-8">DDVS supports a wide range of academic and professional documents.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {CREDENTIAL_TYPES.map(ct => (
              <div key={ct.label} className="flex items-center gap-3 p-4 rounded-xl border border-[#D7DEE7] bg-white hover:border-[#0A5FA3]/30 hover:bg-[#EEF8FF] transition-all">
                <Icon name={ct.icon} size={18} className="text-[#0A5FA3] shrink-0" />
                <span className="text-sm font-medium text-[#0C1B2A]">{ct.label}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Preview institutions */}
      <section className="py-16 px-6 bg-[#F4F6F8]">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h2 className="text-2xl font-bold text-[#082F4D]">Approved institutions</h2>
              <p className="text-sm text-[#6B7A8D] mt-0.5">These institutions have been verified and are authorized to issue credentials on DDVS.</p>
            </div>
            <Button variant="outline" onClick={() => navigate('institutions')} icon="arrow_right">
              View all
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {PREVIEW_INSTITUTIONS.map(inst => (
              <Card key={inst.code} className="p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#EEF8FF] text-[#0A5FA3] flex items-center justify-center font-bold text-sm shrink-0">
                  {inst.code}
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-[#082F4D] text-sm">{inst.name}</p>
                  <p className="text-xs text-[#6B7A8D] mt-0.5">{inst.type} · Member since {inst.since}</p>
                </div>
                <div className="flex items-center gap-1 text-xs font-semibold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded">
                  <Icon name="check-circle" size={11} />
                  Approved
                </div>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 px-6 bg-[#082F4D] text-white text-center">
        <div className="max-w-xl mx-auto">
          <Icon name="shield-check" size={40} className="text-green-400 mx-auto mb-4" />
          <h2 className="text-2xl font-bold mb-3">Ready to issue trusted credentials?</h2>
          <p className="text-white/70 mb-6 text-sm">Register your institution and start issuing cryptographically secured digital documents. Applications are reviewed within 3–5 business days.</p>
          <div className="flex items-center justify-center gap-3 flex-wrap">
            <Button onClick={() => navigate('register-institution')} className="bg-green-500 hover:bg-green-400 !text-white" size="lg">
              Register your institution
            </Button>
            <Button variant="ghost" onClick={() => navigate('how-it-works')} className="!text-white/80 hover:!text-white hover:!bg-white/10" size="lg">
              Learn more
            </Button>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#D7DEE7] py-8 px-6">
        <div className="max-w-5xl mx-auto flex items-center justify-between flex-wrap gap-4">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded bg-[#0A5FA3] flex items-center justify-center">
              <Icon name="shield-check" size={14} className="text-white" />
            </div>
            <span className="font-bold text-[#082F4D]">DDVS</span>
            <span className="text-[#9BA8B5] text-xs">· Digital Document Verification System</span>
          </div>
          <div className="flex items-center gap-4">
            {['verify', 'institutions', 'how-it-works'].map(p => (
              <button key={p} onClick={() => navigate(p)} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3] capitalize">{p.replace('-', ' ')}</button>
            ))}
            <button onClick={() => navigate('holder-login')} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3]">My Documents</button>
            <button onClick={() => navigate('admin-login')} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3]">Admin</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
