import React, { useEffect, useRef, useState } from 'react';
import { Button, Icon, Card, Alert } from '../../components/ui';
import { setLastLookup } from '../../data/lookupStore';
import { usePresenterMode } from '../../data/presenter';
import { credentialFileBytes, usePlatform, verifyLookup, type LookupInput } from '../../data/platformStore';

function saveBytes(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function VerifyPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const presenter = usePresenterMode();
  const [docId, setDocId] = useState('');
  const [tab, setTab] = useState<'id' | 'pdf' | 'qr'>('id');
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [scanned, setScanned] = useState('');
  const [problem, setProblem] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const issued = platform.credentials.filter(item => item.status === 'verified');
  const sample = issued[0];
  const revoked = platform.credentials.find(item => item.status === 'revoked');

  // Without presenter tools the scanner behaves like a camera: it looks for a code and finds the latest issued one.
  useEffect(() => {
    if (!cameraActive || scanned || presenter || !sample) return undefined;
    const timer = window.setTimeout(() => setScanned(sample.id), 1600);
    return () => window.clearTimeout(timer);
  }, [cameraActive, scanned, presenter, sample]);

  function run(input: LookupInput) {
    const outcome = verifyLookup(input);
    setLastLookup({ outcome, input: input.method === 'pdf' ? input.name : input.value, method: input.method, at: new Date().toISOString() });
    navigate('verify-result');
  }

  async function takeFile(chosen: File | undefined) {
    setProblem('');
    if (!chosen) return;
    if (!/\.pdf$/i.test(chosen.name)) { setProblem('Please choose a PDF file.'); return; }
    if (chosen.size > 10 * 1024 * 1024) { setProblem('The file is larger than 10 MB.'); return; }
    setFile({ name: chosen.name, bytes: new Uint8Array(await chosen.arrayBuffer()) });
  }

  return (
    <div className="min-h-screen bg-[#F4F6F8] flex flex-col">
      <div className="max-w-xl mx-auto w-full px-4 py-12 flex-1">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-[#0A5FA3] flex items-center justify-center mx-auto mb-4">
            <Icon name="shield-check" size={28} className="text-white" />
          </div>
          <h1 className="text-2xl font-bold text-[#082F4D] mb-2">Verify a Document</h1>
          <p className="text-sm text-[#6B7A8D]">Check the authenticity of any DDVS-issued credential. No account required.</p>
        </div>

        {platform.maintenance && (
          <div className="mb-4"><Alert type="info" message="The platform is in maintenance mode: institutions cannot issue right now, but verification stays fully available." /></div>
        )}

        <Card className="overflow-hidden">
          <div className="flex border-b border-[#D7DEE7]">
            {(['id', 'pdf', 'qr'] as const).map(t => (
              <button
                key={t}
                onClick={() => { setTab(t); setProblem(''); }}
                className={`flex-1 py-3 text-sm font-semibold transition-colors ${tab === t ? 'text-[#0A5FA3] border-b-2 border-[#0A5FA3] -mb-px' : 'text-[#6B7A8D] hover:text-[#0C1B2A]'}`}
              >
                {t === 'id' ? 'Enter Document ID' : t === 'pdf' ? 'Upload PDF' : 'Scan QR Code'}
              </button>
            ))}
          </div>

          <div className="p-6">
            {tab === 'id' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5" htmlFor="doc-id">Document ID <span className="text-red-500">*</span></label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[#9BA8B5]"><Icon name="search" size={16} /></span>
                    <input
                      id="doc-id"
                      value={docId}
                      onChange={e => setDocId(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && docId.trim() && run({ method: 'id', value: docId })}
                      placeholder="e.g. KLI-CRT-2026-001204"
                      className="w-full pl-9 pr-4 py-2.5 border border-[#D7DEE7] rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#0A5FA3]/30 focus:border-[#0A5FA3]"
                    />
                  </div>
                  <p className="text-xs text-[#9BA8B5] mt-1.5">
                    Format: <code className="bg-[#F4F6F8] px-1 rounded text-[#0A5FA3]">INST-CRT-YYYY-NNNNNN</code> · Found on the document or beside its QR code
                  </p>
                </div>
                <Button onClick={() => run({ method: 'id', value: docId })} disabled={!docId.trim()} className="w-full" size="lg" icon="shield-check">Verify Document</Button>
                {presenter && <div className="rounded-lg bg-[#F4F6F8] p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-2">Sample documents</p>
                  <div className="flex flex-wrap gap-2">
                    {sample && <button onClick={() => setDocId(sample.id)} className="text-xs px-2.5 py-1 rounded-full border border-green-200 bg-green-50 text-green-700 font-semibold">A genuine document</button>}
                    {revoked && <button onClick={() => setDocId(revoked.id)} className="text-xs px-2.5 py-1 rounded-full border border-red-200 bg-red-50 text-red-700 font-semibold">A revoked document</button>}
                    <button onClick={() => setDocId('KLI-CRT-2026-999999')} className="text-xs px-2.5 py-1 rounded-full border border-[#D7DEE7] bg-white text-[#6B7A8D] font-semibold">An ID that does not exist</button>
                  </div>
                </div>}
              </div>
            )}

            {tab === 'pdf' && (
              <div className="space-y-4">
                <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={e => { void takeFile(e.target.files?.[0]); e.target.value = ''; }} />
                <div
                  onDragOver={e => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={e => { e.preventDefault(); setDragging(false); void takeFile(e.dataTransfer.files[0]); }}
                  onClick={() => inputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${dragging ? 'border-[#0A5FA3] bg-[#EEF8FF]' : file ? 'border-green-400 bg-green-50' : 'border-[#D7DEE7] hover:border-[#0A5FA3]/50 hover:bg-[#F4F6F8]'}`}
                >
                  {file ? (
                    <div className="flex items-center justify-center gap-2 text-green-700"><Icon name="document-check" size={20} /><span className="text-sm font-semibold">{file.name}</span></div>
                  ) : (
                    <>
                      <Icon name="upload" size={28} className="text-[#9BA8B5] mx-auto mb-2" />
                      <p className="text-sm font-semibold text-[#0C1B2A]">Drop the PDF here or click to choose</p>
                      <p className="text-xs text-[#9BA8B5] mt-1">PDF only · Max 10 MB · its fingerprint is compared with the issuer's signed record</p>
                    </>
                  )}
                </div>
                {problem && <Alert type="error" message={problem} />}
                <Button onClick={() => file && run({ method: 'pdf', name: file.name, bytes: file.bytes })} disabled={!file} className="w-full" size="lg" icon="shield-check">Verify Uploaded PDF</Button>
                {file && <button onClick={() => setFile(null)} className="w-full text-sm text-[#6B7A8D] hover:text-red-600 transition-colors">Remove file</button>}
                {presenter && sample && (
                  <div className="rounded-lg bg-[#F4F6F8] p-3">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7A8D] mb-2">Sample files</p>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => saveBytes(`${sample.id}.pdf`, credentialFileBytes(sample))} className="text-xs px-2.5 py-1 rounded-full border border-green-200 bg-green-50 text-green-700 font-semibold">Download the genuine certificate</button>
                      <button onClick={() => saveBytes(`${sample.id}-edited.pdf`, credentialFileBytes(sample, true))} className="text-xs px-2.5 py-1 rounded-full border border-red-200 bg-red-50 text-red-700 font-semibold">Download an edited copy</button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'qr' && (
              <div className="space-y-4">
                <div className={`rounded-xl overflow-hidden border-2 ${cameraActive ? 'border-[#0A5FA3] bg-[#082F4D]' : 'border-dashed border-[#D7DEE7] bg-[#F4F6F8]'} min-h-64 flex items-center justify-center`}>
                  {!cameraActive ? (
                    <div className="text-center p-8">
                      <Icon name="qr" size={40} className="text-[#9BA8B5] mx-auto mb-3" />
                      <p className="text-sm font-semibold text-[#082F4D]">Camera-based QR scanner</p>
                      <p className="text-xs text-[#6B7A8D] mt-1">Allow camera access, then position the credential QR code inside the frame.</p>
                    </div>
                  ) : (
                    <div className="text-center text-white p-8">
                      <div className="w-36 h-36 border-2 border-green-400 rounded-xl mx-auto mb-4 flex items-center justify-center">
                        <Icon name={scanned ? 'check-circle' : 'qr'} size={48} className={scanned ? 'text-green-400' : 'text-white/50'} />
                      </div>
                      <p className="text-sm font-semibold">{scanned ? 'QR reference detected' : 'Scanning for a DDVS QR code…'}</p>
                      {scanned && <code className="text-xs text-green-300">{scanned}</code>}
                    </div>
                  )}
                </div>
                {!cameraActive ? (
                  <Button className="w-full" size="lg" icon="qr" onClick={() => setCameraActive(true)}>Enable camera scanner</Button>
                ) : !scanned ? (
                  presenter ? <div className="space-y-2">
                    <p className="text-xs text-[#6B7A8D]">Choose which certificate the camera is pointed at.</p>
                    <div className="flex flex-wrap gap-2">
                      {issued.slice(0, 3).map(item => <button key={item.id} onClick={() => setScanned(item.id)} className="text-xs px-2.5 py-1 rounded-full border border-[#D7DEE7] bg-white font-mono">{item.id}</button>)}
                      {revoked && <button onClick={() => setScanned(revoked.id)} className="text-xs px-2.5 py-1 rounded-full border border-red-200 bg-red-50 text-red-700 font-mono">{revoked.id}</button>}
                    </div>
                  </div> : <p className="text-xs text-[#6B7A8D] text-center">Hold the QR code steady inside the frame.</p>
                ) : (
                  <Button className="w-full" size="lg" icon="shield-check" onClick={() => run({ method: 'qr', value: scanned })}>Verify detected credential</Button>
                )}
                {cameraActive && <Button variant="ghost" className="w-full" onClick={() => { setCameraActive(false); setScanned(''); }}>Stop camera</Button>}
                <Alert type="info" message="If the camera is unavailable, type the credential ID on the first tab." />
              </div>
            )}
          </div>
        </Card>

        <div className="mt-6 p-4 rounded-xl border border-[#D7DEE7] bg-white">
          <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-3">What does DDVS verify?</h3>
          <div className="space-y-2">
            {[
              { icon: 'check-circle', text: 'The document was issued by an approved DDVS institution', color: 'text-green-500' },
              { icon: 'check-circle', text: 'The cryptographic signature is valid and unbroken', color: 'text-green-500' },
              { icon: 'check-circle', text: 'The document has not been revoked, replaced or disputed', color: 'text-green-500' },
              { icon: 'alert', text: 'If a file was edited after issuing, a tamper alert is shown instead of Verified', color: 'text-amber-500' },
            ].map((item, i) => (
              <div key={i} className="flex items-start gap-2 text-sm text-[#6B7A8D]">
                <Icon name={item.icon} size={14} className={`${item.color} shrink-0 mt-0.5`} />
                {item.text}
              </div>
            ))}
          </div>
        </div>
      </div>

      <footer className="text-center py-4 text-xs text-[#9BA8B5]">
        <button onClick={() => navigate('home')} className="hover:text-[#0A5FA3]">← Back to DDVS home</button>
      </footer>
    </div>
  );
}
