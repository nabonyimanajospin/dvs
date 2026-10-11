import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, CredentialQr, Icon, Modal, PageHeader, Stepper } from '../../components/ui';
import { publishIssued } from '../../data/issuedStore';
import PaperPreview from '../../components/PaperPreview';
import { credentialFileBytes, credentialPage, issueCredentials, usePlatform, type Credential } from '../../data/platformStore';
import { getStudents, type RegisterStudent } from '../../data/registerStore';
import {
  PREPARED_CERTIFICATES,
  Proposal,
  analyseCertificates,
  buildTextPdf,
  readPdfLiterals,
  sha256Hex,
} from '../../lib/textMatch';
import { buildCombinedPdf } from '../../lib/printPdf';
import { buildZip, filesFromZip } from '../../lib/zipPdfs';

type Phase = 'upload' | 'batch' | 'qr' | 'preview' | 'done';
type QrSize = 'small' | 'normal' | 'large';
const STEPS = ['Upload', 'Match people', 'Add QR codes', 'Preview', 'Download'];
const PHASE_STEP: Record<Phase, number> = { upload: 0, batch: 1, qr: 2, preview: 3, done: 4 };
const SIZE_OPTIONS: { id: QrSize; label: string; box: string; qr: number }[] = [
  { id: 'small', label: 'Small', box: 'w-28', qr: 40 },
  { id: 'normal', label: 'Normal', box: 'w-36', qr: 56 },
  { id: 'large', label: 'Large', box: 'w-44', qr: 72 },
];
type Resolution = { status: 'auto' | 'pending' | 'confirmed' | 'assigned' | 'excluded'; studentId: string | null; documentType: string };
type Cert = { key: string; source: string; text: string; bytes: Uint8Array; hash: string; url: string };
type Item = { cert: Cert; proposal: Proposal; resolution: Resolution };
type Filter = 'all' | 'attention' | 'ready' | 'out';
type QrPosition = 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right';
const QR_POSITIONS: { id: QrPosition; label: string }[] = [
  { id: 'top_left', label: 'Top left' },
  { id: 'top_right', label: 'Top right' },
  { id: 'bottom_left', label: 'Bottom left' },
  { id: 'bottom_right', label: 'Bottom right' },
];
const CORNER_CLASS: Record<QrPosition, string> = {
  top_left: 'top-3 left-3',
  top_right: 'top-3 right-3',
  bottom_left: 'bottom-3 left-3',
  bottom_right: 'bottom-3 right-3',
};

const CERTIFICATE_TYPES = ['Certificate of Completion', 'Degree Certificate', 'Academic Transcript', 'Diploma', 'Short Course Certificate', 'Certificate'];

function initialResolution(proposal: Proposal): Resolution {
  if (proposal.decision === 'duplicate-file') {
    return { status: 'excluded', studentId: null, documentType: proposal.documentType };
  }
  if (proposal.decision === 'matched' && proposal.studentId) {
    return { status: 'auto', studentId: proposal.studentId, documentType: proposal.documentType };
  }
  return { status: 'pending', studentId: null, documentType: proposal.documentType };
}

async function makeCert(source: string, bytes: Uint8Array, text: string): Promise<Cert> {
  const hash = await sha256Hex(bytes);
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'application/pdf' }));
  return { key: `${hash.slice(0, 12)}-${source}-${crypto.randomUUID()}`, source, text, bytes, hash, url };
}

function isReady(item: Item) {
  return item.resolution.status !== 'pending' && item.resolution.status !== 'excluded' && Boolean(item.resolution.studentId);
}

function statusLabel(item: Item) {
  if (item.resolution.status === 'excluded') return item.proposal.decision === 'duplicate-file' ? 'Copy removed' : 'Left out';
  if (item.resolution.status === 'pending') return 'Needs a choice';
  return 'Ready';
}

function statusClass(item: Item) {
  if (isReady(item)) return 'bg-[#F0FDF4] text-[#166534]';
  if (item.resolution.status === 'excluded') return 'bg-[#F4F6F8] text-[#6B7A8D]';
  return 'bg-[#FFFBEB] text-[#92400E]';
}

function problemTitle(item: Item) {
  if (item.proposal.decision === 'blank') return 'This certificate has no name';
  if (item.proposal.decision === 'ambiguous') return 'Choose the student ID';
  if (item.proposal.decision === 'unmatched') return 'This name is not on the register';
  if (item.proposal.decision === 'already-has-certificate') return 'This person already has this type';
  if (item.proposal.decision === 'duplicate-file') return 'This file is a copy';
  return 'The name is close. Choose the person.';
}

