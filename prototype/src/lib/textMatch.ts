export type RegisterPerson = { name: string; studentId: string };

export type IncomingDocument = { source: string; text: string; hash: string };

export type NameRelation = 'same' | 'typo' | 'partial' | 'different';

export type ProposalDecision =
  | 'matched'
  | 'review'
  | 'ambiguous'
  | 'unmatched'
  | 'blank'
  | 'duplicate-file'
  | 'already-has-certificate';

export type Alternative = {
  studentId: string;
  name: string;
  confidence: number;
  reason: string;
};

export type Proposal = {
  source: string;
  hash: string;
  extractedName: string | null;
  extractedId: string | null;
  documentType: string;
  decision: ProposalDecision;
  confidence: number;
  studentId: string | null;
  studentName: string | null;
  reason: string;
  alternatives: Alternative[];
};

const ALINE_LINES = [
  'Student ID: KLI-STU-2022-0047',
  'Name: Aline Mukamana',
  'Document: Certificate of Completion',
];

export const PREPARED_CERTIFICATES: { source: string; lines: string[] }[] = [
  { source: 'certificate_aline.pdf', lines: ALINE_LINES },
  { source: 'certificate_aline_degree.pdf', lines: ['Name: Aline Mukamana', 'Document: Degree Certificate'] },
  { source: 'certificate_jean_claude.pdf', lines: ['Name: JEAN-CLAUDE NIYONZIMA', 'Document: Certificate of Completion'] },
  { source: 'certificate_jean_short.pdf', lines: ['Name: Jean Niyonzima', 'Document: Certificate of Completion'] },
  { source: 'certificate_aline_typo.pdf', lines: ['Name: Aline Mukamna', 'Document: Certificate of Completion'] },
  { source: 'certificate_unknown.pdf', lines: ['Name: Patrick Mugisha', 'Document: Certificate of Completion'] },
  { source: 'certificate_aline_copy.pdf', lines: ALINE_LINES },
  { source: 'certificate_001.pdf', lines: ['Document: Certificate of Completion', 'This certificate has no holder name.'] },
  { source: 'certificate_002.pdf', lines: ['Document: Certificate of Completion', 'This certificate has no holder name.'] },
];

export function foldText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value: string) {
  return foldText(value).split(' ').filter(token => token.length > 1);
}

function levenshtein(left: string, right: string) {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const grid = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (let row = 0; row < rows; row += 1) grid[row][0] = row;
  for (let col = 0; col < cols; col += 1) grid[0][col] = col;
  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      grid[row][col] = Math.min(grid[row - 1][col] + 1, grid[row][col - 1] + 1, grid[row - 1][col - 1] + cost);
    }
  }
  return grid[left.length][right.length];
}

export function compareNames(left: string, right: string): { relation: NameRelation; confidence: number; reason: string } {
  const foldedLeft = foldText(left);
  const foldedRight = foldText(right);
  if (!foldedLeft || !foldedRight) return { relation: 'different', confidence: 0, reason: 'No name to compare.' };
  if (foldedLeft === foldedRight) return { relation: 'same', confidence: 100, reason: 'The names are the same after ignoring capitals, accents and punctuation.' };
  const leftTokens = tokens(left);
  const rightTokens = tokens(right);
  if (leftTokens.length && leftTokens.slice().sort().join(' ') === rightTokens.slice().sort().join(' ')) {
    return { relation: 'same', confidence: 100, reason: 'The names use the same words in a different order.' };
  }
  const leftSet = new Set(leftTokens);
  const rightSet = new Set(rightTokens);
  if (leftTokens.length && leftTokens.every(token => rightSet.has(token)) && leftTokens.length < rightTokens.length) {
    const missing = rightTokens.filter(token => !leftSet.has(token));
    return {
      relation: 'partial',
      confidence: Math.round((leftTokens.length / rightTokens.length) * 100),
      reason: `The certificate is missing “${missing.join(' ')}”. A shorter name is not treated as the same person.`,
    };
  }
  if (rightTokens.length && rightTokens.every(token => leftSet.has(token)) && rightTokens.length < leftTokens.length) {
    const extra = leftTokens.filter(token => !rightSet.has(token));
    return {
      relation: 'partial',
      confidence: Math.round((rightTokens.length / leftTokens.length) * 100),
      reason: `The certificate includes “${extra.join(' ')}”, which is not part of the approved name.`,
    };
  }
  const distance = levenshtein(foldedLeft, foldedRight);
  if (leftTokens.length === rightTokens.length && leftTokens.length > 0 && distance > 0 && distance <= 2) {
    return {
      relation: 'typo',
      confidence: Math.min(94, Math.round((1 - distance / Math.max(foldedLeft.length, foldedRight.length)) * 100)),
      reason: 'The spelling is close, but it is not exact.',
    };
  }
  const closeness = Math.max(0, Math.round((1 - distance / Math.max(foldedLeft.length, foldedRight.length)) * 100));
  return { relation: 'different', confidence: closeness, reason: 'The names do not agree.' };
}

