// DDVS Demo Mock Data — all fictional for demonstration purposes

export const DEMO_INSTITUTION = {
  id: 'kli-001',
  name: 'Kigali Learning Institute',
  code: 'KLI',
  email: 'admin@kli.example.test',
  phone: '+250 788 000 001',
  website: 'www.kli.example.test',
  address: 'KG 7 Ave, Kigali, Rwanda',
  registrationNumber: 'RTB-EDU-2024-0041',
  status: 'approved',
  plan: 'Growth',
  trialEndDate: '2026-12-31',
  documentsUsed: 89,
  documentsLimit: 500,
};

export const DEMO_HOLDER = {
  id: 'hldr-001',
  name: 'Aline Mukamana',
  studentId: 'KLI-STU-2022-0047',
  email: 'aline.mukamana@example.test',
  phone: '+250 788 000 100',
  program: 'Business Information Technology',
  department: 'Faculty of Technology',
  enrollmentYear: 2022,
  graduationYear: 2026,
};

export const DEMO_CREDENTIALS = [
  {
    id: 'KLI-CRT-2026-001204',
    holder: 'Aline Mukamana',
    holderId: 'hldr-001',
    type: 'Academic Transcript',
    department: 'Faculty of Technology',
    program: 'Business Information Technology',
    issueDate: '2026-06-15',
    issueYear: 2026,
    status: 'verified',
    grade: 'Distinction',
    submittedBy: 'Eric Niyonzima',
    approvedBy: 'Dr. Jean-Paul Habimana',
  },
  {
    id: 'KLI-CRT-2026-001205',
    holder: 'Aline Mukamana',
    holderId: 'hldr-001',
    type: 'Degree Certificate',
    department: 'Faculty of Technology',
    program: 'Business Information Technology',
    issueDate: '2026-07-01',
    issueYear: 2026,
    status: 'pending',
    grade: 'First Class Honours',
    submittedBy: 'Eric Niyonzima',
    approvedBy: null,
  },
  {
    id: 'KLI-CRT-2025-000891',
    holder: 'Thierry Habimana',
    holderId: 'hldr-002',
    type: 'Certificate of Completion',
    department: 'Faculty of Business',
    program: 'Business Administration',
    issueDate: '2025-12-10',
    issueYear: 2025,
    status: 'verified',
    grade: 'Merit',
    submittedBy: 'Eric Niyonzima',
    approvedBy: 'Dr. Jean-Paul Habimana',
  },
  {
    id: 'KLI-CRT-2025-000892',
    holder: 'Marie-Claire Uwase',
    holderId: 'hldr-003',
    type: 'Academic Transcript',
    department: 'Faculty of Technology',
    program: 'Computer Science',
    issueDate: '2025-11-20',
    issueYear: 2025,
    status: 'revoked',
    grade: 'Pass',
    submittedBy: 'Eric Niyonzima',
    approvedBy: 'Dr. Jean-Paul Habimana',
    revokedReason: 'Duplicate record issued in error.',
  },
  {
    id: 'KLI-CRT-2026-001210',
    holder: 'Patrick Nkurunziza',
    holderId: 'hldr-004',
    type: 'Short Course Certificate',
    department: 'Continuing Education',
    program: 'Project Management Fundamentals',
    issueDate: null,
    issueYear: 2026,
    status: 'pending',
    grade: null,
    submittedBy: 'Eric Niyonzima',
    approvedBy: null,
  },
];

export const DEMO_HOLDERS = [
  { id: 'hldr-001', name: 'Aline Mukamana', studentId: 'KLI-STU-2022-0047', email: 'aline.mukamana@example.test', program: 'Business Information Technology', department: 'Faculty of Technology', credentials: 2, lastActivity: '2026-09-20' },
  { id: 'hldr-002', name: 'Thierry Habimana', studentId: 'KLI-STU-2021-0023', email: 'thierry.habimana@example.test', program: 'Business Administration', department: 'Faculty of Business', credentials: 1, lastActivity: '2025-12-10' },
  { id: 'hldr-003', name: 'Marie-Claire Uwase', studentId: 'KLI-STU-2022-0056', email: 'marieclaire.uwase@example.test', program: 'Computer Science', department: 'Faculty of Technology', credentials: 1, lastActivity: '2025-11-20' },
  { id: 'hldr-004', name: 'Patrick Nkurunziza', studentId: 'KLI-STU-2023-0012', email: 'patrick.nkurunziza@example.test', program: 'Project Management Fundamentals', department: 'Continuing Education', credentials: 1, lastActivity: '2026-09-15' },
  { id: 'hldr-005', name: 'Jean Claude Niyonzima', studentId: 'KLI-STU-2024-0008', email: 'jean.claude.niyonzima@example.test', program: 'Computer Science', department: 'Faculty of Technology', credentials: 0, lastActivity: '2026-10-01' },
  { id: 'hldr-006', name: 'Jean Claude Niyonzima', studentId: 'KLI-STU-2024-0019', email: 'jc.niyonzima@example.test', program: 'Business Administration', department: 'Faculty of Business', credentials: 0, lastActivity: '2026-10-01' },
];