function downloadBlob(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function BulkUploadPage({ navigate }: { navigate: (p: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('upload');
  const [batchName, setBatchName] = useState('Completion certificates');
  const [recipients, setRecipients] = useState<RegisterStudent[]>(() => getStudents());
  const [certs, setCerts] = useState<Cert[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [reading, setReading] = useState(false);
  const [notice, setNotice] = useState('');
  const [orderOpen, setOrderOpen] = useState(false);
  const [leaveAllOpen, setLeaveAllOpen] = useState(false);
  const [shareKey, setShareKey] = useState<string | null>(null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [openMode, setOpenMode] = useState<'review' | 'edit'>('review');
  const [reviewedKeys, setReviewedKeys] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [previewIndex, setPreviewIndex] = useState(0);
  const [qrPosition, setQrPosition] = useState<QrPosition>(() => {
    try { return (localStorage.getItem('ddvs.qrPosition') as QrPosition) || 'bottom_right'; } catch { return 'bottom_right'; }
  });
  const [downloadNote, setDownloadNote] = useState('');
  const [qrSize, setQrSize] = useState<QrSize>(() => {
    try { return (localStorage.getItem('ddvs.qrSize') as QrSize) || 'normal'; } catch { return 'normal'; }
  });
  const [chosenIds, setChosenIds] = useState<string[]>([]);
  const chooseQrSize = (size: QrSize) => {
    setQrSize(size);
    try { localStorage.setItem('ddvs.qrSize', size); } catch { /* convenience only */ }
  };
  const platform = usePlatform();
  const [createdCredentials, setCreatedCredentials] = useState<Credential[]>([]);
  const chooseQrPosition = (position: QrPosition) => {
    setQrPosition(position);
    try { localStorage.setItem('ddvs.qrPosition', position); } catch { /* remembering is a convenience only */ }
  };
  const [records, setRecords] = useState<{ documentId: string; name: string; studentId: string; email: string; type: string; file: string; hash: string }[]>([]);

  useEffect(() => () => {
    certs.forEach(cert => URL.revokeObjectURL(cert.url));
  }, [certs]);

  const assignedKeys = useMemo(() => {
    const keys = new Set<string>();
    items.forEach(item => {
      if (isReady(item) && item.resolution.studentId) keys.add(`${item.resolution.studentId}|${item.resolution.documentType}`);
    });
    return keys;
  }, [items]);

  const pending = items.filter(item => item.resolution.status === 'pending');
  const readyItems = items.filter(isReady);
  const leftOut = items.filter(item => item.resolution.status === 'excluded');
  const blanksWaiting = pending.filter(item => item.proposal.decision === 'blank');
  const canPreview = pending.length === 0 && readyItems.length > 0 && Boolean(batchName.trim());

  const visible = items.filter(item => {
    if (filter === 'attention') return item.resolution.status === 'pending';
    if (filter === 'ready') return isReady(item);
    if (filter === 'out') return item.resolution.status === 'excluded';
    return true;
  });

  function personById(studentId: string | null) {
    return recipients.find(person => person.studentId === studentId) ?? null;
  }

  function takenByOther(studentId: string, documentType: string, keepKey: string) {
    return items.some(item => item.cert.key !== keepKey && isReady(item) && item.resolution.studentId === studentId && item.resolution.documentType === documentType);
  }

  function forgetReview(key: string) {
    setReviewedKeys(current => current.filter(id => id !== key));
  }

  function update(key: string, resolution: Resolution) {
    setItems(current => current.map(item => item.cert.key === key ? { ...item, resolution } : item));
    forgetReview(key);
  }

  function leaveOutNow(key: string) {
    const target = items.find(item => item.cert.key === key);
    if (!target) return;
    update(key, { status: 'excluded', studentId: null, documentType: target.resolution.documentType });
    if (openKey === key) setOpenKey(null);
  }

  function putBack(key: string) {
    const target = items.find(item => item.cert.key === key);
    if (!target) return;
    update(key, target.proposal.decision === 'duplicate-file' ? { status: 'pending', studentId: null, documentType: target.resolution.documentType } : initialResolution(target.proposal));
  }

  /** One certificate file for many people: each person gets their own item, ID, signature and QR code. */
  function giveToPeople(key: string, studentIds: string[], documentType: string) {
    const source = items.find(item => item.cert.key === key);
    if (!source || studentIds.length === 0) return;
    const copies: Item[] = studentIds.map(studentId => ({
      cert: { ...source.cert, key: `${source.cert.key}-for-${studentId}` },
      proposal: { ...source.proposal, decision: 'blank' as Proposal['decision'] },
      resolution: { status: 'assigned', studentId, documentType },
    }));
    setItems(current => current.flatMap(item => (item.cert.key === key ? copies : [item])));
    setShareKey(null);
    setOpenKey(null);
    setNotice(`${studentIds.length} ${studentIds.length === 1 ? 'copy was' : 'copies were'} created from ${source.cert.source}: one for each person you chose, each with its own ID and QR code.`);
  }

  function leaveOutAllUnmatched() {
    setItems(current => current.map(item => (item.resolution.status === 'pending' ? { ...item, resolution: { ...item.resolution, status: 'excluded' as const, studentId: null } } : item)));
    setOpenKey(null);
    setLeaveAllOpen(false);
  }

  function openItem(key: string, mode: 'review' | 'edit') {
    setOpenKey(key);
    setOpenMode(mode);
    setFilter('all');
  }

  function excludeOthers(studentId: string, documentType: string, keepKey: string) {
    setItems(current => current.map(item => {
      if (item.cert.key === keepKey) return { ...item, resolution: { status: 'confirmed', studentId, documentType } };
      if (item.resolution.studentId === studentId && item.resolution.documentType === documentType && item.resolution.status !== 'excluded') {
        return { ...item, resolution: { ...item.resolution, status: 'excluded', studentId: null } };
      }
      return item;
    }));
    setOpenKey(null);
    setReviewedKeys([]);
  }

  function assignInOrder() {
    setItems(current => {
      const next = current.map(item => ({ ...item, resolution: { ...item.resolution } }));
      const used = new Set(next.filter(isReady).map(item => `${item.resolution.studentId}|${item.resolution.documentType}`));
      next.filter(item => item.proposal.decision === 'blank' && item.resolution.status === 'pending').forEach(blank => {
        const person = recipients.find(candidate => !used.has(`${candidate.studentId}|${blank.resolution.documentType}`));
        if (!person) return;
        used.add(`${person.studentId}|${blank.resolution.documentType}`);
        blank.resolution = { status: 'assigned', studentId: person.studentId, documentType: blank.resolution.documentType };
      });
      return next;
    });
    setOrderOpen(false);
    setOpenKey(null);
    setReviewedKeys([]);
  }

  function analyse(nextCerts: Cert[], people: RegisterStudent[]) {
    const proposals = analyseCertificates(
      nextCerts.map(cert => ({ source: cert.source, text: cert.text, hash: cert.hash })),
      people,
    );
    const nextItems = nextCerts.map((cert, index) => ({ cert, proposal: proposals[index], resolution: initialResolution(proposals[index]) }));
    setItems(nextItems);
    setFilter('all');
    setOpenKey(nextItems.find(item => item.resolution.status === 'pending')?.cert.key ?? null);
    setOpenMode(nextItems.some(item => item.resolution.status === 'pending') ? 'edit' : 'review');
    setReviewedKeys([]);
    setPhase('batch');
  }

  async function ingest(files: File[]) {
    if (files.length === 0) return;
    setReading(true);
    setNotice('');
    const next: Cert[] = [];
    let skipped = 0;
    for (const file of files) {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.zip') || file.type === 'application/zip' || file.type === 'application/x-zip-compressed') {
        try {
          const packed = filesFromZip(new Uint8Array(await file.arrayBuffer()));
          if (packed.length === 0) skipped += 1;
          for (const entry of packed) {
            const textFile = entry.name.toLowerCase().endsWith('.txt');
            const text = textFile ? new TextDecoder().decode(entry.bytes) : readPdfLiterals(entry.bytes);
            const bytes = textFile ? buildTextPdf(text.split(/\r?\n/)) : entry.bytes;
            next.push(await makeCert(entry.name, bytes, text));
          }
        } catch {
          skipped += 1;
        }
      } else if (lower.endsWith('.pdf') || file.type === 'application/pdf') {
        const bytes = new Uint8Array(await file.arrayBuffer());
        next.push(await makeCert(file.name, bytes, readPdfLiterals(bytes)));
      } else if (lower.endsWith('.txt')) {
        const text = await file.text();
        next.push(await makeCert(file.name, buildTextPdf(text.split(/\r?\n/)), text));
      } else {
        skipped += 1;
      }
    }
    certs.forEach(cert => URL.revokeObjectURL(cert.url));
    const people = getStudents();
    setRecipients(people);
    setCerts(next);
    setReading(false);
    setNotice(skipped > 0 ? `${skipped} file${skipped === 1 ? ' was' : 's were'} skipped. Use a PDF or a zip of PDFs.` : '');
    if (next.length > 0) analyse(next, people);
  }

  async function loadPrepared() {
    setReading(true);
    const next: Cert[] = [];
    for (const item of PREPARED_CERTIFICATES) {
      next.push(await makeCert(item.source, buildTextPdf(item.lines), item.lines.join('\n')));
    }
    certs.forEach(cert => URL.revokeObjectURL(cert.url));
    const people = getStudents();
    setRecipients(people);
    setBatchName('Completion certificates');
    setCerts(next);
    setReading(false);
    analyse(next, people);
  }

  function downloadSampleZip() {
    const files: Record<string, Uint8Array> = {};
    PREPARED_CERTIFICATES.forEach(item => {
      files[item.source] = buildTextPdf(item.lines);
    });
    downloadBlob(buildZip(files), 'completion-certificates.zip', 'application/zip');
  }

  function approve() {
    if (platform.maintenance) {
      setNotice('The platform is in maintenance mode, so issuing is paused. Verification still works. Try again when maintenance ends.');
      return;
    }
    let created: Credential[];
    try {
      created = issueCredentials(readyItems.map(item => {
        const person = personById(item.resolution.studentId);
        return {
          holderId: person?.id ?? '',
          holder: person?.name ?? 'Unknown',
          email: person?.email ?? '',
          studentId: person?.studentId ?? '',
          type: item.resolution.documentType,
          program: person?.program ?? '',
          department: person?.department ?? '',
        };
      }), 'Dr. Jean-Paul Habimana', { stamp: { position: qrPosition, size: qrSize } });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The batch could not be issued.');
      return;
    }
    const year = new Date().getFullYear();
    const today = new Date().toISOString().slice(0, 10);
    const sourceFiles = readyItems.map(item => item.cert.source);
    const records = created.map((credential, index) => ({
      documentId: credential.id,
      name: credential.holder,
      studentId: credential.studentId,
      email: credential.email,
      type: credential.type,
      file: sourceFiles[index],
      hash: credential.hash,
    }));
    publishIssued(created.map(credential => ({
      id: credential.id,
      holderId: credential.holderId,
      holder: credential.holder,
      email: credential.email.toLowerCase(),
      studentId: credential.studentId,
      type: credential.type,
      program: credential.program,
      department: credential.department,
      issueYear: year,
      issueDate: today,
      status: 'verified' as const,
      grade: null,
      hash: credential.hash,
    })));
    setRecords(records);
    setCreatedCredentials(created);
    setChosenIds(created.map(credential => credential.id));
    setPhase('done');
  }

  const chosen = createdCredentials.filter(credential => chosenIds.includes(credential.id));

  function downloadPrintPdf() {
    const sorted = [...chosen].sort((left, right) => left.holder.localeCompare(right.holder));
    if (sorted.length === 0) return;
    downloadBlob(buildCombinedPdf(sorted.map(credential => credentialPage(credential))), `${batchName.replace(/[^A-Za-z0-9]+/g, '_')}_to_print.pdf`, 'application/pdf');
    setDownloadNote(`Your PDF with ${sorted.length} document${sorted.length === 1 ? '' : 's'} is ready, sorted by name. Open it and print it from your PDF viewer.`);
  }

  function downloadRecordsZip() {
    if (chosen.length === 0) return;
    const files: Record<string, Uint8Array> = {};
    chosen.forEach(credential => { files[`${credential.id}_${credential.holder.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '_')}.pdf`] = credentialFileBytes(credential); });
    downloadBlob(buildZip(files), `${batchName.replace(/[^A-Za-z0-9]+/g, '_')}_stamped_documents.zip`, 'application/zip');
    setDownloadNote(`Your ZIP with ${chosen.length} document${chosen.length === 1 ? '' : 's'} was downloaded. Each file can be verified on the public Verify page.`);
  }

  function downloadOne(credential: Credential) {
    downloadBlob(credentialFileBytes(credential), `${credential.id}.pdf`, 'application/pdf');
  }

  function toggleChosen(id: string) {
    setChosenIds(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));
  }

  function reset() {
    certs.forEach(cert => URL.revokeObjectURL(cert.url));
    setCerts([]);
    setItems([]);
    setRecords([]);
    setOpenKey(null);
    setReviewedKeys([]);
    setNotice('');
    setDownloadNote('');
    setCreatedCredentials([]);
    setChosenIds([]);
    setPhase('upload');
  }

  if (phase === 'done') {
    const everything = chosenIds.length === createdCredentials.length;
    return (
      <div className="max-w-4xl mx-auto">
        <div className="mb-5"><Stepper steps={STEPS} current={PHASE_STEP.done} /></div>
        <div className="bg-white border border-[#D7DEE7] rounded-2xl p-6">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-11 h-11 rounded-full bg-[#F0FDF4] flex items-center justify-center">
              <Icon name="check-circle" size={22} className="text-[#16A34A]" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-[#082F4D]">{records.length} documents generated</h2>
              <p className="text-sm text-[#6B7A8D]">Each one has its own ID, signature and QR code, and is now on its holder's account. Choose what to download.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="flex items-center gap-2 text-sm font-semibold text-[#082F4D]">
              <input type="checkbox" checked={everything} onChange={() => setChosenIds(everything ? [] : createdCredentials.map(credential => credential.id))} />
              {everything ? 'All selected' : `${chosenIds.length} of ${records.length} selected`}
            </label>
            <div className="flex gap-2">
              <button onClick={() => setChosenIds(createdCredentials.map(credential => credential.id))} className="text-xs font-semibold text-[#0A5FA3] hover:underline">Select all</button>
              <button onClick={() => setChosenIds([])} className="text-xs font-semibold text-[#6B7A8D] hover:underline">Clear</button>
            </div>
          </div>
          <div className="border border-[#D7DEE7] rounded-xl overflow-hidden max-h-96 overflow-y-auto">
            {createdCredentials.map(credential => (
              <div key={credential.id} className="px-4 py-3 border-b border-[#EEF2F7] last:border-b-0 flex items-center gap-3">
                <input type="checkbox" aria-label={`Select ${credential.holder}`} checked={chosenIds.includes(credential.id)} onChange={() => toggleChosen(credential.id)} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-[#082F4D]">{credential.holder}</p>
                  <p className="text-xs text-[#6B7A8D] mt-0.5 truncate">{credential.type} · {credential.email}</p>
                </div>
                <code className="text-xs font-mono text-[#0A5FA3] hidden sm:block">{credential.id}</code>
                <button onClick={() => downloadOne(credential)} className="text-xs font-semibold text-[#0A5FA3] hover:underline whitespace-nowrap">Download PDF</button>
              </div>
            ))}
          </div>
          <div className="mt-5 space-y-2">
            <div className="flex flex-wrap gap-2">
              <Button onClick={downloadRecordsZip} disabled={chosen.length === 0}>Download {everything ? 'all' : 'selected'} as ZIP ({chosen.length})</Button>
              <Button variant="outline" onClick={downloadPrintPdf} disabled={chosen.length === 0}>One PDF to print ({chosen.length})</Button>
            </div>
            {chosen.length === 0 && <p className="text-xs text-[#6B7A8D]">Tick at least one document to download.</p>}
            {downloadNote && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{downloadNote}</p>}
          </div>
          <div className="mt-5 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate('inst-credentials')}>Open the register</Button>
            <Button variant="outline" onClick={() => navigate('holder-login')}>Open a holder account</Button>
            <Button variant="ghost" onClick={reset}>Start another batch</Button>
          </div>
        </div>
      </div>
    );
  }

  const previewIds = readyItems.map((_, index) => `KLI-CRT-${new Date().getFullYear()}-${String(platform.seq + index).padStart(6, '0')}`);
  const opened = items.find(item => item.cert.key === openKey) ?? null;

  return (
    <div className="max-w-6xl mx-auto">
      <PageHeader
        title="Bulk issuance"
        description="Upload the certificates, match them to people, add a QR code to each, preview the result, then download."
        action={<Button variant="outline" onClick={() => navigate('inst-upload')}>Issue one document</Button>}
      />

      <div className="mb-5"><Stepper steps={STEPS} current={PHASE_STEP[phase]} /></div>

      {platform.maintenance && <div className="mb-4"><Alert type="warning" message="Maintenance mode is on: you can prepare a batch, but issuing is paused until the platform administrator ends maintenance. Verification stays online." /></div>}
      {notice && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p>}

      {phase === 'upload' && (
        <section
          onClick={() => inputRef.current?.click()}
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            void ingest(Array.from(event.dataTransfer.files));
          }}
          className="bg-white border-2 border-dashed border-[#D7DEE7] rounded-2xl px-6 py-14 text-center cursor-pointer hover:border-[#0A5FA3]"
        >
          <Icon name="upload" size={28} className="text-[#0A5FA3] mx-auto mb-3" />
          <p className="text-lg font-semibold text-[#082F4D]">Drop the certificates</p>
          <p className="text-sm text-[#6B7A8D] mt-1">One PDF, many PDFs, or a zip. People must already be on the student register.</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2" onClick={event => event.stopPropagation()}>
            <Button onClick={() => void loadPrepared()} disabled={reading}>{reading ? 'Reading…' : 'Open the prepared batch'}</Button>
            <Button variant="outline" onClick={downloadSampleZip}>Download a sample zip</Button>
            <Button variant="ghost" onClick={() => navigate('inst-holders')}>Student register</Button>
          </div>
        </section>
      )}

      {phase === 'batch' && (
        <section className="space-y-4">
          <div className="bg-white border border-[#D7DEE7] rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <input
                value={batchName}
                onChange={event => setBatchName(event.target.value)}
                aria-label="Batch name"
                className="w-56 text-sm font-semibold text-[#082F4D] border border-[#D7DEE7] rounded-lg px-3 py-1.5"
              />
              <div className="flex flex-wrap items-center gap-2 text-sm">
              <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>All {items.length}</FilterChip>
              <FilterChip active={filter === 'attention'} onClick={() => setFilter('attention')}>Needs a choice {pending.length}</FilterChip>
              <FilterChip active={filter === 'ready'} onClick={() => setFilter('ready')}>Ready {readyItems.length}</FilterChip>
              <FilterChip active={filter === 'out'} onClick={() => setFilter('out')}>Left out {leftOut.length}</FilterChip>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {blanksWaiting.length > 0 && (
                <Button variant="outline" onClick={() => setOrderOpen(true)}>Assign unnamed files in list order</Button>
              )}
              {pending.length > 0 && <Button variant="outline" onClick={() => setLeaveAllOpen(true)}>Leave out the {pending.length} unmatched</Button>}
              <Button
                disabled={!canPreview}
                onClick={() => { setPreviewIndex(0); setPhase('qr'); }}
              >
                Add QR codes →
              </Button>
            </div>
          </div>

          {pending.length > 0 && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-[#92400E]">
              <strong>{pending.length} certificate{pending.length === 1 ? '' : 's'} could not be matched with certainty.</strong> To go on to the QR step, choose the person for each one, or leave it out of this batch. If one certificate is meant for many people (for example a general certificate with no name), use “Same for many”. You can bring a left-out file back later with “Put back”.
            </p>
          )}

          <div className="bg-white border border-[#D7DEE7] rounded-2xl overflow-hidden">
            {visible.length === 0 && <p className="px-4 py-8 text-sm text-center text-[#6B7A8D]">Nothing in this group.</p>}
            {visible.map(item => {
              const person = personById(item.resolution.studentId);
              const open = opened?.cert.key === item.cert.key;
              const reviewed = reviewedKeys.includes(item.cert.key);
              return (
                <div key={item.cert.key} className="border-b border-[#EEF2F7] last:border-b-0">
                  <div className={`px-4 py-3 flex items-center gap-3 ${open ? 'bg-[#F8FBFF]' : ''}`}>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(item)}`}>{statusLabel(item)}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#082F4D] truncate">
                        {person?.name || problemTitle(item)}
                        {reviewed && <span className="ml-2 text-xs font-semibold text-[#166534]">Reviewed</span>}
                      </p>
                      <p className="text-xs text-[#6B7A8D] truncate mt-0.5">
                        {person ? `${person.studentId} · ${person.email} · ` : ''}{item.resolution.documentType} · {item.cert.source}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {item.resolution.status === 'pending' ? (
                        <>
                          <Button size="sm" variant={open ? 'secondary' : 'primary'} onClick={() => openItem(item.cert.key, 'edit')}>Choose person</Button>
                          <Button size="sm" variant="outline" onClick={() => setShareKey(item.cert.key)}>Same for many</Button>
                          <Button size="sm" variant="ghost" onClick={() => leaveOutNow(item.cert.key)}>Leave out</Button>
                        </>
                      ) : item.resolution.status === 'excluded' ? (
                        <>
                          <Button size="sm" variant="outline" onClick={() => putBack(item.cert.key)}>{item.proposal.decision === 'duplicate-file' ? 'Keep this copy' : 'Put back'}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setShareKey(item.cert.key)}>Same for many</Button>
                        </>
                      ) : (
                        <>
                          <Button size="sm" variant={open && openMode === 'review' ? 'secondary' : 'outline'} onClick={() => openItem(item.cert.key, 'review')}>Review</Button>
                          <Button size="sm" variant={open && openMode === 'edit' ? 'secondary' : 'outline'} onClick={() => openItem(item.cert.key, 'edit')}>Edit</Button>
                          <Button size="sm" variant="ghost" onClick={() => leaveOutNow(item.cert.key)}>Leave out</Button>
                        </>
                      )}
                    </div>
                  </div>
                  {open && (
                    <Decision
                      item={item}
                      mode={openMode}
                      reviewed={reviewed}
                      people={recipients}
                      taken={(studentId, documentType) => takenByOther(studentId, documentType, item.cert.key)}
                      onKeep={(studentId, documentType) => {
                        const wasPending = item.resolution.status === 'pending';
                        update(item.cert.key, {
                          status: item.proposal.decision === 'blank' ? 'assigned' : 'confirmed',
                          studentId,
                          documentType,
                        });
                        if (!wasPending) {
                          setOpenMode('review');
                          return;
                        }
                        const next = pending.find(other => other.cert.key !== item.cert.key);
                        setOpenKey(next?.cert.key ?? item.cert.key);
                        setOpenMode(next ? 'edit' : 'review');
                      }}
                      onType={documentType => update(item.cert.key, { ...item.resolution, documentType })}
                      onLeaveOut={() => {
                        update(item.cert.key, { status: 'excluded', studentId: null, documentType: item.resolution.documentType });
                        setOpenKey(null);
                      }}
                      onUseInstead={() => {
                        if (item.proposal.studentId) excludeOthers(item.proposal.studentId, item.resolution.documentType, item.cert.key);
                      }}
                      onMarkReviewed={() => setReviewedKeys(current => current.includes(item.cert.key) ? current : [...current, item.cert.key])}
                      onStartEdit={() => setOpenMode('edit')}
                    />
                  )}
                </div>
              );
            })}
          </div>

          <button type="button" className="text-sm font-semibold text-[#6B7A8D]" onClick={reset}>Upload different files</button>
        </section>
      )}

      {phase === 'qr' && (
        <QrStep
          items={readyItems}
          personById={personById}
          previewIds={previewIds}
          qrPosition={qrPosition}
          onQrPosition={chooseQrPosition}
          qrSize={qrSize}
          onQrSize={chooseQrSize}
          onBack={() => setPhase('batch')}
          onNext={() => { setPreviewIndex(0); setPhase('preview'); }}
        />
      )}

      {phase === 'preview' && (
        <Preview
          batchName={batchName}
          readyItems={readyItems}
          leftOut={leftOut}
          index={previewIndex}
          setIndex={setPreviewIndex}
          personById={personById}
          onBack={() => setPhase('batch')}
          qrPosition={qrPosition}
          qrSize={qrSize}
          previewIds={previewIds}
          onChangeQr={() => setPhase('qr')}
          onApprove={approve}
          reviewedKeys={reviewedKeys}
          onMarkReviewed={key => setReviewedKeys(current => current.includes(key) ? current : [...current, key])}
          onEdit={key => { openItem(key, 'edit'); setPhase('batch'); }}
        />
      )}

      <input ref={inputRef} type="file" multiple accept=".pdf,.txt,.zip,application/pdf,application/zip" className="hidden" onChange={event => { void ingest(Array.from(event.target.files ?? [])); event.target.value = ''; }} />

      {shareKey && (() => {
        const source = items.find(item => item.cert.key === shareKey);
        return source ? (
          <ShareDialog
            fileName={source.cert.source}
            people={recipients}
            initialType={source.resolution.documentType}
            isTaken={(studentId, documentType) => takenByOther(studentId, documentType, source.cert.key)}
            onClose={() => setShareKey(null)}
            onConfirm={(studentIds, documentType) => giveToPeople(source.cert.key, studentIds, documentType)}
          />
        ) : null;
      })()}

      {leaveAllOpen && (
        <Modal title="Leave out the unmatched certificates" onClose={() => setLeaveAllOpen(false)}
          actions={<><Button variant="outline" onClick={() => setLeaveAllOpen(false)}>Cancel</Button><Button onClick={leaveOutAllUnmatched}>Leave out {pending.length}</Button></>}>
          <p className="text-sm text-[#6B7A8D] mb-3">These files will not be issued in this batch. They stay in the list under “Left out”, and you can put any of them back.</p>
          <ul className="max-h-48 overflow-y-auto space-y-1 text-sm text-[#0C1B2A]">{pending.map(item => <li key={item.cert.key} className="font-mono text-xs">{item.cert.source}</li>)}</ul>
        </Modal>
      )}

      {orderOpen && (
        <Modal
          title="Assign unnamed files in list order"
          onClose={() => setOrderOpen(false)}
          actions={(
            <>
              <Button variant="outline" onClick={() => setOrderOpen(false)}>Cancel</Button>
              <Button onClick={assignInOrder}>Assign in this order</Button>
            </>
          )}
        >
          <p className="text-sm text-[#4A5A6D]">Each unnamed certificate is paired with the next registered person who does not already have that type. This happens only because you confirm it here.</p>
        </Modal>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-sm font-semibold ${active ? 'bg-[#0A5FA3] text-white' : 'bg-[#F4F6F8] text-[#4A5A6D]'}`}
    >
      {children}
    </button>
  );
}

function Decision({
  item, mode, reviewed, people, taken, onKeep, onType, onLeaveOut, onUseInstead, onMarkReviewed, onStartEdit,
}: {
  item: Item;
  mode: 'review' | 'edit';
  reviewed: boolean;
  people: RegisterStudent[];
  taken: (studentId: string, documentType: string) => boolean;
  onKeep: (studentId: string, documentType: string) => void;
  onType: (documentType: string) => void;
  onLeaveOut: () => void;
  onUseInstead: () => void;
  onMarkReviewed: () => void;
  onStartEdit: () => void;
}) {
  const [query, setQuery] = useState('');
  const documentType = item.resolution.documentType;
  const person = people.find(candidate => candidate.studentId === item.resolution.studentId) ?? null;
  const suggested = item.proposal.alternatives.length > 0
    ? item.proposal.alternatives
    : item.proposal.studentId
      ? [{ studentId: item.proposal.studentId, name: item.proposal.studentName || '' }]
      : [];
  const suggestedIds = new Set(suggested.map(choice => choice.studentId));
  const needle = query.trim().toLowerCase();
  const searched = people.filter(candidate => {
    if (suggestedIds.has(candidate.studentId)) return false;
    if (!needle) return people.length <= 8;
    return `${candidate.name} ${candidate.studentId} ${candidate.email}`.toLowerCase().includes(needle);
  }).slice(0, 8);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 px-4 pb-4">
      <iframe title={item.cert.source} src={item.cert.url} className="w-full h-[460px] rounded-xl border border-[#D7DEE7] bg-[#F4F6F8]" />
      <div className="min-w-0">
        {mode === 'review' ? (
          <div>
            <p className="text-lg font-bold text-[#082F4D]">{person?.name || problemTitle(item)}</p>
            <p className="text-sm text-[#6B7A8D] mt-1">
              {person ? `${person.studentId} · ${person.email}` : 'Not paired yet'}
            </p>
            <p className="text-sm text-[#4A5A6D] mt-3">{documentType}</p>
            <p className="text-sm text-[#4A5A6D] mt-2">
              The certificate says <strong className="text-[#082F4D]">{item.proposal.extractedName || 'no name'}</strong>
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant={reviewed ? 'secondary' : 'primary'} onClick={onMarkReviewed}>{reviewed ? 'Reviewed' : 'Mark as reviewed'}</Button>
              {item.proposal.decision !== 'duplicate-file' && <Button variant="outline" onClick={onStartEdit}>Edit this certificate</Button>}
            </div>
          </div>
        ) : (
          <div>
            <p className="text-lg font-bold text-[#082F4D]">{person ? 'Edit this certificate' : problemTitle(item)}</p>
            {person && <p className="text-sm text-[#6B7A8D] mt-1">Currently paired with {person.name} · {person.studentId}</p>}
            <p className="text-sm text-[#4A5A6D] mt-2">
              The certificate says <strong className="text-[#082F4D]">{item.proposal.extractedName || 'no name'}</strong>
              {item.proposal.extractedId ? ` · ${item.proposal.extractedId}` : ''}
            </p>
            {item.proposal.decision !== 'duplicate-file' && (
              <label className="block mt-4">
                <span className="text-xs font-semibold text-[#6B7A8D]">Certificate type</span>
                <select
                  className="mt-1 w-full text-sm border border-[#D7DEE7] rounded-lg px-3 py-2 bg-white"
                  value={CERTIFICATE_TYPES.includes(documentType) ? documentType : ''}
                  onChange={event => {
                    const nextType = event.target.value;
                    if (item.resolution.studentId && taken(item.resolution.studentId, nextType)) return;
                    onType(nextType);
                  }}
                >
                  {!CERTIFICATE_TYPES.includes(documentType) && <option value="">Choose the type</option>}
                  {CERTIFICATE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
            )}
            <div className="mt-4 space-y-2">
              {item.proposal.decision !== 'duplicate-file' && suggested.map(choice => {
                const match = people.find(candidate => candidate.studentId === choice.studentId);
                if (!match) return null;
                return (
                  <PersonButton key={match.studentId} person={match} disabled={taken(match.studentId, documentType)} selected={match.studentId === item.resolution.studentId} onClick={() => onKeep(match.studentId, documentType)} />
                );
              })}
              {item.proposal.decision !== 'duplicate-file' && (
                <input
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Search name, student ID, or email"
                  className="w-full text-sm border border-[#D7DEE7] rounded-lg px-3 py-2"
                />
              )}
              {searched.map(match => (
                <PersonButton key={match.studentId} person={match} disabled={taken(match.studentId, documentType)} selected={match.studentId === item.resolution.studentId} onClick={() => onKeep(match.studentId, documentType)} />
              ))}
              {item.proposal.studentId && taken(item.proposal.studentId, documentType) && (
                <Button className="w-full" onClick={onUseInstead}>Use this file instead</Button>
              )}
              {item.proposal.decision === 'duplicate-file' && (
                <Button className="w-full" onClick={onLeaveOut}>Remove this copy</Button>
              )}
            </div>
            {item.proposal.decision !== 'duplicate-file' && (
              <button type="button" className="mt-4 text-sm font-semibold text-[#6B7A8D]" onClick={onLeaveOut}>Leave this file out</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function PersonButton({ person, disabled, selected, onClick }: { person: RegisterStudent; disabled: boolean; selected?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`w-full text-left rounded-xl border px-4 py-3 disabled:opacity-40 ${selected ? 'border-[#0A5FA3] bg-[#F8FBFF]' : 'border-[#D7DEE7] hover:border-[#0A5FA3] hover:bg-[#F8FBFF]'}`}
    >
      <span className="block text-base font-semibold text-[#082F4D]">{person.name}</span>
      <span className="block text-xs text-[#6B7A8D] mt-0.5">{person.studentId} · {person.email || 'No email on the register'}</span>
    </button>
  );
}

function Preview({
  batchName, readyItems, leftOut, index, setIndex, personById, onBack, onApprove, reviewedKeys, onMarkReviewed, onEdit, qrPosition, qrSize, previewIds, onChangeQr,
}: {
  qrPosition: QrPosition;
  qrSize: QrSize;
  previewIds: string[];
  onChangeQr: () => void;
  batchName: string;
  readyItems: Item[];
  leftOut: Item[];
  index: number;
  setIndex: (index: number) => void;
  personById: (studentId: string | null) => RegisterStudent | null;
  onBack: () => void;
  onApprove: () => void;
  reviewedKeys: string[];
  onMarkReviewed: (key: string) => void;
  onEdit: (key: string) => void;
}) {
  const safeIndex = Math.min(index, Math.max(readyItems.length - 1, 0));
  const current = readyItems[safeIndex];
  const person = current ? personById(current.resolution.studentId) : null;
  const reviewedCount = readyItems.filter(item => reviewedKeys.includes(item.cert.key)).length;

  return (
    <section className="bg-white border border-[#D7DEE7] rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#D7DEE7] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#082F4D]">Preview the documents</h2>
          <p className="text-sm text-[#6B7A8D] mt-0.5">{readyItems.length} documents in {batchName}, each with its own QR code. {reviewedCount} checked. Nothing is issued until you press Generate.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onChangeQr}>← QR position</Button>
          <Button onClick={onApprove} disabled={readyItems.length === 0}>Generate {readyItems.length} documents</Button>
        </div>
      </div>
      <div className="px-5 py-3 border-b border-[#EEF2F7] flex flex-wrap items-center justify-between gap-2 text-sm text-[#6B7A8D]">
        <span>QR code position: <strong className="text-[#082F4D]">{QR_POSITIONS.find(position => position.id === qrPosition)?.label}</strong>, size {qrSize}. Applied to every document.</span>
        <button onClick={onChangeQr} className="text-xs font-semibold text-[#0A5FA3] hover:underline">Change</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F8FAFC] text-xs text-[#6B7A8D]">
            <tr>
              <th className="px-4 py-2 font-semibold">Person</th>
              <th className="px-4 py-2 font-semibold">Student ID</th>
              <th className="px-4 py-2 font-semibold">Email</th>
              <th className="px-4 py-2 font-semibold">Certificate</th>
              <th className="px-4 py-2 font-semibold">File</th>
              <th className="px-4 py-2 font-semibold"> </th>
            </tr>
          </thead>
          <tbody>
            {readyItems.map((item, row) => {
              const holder = personById(item.resolution.studentId);
              const selected = row === safeIndex;
              const reviewed = reviewedKeys.includes(item.cert.key);
              return (
                <tr
                  key={item.cert.key}
                  onClick={() => setIndex(row)}
                  className={`cursor-pointer border-t border-[#EEF2F7] ${selected ? 'bg-[#EEF8FF]' : 'hover:bg-[#F8FAFC]'}`}
                >
                  <td className="px-4 py-3 font-semibold text-[#082F4D]">
                    {holder?.name}
                    {reviewed && <span className="ml-2 text-xs font-semibold text-[#166534]">Reviewed</span>}
                  </td>
                  <td className="px-4 py-3 text-[#4A5A6D]">{holder?.studentId}</td>
                  <td className="px-4 py-3 text-[#4A5A6D]">{holder?.email}</td>
                  <td className="px-4 py-3 text-[#4A5A6D]">{item.resolution.documentType}</td>
                  <td className="px-4 py-3 text-[#6B7A8D]">{item.cert.source}</td>
                  <td className="px-4 py-3">
                    <Button size="sm" variant="outline" onClick={() => onEdit(item.cert.key)}>Edit</Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {current && (
        <div className="border-t border-[#D7DEE7] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <p className="text-sm font-semibold text-[#082F4D]">{person?.name} · {current.resolution.documentType}</p>
            <div className="flex gap-2">
              <Button size="sm" variant={reviewedKeys.includes(current.cert.key) ? 'secondary' : 'primary'} onClick={() => onMarkReviewed(current.cert.key)}>
                {reviewedKeys.includes(current.cert.key) ? 'Reviewed' : 'Mark as reviewed'}
              </Button>
              <Button size="sm" variant="outline" onClick={() => onEdit(current.cert.key)}>Edit</Button>
            </div>
          </div>
          {(() => {
            const page = pageFor(person, current.resolution.documentType, previewIds[safeIndex] ?? '', qrPosition, qrSize);
            return (
              <div className="mx-auto max-w-2xl">
                <PaperPreview lines={page.lines} footer={page.footer} qr={page.qr} />
                <div className="mt-2 flex items-center justify-between text-xs text-[#6B7A8D]">
                  <span>Document {safeIndex + 1} of {readyItems.length} · from <code>{current.cert.source}</code></span>
                  <a href={current.cert.url} target="_blank" rel="noreferrer" className="font-semibold text-[#0A5FA3] hover:underline">Open the original file</a>
                </div>
              </div>
            );
          })()}
        </div>
      )}
      {leftOut.length > 0 && (
        <p className="px-5 py-3 border-t border-[#EEF2F7] text-xs text-[#6B7A8D]">
          Not in this batch: {leftOut.map(item => item.cert.source).join(', ')}
        </p>
      )}
    </section>
  );
}


/** The page as it will be issued, for the on-screen preview. */
function pageFor(person: RegisterStudent | null, documentType: string, id: string, position: QrPosition, size: QrSize) {
  return credentialPage({
    id,
    holder: person?.name ?? 'Holder name',
    studentId: person?.studentId ?? '',
    type: documentType,
    program: person?.program ?? '',
    grade: null,
    issueDate: new Date().toISOString(),
    stamp: { position, size },
  });
}

function QrStep({
  items, personById, previewIds, qrPosition, onQrPosition, qrSize, onQrSize, onBack, onNext,
}: {
  items: Item[];
  personById: (studentId: string | null) => RegisterStudent | null;
  previewIds: string[];
  qrPosition: QrPosition;
  onQrPosition: (position: QrPosition) => void;
  qrSize: QrSize;
  onQrSize: (size: QrSize) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [sample, setSample] = useState(0);
  const index = Math.min(sample, Math.max(items.length - 1, 0));
  const item = items[index];
  const person = item ? personById(item.resolution.studentId) : null;

  return (
    <section className="bg-white border border-[#D7DEE7] rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#D7DEE7] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#082F4D]">Add a QR code to every document</h2>
          <p className="text-sm text-[#6B7A8D] mt-0.5">Each of the {items.length} documents gets its own unique QR code and ID. Choose where the stamp goes; it is applied to all of them.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onBack}>← Back to matching</Button>
          <Button onClick={onNext} disabled={items.length === 0}>Preview documents →</Button>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 p-5">
        <div>
          {(() => {
            const page = pageFor(person, item?.resolution.documentType ?? 'Certificate', previewIds[index] ?? '', qrPosition, qrSize);
            return <div className="mx-auto w-full max-w-[520px]"><PaperPreview lines={page.lines} footer={page.footer} qr={page.qr} /></div>;
          })()}
          <div className="mt-3 flex items-center justify-center gap-3 text-xs text-[#6B7A8D]">
            <button onClick={() => setSample(Math.max(0, index - 1))} disabled={index === 0} className="px-2 py-1 rounded border border-[#D7DEE7] disabled:opacity-40">← Previous</button>
            <span>Showing document {items.length ? index + 1 : 0} of {items.length}</span>
            <button onClick={() => setSample(Math.min(items.length - 1, index + 1))} disabled={index >= items.length - 1} className="px-2 py-1 rounded border border-[#D7DEE7] disabled:opacity-40">Next →</button>
          </div>
        </div>
        <div className="space-y-6">
          <div>
            <p className="text-sm font-semibold text-[#082F4D] mb-2">Position</p>
            <div className="grid grid-cols-2 gap-3">
              {QR_POSITIONS.map(position => (
                <button key={position.id} type="button" aria-pressed={qrPosition === position.id} onClick={() => onQrPosition(position.id)}
                  className={`rounded-xl border-2 p-3 text-left transition ${qrPosition === position.id ? 'border-[#0A5FA3] bg-[#EEF8FF]' : 'border-[#D7DEE7] hover:border-[#0A5FA3]/40'}`}>
                  <div className="relative mx-auto h-20 w-14 rounded border border-[#C9D3DF] bg-white">
                    <span className={`absolute ${CORNER_CLASS[position.id].replace('top-3', 'top-1').replace('bottom-3', 'bottom-1').replace('left-3', 'left-1').replace('right-3', 'right-1')} h-3 w-3 rounded-sm ${qrPosition === position.id ? 'bg-[#0A5FA3]' : 'bg-[#9BA8B5]'}`} />
                  </div>
                  <p className={`mt-2 text-center text-xs font-semibold ${qrPosition === position.id ? 'text-[#0A5FA3]' : 'text-[#6B7A8D]'}`}>{position.label}</p>
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-sm font-semibold text-[#082F4D] mb-2">Size</p>
            <div className="flex gap-2">
              {SIZE_OPTIONS.map(option => (
                <button key={option.id} type="button" aria-pressed={qrSize === option.id} onClick={() => onQrSize(option.id)}
                  className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold ${qrSize === option.id ? 'border-[#0A5FA3] bg-[#EEF8FF] text-[#0A5FA3]' : 'border-[#D7DEE7] text-[#6B7A8D]'}`}>{option.label}</button>
              ))}
            </div>
          </div>
          <p className="text-xs text-[#6B7A8D] rounded-lg bg-[#F4F6F8] p-3">The stamp keeps a margin from the page edge so it prints cleanly. If a corner would cover important content, pick another one; the change applies to every document.</p>
        </div>
      </div>
    </section>
  );
}


function ShareDialog({
  fileName, people, initialType, isTaken, onClose, onConfirm,
}: {
  fileName: string;
  people: RegisterStudent[];
  initialType: string;
  isTaken: (studentId: string, documentType: string) => boolean;
  onClose: () => void;
  onConfirm: (studentIds: string[], documentType: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [program, setProgram] = useState('all');
  const [type, setType] = useState(initialType);
  const [chosen, setChosen] = useState<string[]>([]);
  const programs = [...new Set(people.map(person => person.program).filter(Boolean))].sort();
  const shown = people.filter(person => (program === 'all' || person.program === program) && `${person.name} ${person.studentId} ${person.email}`.toLowerCase().includes(query.toLowerCase()));
  const selectable = shown.filter(person => !isTaken(person.id, type));
  const allShownChosen = selectable.length > 0 && selectable.every(person => chosen.includes(person.id));

  return (
    <Modal
      title="Give this certificate to several people"
      onClose={onClose}
      size="lg"
      actions={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={chosen.length === 0} onClick={() => onConfirm(chosen, type)}>Create {chosen.length || ''} {chosen.length === 1 ? 'document' : 'documents'}</Button></>}
    >
      <p className="text-sm text-[#6B7A8D] mb-3"><strong className="text-[#082F4D]">{fileName}</strong> will be issued once for each person you tick. Every person gets their own ID, signature and QR code.</p>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
        <input value={query} onChange={event => setQuery(event.target.value)} aria-label="Search people" placeholder="Search name, student ID or email" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm sm:col-span-1" />
        <select value={program} onChange={event => setProgram(event.target.value)} aria-label="Programme" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          <option value="all">Every programme</option>
          {programs.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <select value={type} onChange={event => { setType(event.target.value); setChosen([]); }} aria-label="Certificate type" className="px-3 py-2 border border-[#D7DEE7] rounded-lg text-sm bg-white">
          {CERTIFICATE_TYPES.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <div className="flex items-center justify-between mb-2 text-sm">
        <label className="flex items-center gap-2 font-semibold text-[#082F4D]">
          <input type="checkbox" checked={allShownChosen} onChange={() => setChosen(current => (allShownChosen ? current.filter(id => !selectable.some(person => person.id === id)) : [...new Set([...current, ...selectable.map(person => person.id)])]))} />
          {program === 'all' && !query ? 'Everyone on the register' : `Everyone shown (${selectable.length})`}
        </label>
        <span className="text-xs text-[#6B7A8D]">{chosen.length} selected</span>
      </div>
      <div className="max-h-72 overflow-y-auto border border-[#D7DEE7] rounded-xl divide-y divide-[#EEF2F7]">
        {shown.map(person => {
          const taken = isTaken(person.id, type);
          return (
            <label key={person.id} className={`flex items-center gap-3 px-3 py-2 text-sm ${taken ? 'opacity-50' : 'cursor-pointer hover:bg-[#F8FAFC]'}`}>
              <input type="checkbox" disabled={taken} checked={chosen.includes(person.id)} onChange={() => setChosen(current => (current.includes(person.id) ? current.filter(id => id !== person.id) : [...current, person.id]))} />
              <span className="flex-1 min-w-0"><span className="font-semibold text-[#082F4D]">{person.name}</span><span className="block text-xs text-[#6B7A8D] truncate">{person.studentId} · {person.program}</span></span>
              {taken && <span className="text-[11px] text-[#9BA8B5]">already has this type in the batch</span>}
            </label>
          );
        })}
        {shown.length === 0 && <p className="p-6 text-center text-sm text-[#9BA8B5]">Nobody matches.</p>}
      </div>
    </Modal>
  );
}
