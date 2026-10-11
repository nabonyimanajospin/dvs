import React, { useMemo, useState } from 'react';
import { PageHeader, SearchBar, Button, StatusBadge, Icon, DropdownMenu, Breadcrumbs, Modal, Alert, CredentialQr, Input, downloadTextFile } from '../../components/ui';
import { setLastLookup } from '../../data/lookupStore';
import {
  addCredentialType, credentialFileBytes, reissueCredential, revokeCredential, toggleCredentialType, usePlatform, verifyLookup,
  type Credential,
} from '../../data/platformStore';

const PAGE_SIZE = 10;
const fmt = (value: string | null) => (value ? new Date(value).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'Not yet issued');

function downloadBytes(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

function CredentialDetail({ id, onClose, navigate, onNotice }: { id: string; onClose: () => void; navigate: (p: string) => void; onNotice: (text: string) => void }) {
  const platform = usePlatform();
  const cred = platform.credentials.find(item => item.id === id);
  const [showRevokeModal, setShowRevokeModal] = useState(false);
  const [revokeReason, setRevokeReason] = useState('');
  if (!cred) return null;
  const history = platform.events.filter(event => event.target === cred.id).slice(-8).reverse();
  const verifications = platform.verifications.filter(record => record.credentialId === cred.id).length;

  const openPublicResult = () => {
    const outcome = verifyLookup({ method: 'id', value: cred.id });
    setLastLookup({ outcome, input: cred.id, method: 'id', at: new Date().toISOString() });
    navigate('verify-result');
  };

  return (
    <div className="fixed inset-0 z-40 flex">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <div className="relative ml-auto w-full max-w-lg h-full bg-white shadow-2xl flex flex-col animate-fadeIn">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#D7DEE7]">
          <div>
            <Breadcrumbs items={[{ label: 'All Credentials', onClick: onClose }, { label: cred.id }]} />
            <h2 className="text-base font-bold text-[#082F4D] -mt-3">{cred.type}</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-[#6B7A8D] hover:text-[#0C1B2A] p-1.5 rounded-lg hover:bg-[#F4F6F8]"><Icon name="x" size={18} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="flex items-center gap-2 flex-wrap">
            <StatusBadge status={cred.status} />
            {cred.status === 'pending' && <span className="text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">Awaiting administrator approval</span>}
            {cred.recordTampered && <span className="text-xs text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200">Integrity alert: record changed after signing</span>}
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
            {[
              { label: 'Document ID', value: cred.id },
              { label: 'Holder', value: cred.holder },
              { label: 'Student number', value: cred.studentId },
              { label: 'Credential Type', value: cred.type },
              { label: 'Programme', value: cred.program },
              { label: 'Department', value: cred.department },
              { label: 'Issue Date', value: fmt(cred.issueDate) },
              { label: 'Grade / Result', value: cred.grade || '—' },
              { label: 'Submitted by', value: cred.submittedBy },
              { label: 'Approved by', value: cred.approvedBy || '—' },
            ].map(f => (
              <div key={f.label}>
                <p className="text-[10px] text-[#9BA8B5] font-semibold uppercase tracking-wider mb-0.5">{f.label}</p>
                <p className="text-sm font-semibold text-[#0C1B2A] break-words">{f.value}</p>
              </div>
            ))}
          </div>

          {cred.status === 'revoked' && <Alert type="error" message={`Revocation reason: ${cred.revokedReason}`} />}
          {cred.status === 'superseded' && <Alert type="info" message={`Replaced by ${cred.replacedBy}. Verifiers are pointed to the new document.`} />}
          {cred.replaces && <Alert type="info" message={`This credential replaces ${cred.replaces}.`} />}

          {cred.signature && (
            <div className={`border rounded-xl p-4 ${cred.recordTampered ? 'border-red-200 bg-red-50' : 'border-green-200 bg-green-50'}`}>
              <h3 className={`text-xs font-bold uppercase tracking-wider mb-2 ${cred.recordTampered ? 'text-red-800' : 'text-green-800'}`}>Integrity &amp; Signature</h3>
              <div className={`space-y-1.5 text-xs ${cred.recordTampered ? 'text-red-700' : 'text-green-700'}`}>
                <div className="flex items-center gap-2"><Icon name={cred.recordTampered ? 'x-circle' : 'check-circle'} size={13} />{cred.recordTampered ? 'Signature no longer matches the stored record' : `Signature valid (${cred.signature.algorithm}, ${cred.signature.keyId})`}</div>
                <div className="flex items-center gap-2"><Icon name="check-circle" size={13} />File fingerprint recorded</div>
                <div className="font-mono text-[10px] break-all opacity-80">SHA-256 {cred.hash}</div>
              </div>
            </div>
          )}

          {cred.qr.status !== 'retired' && cred.qr.generatedAt && (
            <div className="flex items-center gap-4 border border-[#D7DEE7] rounded-xl p-4">
              <CredentialQr value={cred.id} size={88} />
              <div>
                <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider">Unique QR verification reference</h3>
                <p className="text-xs text-[#6B7A8D] mt-1">Version {cred.qr.version} · linked only to {cred.id}. Scanning shows the authenticity result, never private details.</p>
                <code className="text-[10px] text-[#0A5FA3]">/verify/{cred.id}</code>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-2">History ({verifications} verification{verifications === 1 ? '' : 's'} so far)</h3>
            <div className="space-y-2">
              {history.length === 0 && <p className="text-xs text-[#9BA8B5]">No activity yet.</p>}
              {history.map(event => (
                <div key={event.id} className="flex gap-2 text-xs">
                  <span className="mt-1 w-2 h-2 rounded-full bg-[#0A5FA3] shrink-0" />
                  <div><p className="font-semibold text-[#0C1B2A]">{event.action}</p><p className="text-[#9BA8B5]">{new Date(event.at).toLocaleString('en-GB')} · {event.actor}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="border-t border-[#D7DEE7] p-4 flex gap-2 flex-wrap">
          {cred.status === 'verified' && (
            <>
              <Button size="sm" icon="shield-check" onClick={openPublicResult}>View public result</Button>
              <Button variant="outline" size="sm" icon="download" onClick={() => downloadBytes(`${cred.id}.pdf`, credentialFileBytes(cred))}>Download stamped PDF</Button>
              <Button variant="outline" size="sm" onClick={() => { const created = reissueCredential(cred.id); if (created) onNotice(`${cred.id} was replaced by ${created.id}.`); onClose(); }}>Reissue corrected copy</Button>
              <Button variant="danger" size="sm" onClick={() => setShowRevokeModal(true)}>Revoke</Button>
            </>
          )}
          {cred.status === 'pending' && <Button size="sm" icon="check-circle" onClick={() => navigate('inst-pending')}>Review &amp; approve</Button>}
          {(cred.status === 'revoked' || cred.status === 'superseded') && <Button size="sm" variant="outline" onClick={openPublicResult}>See what verifiers see</Button>}
        </div>
      </div>

      {showRevokeModal && (
        <Modal
          title="Revoke credential"
          onClose={() => setShowRevokeModal(false)}
          actions={
            <>
              <Button variant="outline" onClick={() => setShowRevokeModal(false)}>Cancel</Button>
              <Button variant="danger" disabled={revokeReason.trim().length < 5} onClick={() => { revokeCredential(cred.id, revokeReason.trim()); setShowRevokeModal(false); onNotice(`${cred.id} was revoked. Public verification now shows it as Revoked.`); }}>Confirm revocation</Button>
            </>
          }
        >
          <Alert type="error" message="Revoking makes the credential show as Revoked in every public verification result immediately. The reason is kept in the audit trail." />
          <div className="mt-4">
            <label className="block text-sm font-semibold text-[#0C1B2A] mb-1.5">Reason for revocation <span className="text-red-500">*</span></label>
            <textarea value={revokeReason} onChange={e => setRevokeReason(e.target.value)} rows={3} placeholder="Describe the reason clearly (at least 5 characters)." className="w-full px-3 py-2 text-sm border border-[#D7DEE7] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400/30 focus:border-red-400 resize-none" />
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function CredentialsPage({ navigate }: { navigate: (p: string) => void }) {
  const platform = usePlatform();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'pending' | 'revoked'>('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showType, setShowType] = useState(false);
  const [notice, setNotice] = useState('');
  const [typeForm, setTypeForm] = useState({ name: '', code: '', validity: '' });

  const filtered = useMemo(() => platform.credentials.filter(c => {
    const needle = search.toLowerCase();
    const matchSearch = !needle || c.holder.toLowerCase().includes(needle) || c.id.toLowerCase().includes(needle) || c.type.toLowerCase().includes(needle) || c.studentId.toLowerCase().includes(needle);
    const matchStatus = statusFilter === 'all' || (statusFilter === 'revoked' ? c.status === 'revoked' || c.status === 'superseded' : c.status === statusFilter);
    const matchType = typeFilter === 'all' || c.type === typeFilter;
    return matchSearch && matchStatus && matchType;
  }), [platform.credentials, search, statusFilter, typeFilter]);

  const counts = {
    all: platform.credentials.length,
    verified: platform.credentials.filter(c => c.status === 'verified').length,
    pending: platform.credentials.filter(c => c.status === 'pending').length,
    revoked: platform.credentials.filter(c => c.status === 'revoked' || c.status === 'superseded').length,
  };
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const typeNames = [...new Set(platform.credentials.map(c => c.type))];
  const codeTaken = platform.credentialTypes.some(type => type.code === typeForm.code.trim().toUpperCase());

  return (
    <div>
      <PageHeader
        title="All Credentials"
        description={`${platform.credentials.length} credentials in the registry`}
        action={<div className="flex gap-2 flex-wrap">
          <Button variant="outline" onClick={() => setShowType(true)}>Credential types</Button>
          <Button variant="outline" icon="download" onClick={() => downloadTextFile('kli-credentials.csv', ['ID,Holder,Student number,Type,Programme,Issued,Status', ...filtered.map(c => [c.id, c.holder, c.studentId, c.type, c.program, c.issueDate?.slice(0, 10) ?? '', c.status].map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))].join('\n'), 'text/csv')}>Export CSV</Button>
          <Button onClick={() => navigate('inst-bulk')} icon="upload">Issue documents</Button>
        </div>}
      />

      {notice && <div className="mb-4"><Alert type="success" message={notice} onClose={() => setNotice('')} /></div>}

      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <SearchBar value={search} onChange={value => { setSearch(value); setPage(1); }} placeholder="Search by holder, ID, student number or type…" />
        <select value={typeFilter} onChange={event => { setTypeFilter(event.target.value); setPage(1); }} aria-label="Filter by type" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">All types</option>
          {typeNames.map(name => <option key={name}>{name}</option>)}
        </select>
        <div className="flex gap-1 flex-wrap">
          {(['all', 'verified', 'pending', 'revoked'] as const).map(s => (
            <button key={s} onClick={() => { setStatusFilter(s); setPage(1); }} className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors capitalize ${statusFilter === s ? 'bg-[#0A5FA3] text-white' : 'bg-white border border-[#D7DEE7] text-[#6B7A8D] hover:border-[#0A5FA3]/40'}`}>
              {s === 'verified' ? 'Issued' : s === 'revoked' ? 'Revoked / replaced' : s} <span className="text-xs opacity-70">({counts[s]})</span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white border border-[#D7DEE7] rounded-xl overflow-hidden overflow-x-auto">
        <table>
          <thead>
            <tr><th>Document ID</th><th>Holder</th><th>Type</th><th>Department</th><th>Issued</th><th>Status</th><th className="text-right">Actions</th></tr>
          </thead>
          <tbody>
            {rows.map(cred => (
              <tr key={cred.id} className="cursor-pointer" onClick={() => setSelectedId(cred.id)}>
                <td><code className="text-xs bg-[#F4F6F8] px-1.5 py-0.5 rounded font-mono">{cred.id}</code></td>
                <td className="font-medium">{cred.holder}{cred.recordTampered && <span className="ml-2 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 rounded px-1.5">ALERT</span>}</td>
                <td className="text-[#6B7A8D]">{cred.type}</td>
                <td className="text-[#6B7A8D] text-xs">{cred.department}</td>
                <td className="text-[#6B7A8D] text-xs whitespace-nowrap">{cred.issueDate ? fmt(cred.issueDate) : '—'}</td>
                <td><StatusBadge status={cred.status} /></td>
                <td className="text-right" onClick={e => e.stopPropagation()}>
                  <DropdownMenu
                    trigger={<button aria-label="Row actions" className="p-1.5 rounded hover:bg-[#F4F6F8] text-[#9BA8B5] hover:text-[#0C1B2A]"><Icon name="dots_v" size={15} /></button>}
                    items={[
                      { label: 'View details', icon: 'eye', onClick: () => setSelectedId(cred.id) },
                      ...(cred.status === 'verified' ? [{ label: 'Download stamped PDF', icon: 'download', onClick: () => downloadBytes(`${cred.id}.pdf`, credentialFileBytes(cred)) }] : []),
                      ...(cred.status === 'verified' ? [{ label: 'Revoke', icon: 'x-circle', onClick: () => setSelectedId(cred.id), danger: true }] : []),
                    ]}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="py-12 text-center">
            <Icon name="document" size={32} className="text-[#D7DEE7] mx-auto mb-2" />
            <p className="text-sm text-[#6B7A8D]">No credentials match your filters.</p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between mt-3">
        <p className="text-xs text-[#9BA8B5]">Showing {rows.length} of {filtered.length} credentials</p>
        <div className="flex gap-1 items-center">
          <button disabled={current === 1} onClick={() => setPage(current - 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5] disabled:cursor-not-allowed">Previous</button>
          <span aria-current="page" className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg bg-[#0A5FA3] text-white">{current} / {pages}</span>
          <button disabled={current === pages} onClick={() => setPage(current + 1)} className="px-3 py-1.5 text-xs border border-[#D7DEE7] rounded-lg text-[#6B7A8D] disabled:text-[#9BA8B5] disabled:cursor-not-allowed">Next</button>
        </div>
      </div>

      {selectedId && <CredentialDetail id={selectedId} onClose={() => setSelectedId(null)} navigate={navigate} onNotice={setNotice} />}

      {showType && (
        <Modal title="Credential types" onClose={() => setShowType(false)} actions={<Button variant="outline" onClick={() => setShowType(false)}>Close</Button>}>
          <div className="space-y-2 mb-5 max-h-64 overflow-y-auto">
            {platform.credentialTypes.map(type => (
              <div key={type.code} className="p-3 border border-[#D7DEE7] rounded-lg flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-[#082F4D]">{type.name} <code className="text-[10px] text-[#0A5FA3] bg-[#EEF8FF] px-1.5 rounded">{type.code}</code></p>
                  <p className="text-xs text-[#6B7A8D]">{type.validityMonths ? `Valid ${type.validityMonths} months` : 'No expiry'} · {type.needsApproval ? 'Needs administrator approval' : 'Issued directly'} · {type.fields.join(', ')}</p>
                </div>
                <button onClick={() => toggleCredentialType(type.code)} className={`text-xs font-bold px-2 py-1 rounded ${type.active ? 'bg-green-50 text-green-700' : 'bg-[#F4F6F8] text-[#6B7A8D]'}`}>{type.active ? 'Active' : 'Disabled'}</button>
              </div>
            ))}
          </div>
          <h4 className="text-xs font-bold text-[#082F4D] uppercase tracking-wider mb-2">Add a type</h4>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Name" value={typeForm.name} onChange={name => setTypeForm(form => ({ ...form, name }))} placeholder="e.g. Internship Certificate" />
            <Input label="Code (3 letters)" value={typeForm.code} onChange={code => setTypeForm(form => ({ ...form, code: code.replace(/[^a-zA-Z]/g, '').slice(0, 3).toUpperCase() }))} placeholder="INT" />
          </div>
          <div className="mt-3"><Input label="Valid for (months, empty for no expiry)" value={typeForm.validity} onChange={validity => setTypeForm(form => ({ ...form, validity: validity.replace(/\D/g, '').slice(0, 3) }))} placeholder="e.g. 24" /></div>
          {codeTaken && <p className="text-xs text-red-600 mt-2">That code is already used.</p>}
          <Button className="mt-3" disabled={typeForm.name.trim().length < 3 || typeForm.code.length !== 3 || codeTaken} onClick={() => {
            addCredentialType({ code: typeForm.code, name: typeForm.name.trim(), validityMonths: typeForm.validity ? Number(typeForm.validity) : null, needsApproval: true, fields: ['Holder', 'Programme'], active: true });
            setTypeForm({ name: '', code: '', validity: '' });
          }}>Add credential type</Button>
        </Modal>
      )}
    </div>
  );
}

export type { Credential };