function documentTypeFrom(text: string, source: string) {
  const haystack = `${text} ${source}`.toLowerCase();
  if (haystack.includes('transcript')) return 'Academic Transcript';
  if (haystack.includes('diploma')) return 'Diploma';
  if (haystack.includes('degree')) return 'Degree Certificate';
  if (haystack.includes('completion')) return 'Certificate of Completion';
  if (haystack.includes('short course')) return 'Short Course Certificate';
  return 'Certificate';
}

export function extractFields(text: string, source: string) {
  const idMatch = `${text}\n${source}`.match(/\b[A-Z]{2,6}-STU-\d{4}-\d{3,6}\b/i);
  const found: string[] = [];
  const namePattern = /(?:student name|holder name|full name|name)\s*[:\-]\s*([A-Za-z][A-Za-z' -]{2,80})/gi;
  for (const match of text.matchAll(namePattern)) {
    const value = match[1]?.trim().replace(/\s+/g, ' ');
    if (value) found.push(value);
  }
  let extractedName = found[0] ?? null;
  if (!extractedName) {
    const fromFile = source
      .replace(/\.[a-z0-9]+$/i, '')
      .replace(idMatch?.[0] ?? '', ' ')
      .replace(/[_-]+/g, ' ')
      .replace(/\b(transcript|degree|certificate|completion|diploma|document|pdf|copy|final|scan)\b/gi, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const words = fromFile.split(' ').filter(word => /^[A-Za-z][A-Za-z'-]{1,}$/.test(word));
    if (words.length >= 2) extractedName = words.join(' ');
  }
  const distinct = [...new Set(found.map(foldText))].filter(Boolean);
  return {
    extractedId: idMatch?.[0]?.toUpperCase() ?? null,
    extractedName,
    names: found,
    severalNames: distinct.length > 1,
    documentType: documentTypeFrom(text, source),
  };
}

function rankPeople(name: string, register: RegisterPerson[]) {
  return register
    .map(person => ({ person, ...compareNames(name, person.name) }))
    .sort((left, right) => right.confidence - left.confidence);
}

function proposal(
  document: IncomingDocument,
  fields: ReturnType<typeof extractFields>,
  decision: ProposalDecision,
  confidence: number,
  person: RegisterPerson | null,
  reason: string,
  alternatives: Alternative[] = [],
): Proposal {
  return {
    source: document.source,
    hash: document.hash,
    extractedName: fields.extractedName,
    extractedId: fields.extractedId,
    documentType: fields.documentType,
    decision,
    confidence,
    studentId: person?.studentId ?? null,
    studentName: person?.name ?? null,
    reason,
    alternatives,
  };
}

export function analyseCertificates(documents: IncomingDocument[], approved: RegisterPerson[]): Proposal[] {
  const seenHash = new Map<string, string>();
  const preliminary = documents.map(document => {
    const first = seenHash.get(document.hash);
    const fields = extractFields(document.text, document.source);
    if (first) {
      return proposal(document, fields, 'duplicate-file', 0, null, `This file is identical to ${first}. The same PDF cannot be registered twice.`);
    }
    seenHash.set(document.hash, document.source);

    if (fields.severalNames) {
      return proposal(document, fields, 'review', 0, null, `Several names were found on this certificate: ${fields.names.join(', ')}. Choose the right recipient.`);
    }

    const blank = !fields.extractedName && !fields.extractedId;
    if (blank) {
      return proposal(document, fields, 'blank', 0, null, 'No name and no student ID could be read. This certificate is not assigned until you choose a recipient.');
    }

    const byId = fields.extractedId
      ? approved.find(person => person.studentId.toLowerCase() === fields.extractedId?.toLowerCase())
      : undefined;

    if (byId) {
      if (!fields.extractedName) {
        return proposal(document, fields, 'matched', 100, byId, `Matched by student ID ${byId.studentId}. No name was printed on the certificate.`);
      }
      const compared = compareNames(fields.extractedName, byId.name);
      if (compared.relation === 'same') {
        return proposal(document, fields, 'matched', 100, byId, `Student ID ${byId.studentId} and the name both agree with ${byId.name}.`);
      }
      return proposal(
        document,
        fields,
        'review',
        compared.confidence,
        byId,
        `The student ID belongs to ${byId.name}, but the name on the certificate does not agree. ${compared.reason}`,
        [{ studentId: byId.studentId, name: byId.name, confidence: compared.confidence, reason: compared.reason }],
      );
    }

    if (fields.extractedId && !byId) {
      return proposal(document, fields, 'unmatched', 0, null, `Student ID ${fields.extractedId} is not on the approved list. A new recipient is not created from a certificate.`);
    }

    const ranked = fields.extractedName ? rankPeople(fields.extractedName, approved) : [];
    const same = ranked.filter(item => item.relation === 'same');
    if (same.length === 1) {
      return proposal(document, fields, 'matched', 100, same[0].person, same[0].reason);
    }
    if (same.length > 1) {
      return proposal(
        document,
        fields,
        'ambiguous',
        100,
        null,
        'More than one approved person has this name. Choose the right student ID.',
        same.map(item => ({ studentId: item.person.studentId, name: item.person.name, confidence: 100, reason: item.reason })),
      );
    }

    const possible = ranked.filter(item => item.relation === 'typo' || item.relation === 'partial');
    if (possible.length === 1 || (possible.length > 1 && possible[0].confidence - possible[1].confidence >= 15)) {
      const best = possible[0];
      return proposal(
        document,
        fields,
        'review',
        best.confidence,
        best.person,
        `Possible match: ${best.person.name}. ${best.reason}`,
        [{ studentId: best.person.studentId, name: best.person.name, confidence: best.confidence, reason: best.reason }],
      );
    }
    if (possible.length > 1) {
      return proposal(
        document,
        fields,
        'ambiguous',
        possible[0].confidence,
        null,
        'More than one approved name is close. Choose the recipient yourself.',
        possible.slice(0, 3).map(item => ({ studentId: item.person.studentId, name: item.person.name, confidence: item.confidence, reason: item.reason })),
      );
    }

    return proposal(document, fields, 'unmatched', ranked[0]?.confidence ?? 0, null, 'This name is not on the approved list. A new recipient is not created from a certificate.');
  });

  const taken = new Set<string>();
  return preliminary.map(row => {
    if (row.decision !== 'matched' || !row.studentId) return row;
    const key = `${row.studentId}|${row.documentType}`;
    if (taken.has(key)) {
      return {
        ...row,
        decision: 'already-has-certificate' as const,
        reason: `${row.studentName} already has a ${row.documentType} in this batch. The same person can still receive a different certificate type.`,
      };
    }
    taken.add(key);
    return row;
  });
}

export function readPdfLiterals(bytes: Uint8Array) {
  const latin = new TextDecoder('latin1').decode(bytes);
  const found: string[] = [];
  const pattern = /\((?:\\.|[^\\)]){2,}\)/g;
  for (const match of latin.match(pattern) ?? []) {
    const value = match.slice(1, -1).replace(/\\([()\\])/g, '$1').replace(/\\n/g, '\n');
    if (/[A-Za-z]/.test(value)) found.push(value);
  }
  return found.join('\n');
}

export function buildTextPdf(lines: string[]) {
  const commands = ['BT', '/F1 12 Tf', '48 220 Td'];
  lines.forEach((line, index) => {
    const safe = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    if (index > 0) commands.push('0 -18 Td');
    commands.push(`(${safe}) Tj`);
  });
  commands.push('ET');
  const stream = commands.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 420 320] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}\nendstream\nendobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
  ];
  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(body.length);
    body += object;
  }
  const xrefAt = body.length;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index < offsets.length; index += 1) {
    xref += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  body += xref;
  body += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return new TextEncoder().encode(body);
}

export async function sha256Hex(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