export const DEMO_INSTITUTIONS = [
  { id: 'kli-001', name: 'Kigali Learning Institute', code: 'KLI', status: 'approved', plan: 'Growth', documentsIssued: 89, appliedDate: '2025-10-12', email: 'admin@kli.example.test', contact: 'Dr. Jean-Paul Habimana' },
  { id: 'rpu-002', name: 'Rwanda Polytechnic University', code: 'RPU', status: 'approved', plan: 'Institutional', documentsIssued: 1240, appliedDate: '2025-08-05', email: 'admin@rpu.example.test', contact: 'Prof. Françoise Nyirahabimana' },
  { id: 'gtt-003', name: 'Green Tech Training Centre', code: 'GTTC', status: 'pending', plan: null, documentsIssued: 0, appliedDate: '2026-09-18', email: 'info@gttc.example.test', contact: 'Emmanuel Bizimungu' },
  { id: 'eal-004', name: 'East Africa Leadership Academy', code: 'EALA', status: 'pending', plan: null, documentsIssued: 0, appliedDate: '2026-09-24', email: 'apply@eala.example.test', contact: 'Sylvie Nzeyimana' },
  { id: 'kbs-005', name: 'Kigali Business School', code: 'KBS', status: 'suspended', plan: 'Starter', documentsIssued: 12, appliedDate: '2025-09-01', email: 'admin@kbs.example.test', contact: 'Joseph Mugisha' },
];

export const DEMO_PAYMENTS = [
  { id: 'pmt-001', institution: 'Kigali Learning Institute', plan: 'Growth', interval: 'Monthly', amount: 30000, currency: 'RWF', reference: 'MOM-KLI-20260901', payer: 'Dr. Jean-Paul Habimana', submittedDate: '2026-09-01', status: 'pending' },
  { id: 'pmt-002', institution: 'Rwanda Polytechnic University', plan: 'Institutional', interval: 'Monthly', amount: 60000, currency: 'RWF', reference: 'BNK-RPU-20260815', payer: 'Finance Office RPU', submittedDate: '2026-08-15', status: 'confirmed' },
  { id: 'pmt-003', institution: 'Kigali Business School', plan: 'Starter', interval: 'Monthly', amount: 15000, currency: 'RWF', reference: 'MOM-KBS-20260920', payer: 'Joseph Mugisha', submittedDate: '2026-09-20', status: 'rejected', rejectReason: 'Reference number could not be verified with mobile money provider.' },
];

export const DEMO_ANNOUNCEMENTS = [
  { id: 'ann-001', title: 'System Maintenance — 5 October 2026', message: 'DDVS will be briefly unavailable on 5 October 2026 between 02:00 and 04:00 (CAT) for scheduled maintenance. Verification of existing documents will resume immediately after.', status: 'published', publishedDate: '2026-09-25', expiryDate: '2026-10-06' },
  { id: 'ann-002', title: 'New Bulk Upload Feature Available', message: 'Institutions can now upload multiple credentials at once using the Bulk Upload module. Download the updated CSV template from your dashboard.', status: 'published', publishedDate: '2026-09-10', expiryDate: null },
  { id: 'ann-003', title: 'Updated Terms of Service', message: 'Our Terms of Service have been updated. Institution administrators will be prompted to review and accept the updated terms on next login.', status: 'expired', publishedDate: '2026-07-01', expiryDate: '2026-08-01' },
];

export const DEMO_AUDIT_LOGS = [
  { id: 'aud-001', actor: 'Eric Niyonzima', role: 'Registrar', action: 'Credential Submitted', target: 'KLI-CRT-2026-001204', time: '2026-06-14 09:22:11', institution: 'KLI' },
  { id: 'aud-002', actor: 'Dr. Jean-Paul Habimana', role: 'Admin', action: 'Credential Approved', target: 'KLI-CRT-2026-001204', time: '2026-06-15 11:05:33', institution: 'KLI' },
  { id: 'aud-003', actor: 'system', role: 'System', action: 'QR Code Generated', target: 'KLI-CRT-2026-001204', time: '2026-06-15 11:05:35', institution: 'KLI' },
  { id: 'aud-004', actor: 'Public Verifier', role: 'Public', action: 'Document Verified', target: 'KLI-CRT-2026-001204', time: '2026-09-20 14:30:01', institution: 'KLI' },
  { id: 'aud-005', actor: 'admin@ddvs.example.test', role: 'Platform Admin', action: 'Institution Approved', target: 'KLI (kli-001)', time: '2025-10-15 10:00:00', institution: 'Platform' },
];

