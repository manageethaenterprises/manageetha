/**
 * Shared Upload Optimization, Magic-Byte Signature Verification & Malware Protection
 * Used across all backend upload endpoints and document-serving routes.
 */

const MAX_RAW_UPLOAD_BYTES = 10 * 1024 * 1024 - 1; // Strictly below 10 MB (10,485,759 bytes)
const MAX_ENCODED_DATAURL_CHARS = Math.ceil((MAX_RAW_UPLOAD_BYTES * 4) / 3) + 512;
const MAX_IMAGE_DIMENSION = 10000;
const MAX_IMAGE_PIXELS = 40 * 1000 * 1000; // 40 MP decompression/pixel bomb limit

// ZIP / XLSX zip-bomb thresholds (checked purely from Central Directory before any stream inflation)
const MAX_ZIP_ENTRIES = 300;
const MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES = 15 * 1024 * 1024;
const MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES = 25 * 1024 * 1024;
const MAX_ZIP_COMPRESSION_RATIO = 80;

const ALLOWED_MODES = {
  image: new Set(['image/jpeg', 'image/png', 'image/webp']),
  doc_or_image: new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  spreadsheet_or_doc: new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv'
  ])
};

const MIME_ALIAS_MAP = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'application/x-pdf': 'application/pdf',
  'text/x-csv': 'text/csv',
  'application/csv': 'text/csv',
  'application/x-csv': 'text/csv',
  'application/excel': 'application/vnd.ms-excel',
  'application/x-excel': 'application/vnd.ms-excel',
  'application/x-msexcel': 'application/vnd.ms-excel'
};

function normalizeMime(mime) {
  const m = String(mime || '').trim().toLowerCase().split(';')[0];
  return MIME_ALIAS_MAP[m] || m;
}

function sanitizeFilename(name, fallback = 'document') {
  const cleaned = String(name || fallback)
    .replace(/[\x00-\x1f\x7f\\/:*?"<>|]/g, '_')
    .replace(/\.\.+/g, '.')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

function formatMB(bytes) {
  return (bytes / (1024 * 1024)).toFixed(2);
}

function isExecutableOrActiveThreatHeader(buf) {
  if (!buf || buf.length < 2) return null;
  // Windows PE / DOS MZ / ZM executable
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x5a && buf[1] === 0x4d)) {
    return 'Executable binary (MZ/PE) is blocked';
  }
  // ELF binary
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) {
    return 'ELF executable binary is blocked';
  }
  // Mach-O / Java class
  if (buf.length >= 4) {
    const u32 = buf.readUInt32BE(0);
    if (
      u32 === 0xfeedface ||
      u32 === 0xfeedfacf ||
      u32 === 0xcefaedfe ||
      u32 === 0xcffaedfe ||
      u32 === 0xcafebabe
    ) {
      return 'Executable / bytecode binary is blocked';
    }
    // Archives that can hide decompression bombs or malware (Rar, 7z, GZIP, BZIP2, XZ, CAB)
    if (u32 === 0x52617221 || u32 === 0x377abcaf || u32 === 0x4d534346) {
      return 'Compressed archive format is blocked for server security';
    }
    if ((buf[0] === 0x1f && buf[1] === 0x8b && buf[2] === 0x08) || (buf[0] === 0x42 && buf[1] === 0x5a && buf[2] === 0x68)) {
      return 'Compressed stream archive is blocked for server security';
    }
    if (buf.length >= 6 && buf[0] === 0xfd && buf[1] === 0x37 && buf[2] === 0x7a && buf[3] === 0x58 && buf[4] === 0x5a && buf[5] === 0x00) {
      return 'XZ compressed archive is blocked for server security';
    }
  }
  // Leading text script / SVG / HTML / PHP / Shell check
  const headText = buf.slice(0, Math.min(buf.length, 4096)).toString('latin1').trimStart().toLowerCase();
  if (
    headText.startsWith('#!') ||
    headText.startsWith('<?php') ||
    headText.startsWith('<?=') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<iframe')
  ) {
    return 'Executable script / HTML / SVG content is blocked';
  }
  if (headText.startsWith('<?xml') && /<svg[\s>]/i.test(headText)) {
    return 'SVG files are blocked for XSS/script security; upload PNG, JPG, WEBP, or PDF';
  }
  return null;
}

function scanBufferForEmbeddedScripts(buf, limitBytes = 256 * 1024) {
  // Check head and tail regions for polyglot web/PHP shells hidden inside images or spreadsheets
  const scanLimit = Math.min(buf.length, limitBytes);
  const sample = buf.slice(0, scanLimit).toString('latin1').toLowerCase();
  const tailSample = buf.length > scanLimit ? buf.slice(Math.max(0, buf.length - 65536)).toString('latin1').toLowerCase() : '';
  const combined = sample + '\n' + tailSample;
  if (
    combined.includes('<?php') ||
    combined.includes('<script') ||
    combined.includes('javascript:') ||
    combined.includes('vbscript:') ||
    combined.includes('onload=') ||
    combined.includes('onerror=')
  ) {
    return 'Suspicious embedded script payload detected in file';
  }
  return null;
}

function verifyPngSignature(buf) {
  if (
    buf.length < 33 ||
    buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47 ||
    buf[4] !== 0x0d || buf[5] !== 0x0a || buf[6] !== 0x1a || buf[7] !== 0x0a
  ) {
    return null;
  }
  if (buf.slice(12, 16).toString('ascii') !== 'IHDR') {
    return { error: 'Corrupt PNG header (missing IHDR)' };
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  if (!width || !height || width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || width * height > MAX_IMAGE_PIXELS) {
    return { error: `PNG dimensions (${width}x${height}) exceed safe server pixel limits` };
  }
  const scriptHit = scanBufferForEmbeddedScripts(buf);
  if (scriptHit) return { error: scriptHit };
  return { mime: 'image/png', width, height };
}

function verifyJpegSignature(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  let offset = 2;
  let width = 0;
  let height = 0;
  while (offset + 3 < buf.length) {
    if (buf[offset] !== 0xff) break;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // Standalone markers
    if (offset + 1 >= buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2) break;
    const isSOF =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSOF && offset + 6 < buf.length) {
      height = buf.readUInt16BE(offset + 3);
      width = buf.readUInt16BE(offset + 5);
      break;
    }
    offset += segLen;
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || (width * height > MAX_IMAGE_PIXELS)) {
    return { error: `JPEG dimensions (${width}x${height}) exceed safe server pixel limits` };
  }
  const scriptHit = scanBufferForEmbeddedScripts(buf);
  if (scriptHit) return { error: scriptHit };
  return { mime: 'image/jpeg', width, height };
}

function verifyWebpSignature(buf) {
  if (buf.length < 16) return null;
  if (buf.slice(0, 4).toString('ascii') !== 'RIFF' || buf.slice(8, 12).toString('ascii') !== 'WEBP') {
    return null;
  }
  let width = 0;
  let height = 0;
  const chunk = buf.slice(12, 16).toString('ascii');
  if (chunk === 'VP8 ' && buf.length >= 30) {
    width = buf.readUInt16LE(26) & 0x3fff;
    height = buf.readUInt16LE(28) & 0x3fff;
  } else if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    width = (bits & 0x3fff) + 1;
    height = ((bits >> 14) & 0x3fff) + 1;
  } else if (chunk === 'VP8X' && buf.length >= 30) {
    width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1;
    height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1;
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION || (width * height > MAX_IMAGE_PIXELS)) {
    return { error: `WebP dimensions (${width}x${height}) exceed safe server pixel limits` };
  }
  const scriptHit = scanBufferForEmbeddedScripts(buf);
  if (scriptHit) return { error: scriptHit };
  return { mime: 'image/webp', width, height };
}

function verifyPdfSignatureAndSecurity(buf) {
  if (buf.length < 8) return null;
  const headerSlice = buf.slice(0, 32).toString('latin1');
  const pdfIdx = headerSlice.indexOf('%PDF-');
  if (pdfIdx < 0 || pdfIdx > 16) return null;

  const tailSlice = buf.slice(Math.max(0, buf.length - 4096)).toString('latin1');
  if (!tailSlice.includes('%%EOF')) {
    return { error: 'Corrupt or truncated PDF file (missing %%EOF marker)' };
  }

  // Scan the entire PDF byte structure for active scripting, auto-launch, embedded files, or filter bombs.
  // PDF name tokens are case-sensitive in ISO 32000; matching exact PDF names avoids false positives in image streams.
  const fullLatin1 = buf.toString('latin1');
  const activeThreatPatterns = [
    { re: /\/JavaScript(?=[\s\/<\[\(>]|$)/, reason: 'PDF containing /JavaScript action is blocked for security' },
    { re: /(?:\/S\s*\/JS(?=[\s\/<\[\(>]|$)|\/JS\s*(?:\(|<|\d+\s+\d+\s+R))/, reason: 'PDF containing /JS script action is blocked for security' },
    { re: /\/Launch(?=[\s\/<\[\(>])/, reason: 'PDF containing /Launch executable command is blocked' },
    { re: /\/EmbeddedFile(?:s)?(?=[\s\/<\[\(>]|$)/, reason: 'PDF containing embedded attachment payload is blocked' },
    { re: /\/RichMedia(?=[\s\/<\[\(>])/, reason: 'PDF containing Flash/RichMedia payload is blocked' },
    { re: /\/SubmitForm(?=[\s\/<\[\(>])/, reason: 'PDF containing /SubmitForm action is blocked' },
    { re: /\/ImportData(?=[\s\/<\[\(>])/, reason: 'PDF containing /ImportData action is blocked' },
    { re: /\/GoToE(?=[\s\/<\[\(>])/, reason: 'PDF containing external GoToE launch is blocked' },
    { re: /\/XFA(?=[\s\/<\[\(>])/, reason: 'Dynamic XFA PDF forms are blocked for security' },
    { re: /\/OpenAction[\s\S]{0,120}\/(?:URI|Launch|JavaScript|JS|SubmitForm|ImportData)(?=[\s\/<\[\(>])/, reason: 'PDF with active /OpenAction trigger is blocked' }
  ];
  for (const pat of activeThreatPatterns) {
    if (pat.re.test(fullLatin1)) {
      return { error: pat.reason };
    }
  }

  // Prevent PDF decompression / recursive filter chain bombs
  if (/\[\s*(\/[A-Za-z0-9]+\s*){6,}\]/.test(fullLatin1)) {
    return { error: 'PDF contains deeply nested compression filters (suspected decompression bomb)' };
  }
  const filterCount = (fullLatin1.match(/\/Filter\b/g) || []).length;
  if (filterCount > 3000) {
    return { error: 'PDF exceeds safe compressed stream object limits' };
  }

  return { mime: 'application/pdf' };
}

function inspectXlsxZipContainer(buf) {
  // PK\x03\x04 local file header
  if (buf.length < 22 || buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return null;
  }
  // Locate End of Central Directory (EOCD: PK\x05\x06) near end of file
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    return { error: 'Malformed or corrupted ZIP/XLSX container (missing EOCD)' };
  }

  const diskNum = buf.readUInt16LE(eocdOffset + 4);
  const cdDiskNum = buf.readUInt16LE(eocdOffset + 6);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (diskNum !== 0 || cdDiskNum !== 0) {
    return { error: 'Multi-disk split archives are blocked' };
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    return { error: 'ZIP64 archives exceed safe spreadsheet limits and are blocked' };
  }
  if (totalEntries > MAX_ZIP_ENTRIES || totalEntries === 0) {
    return { error: `Workbook entry count (${totalEntries}) violates safe limits (max ${MAX_ZIP_ENTRIES})` };
  }
  if (cdOffset + cdSize > eocdOffset) {
    return { error: 'Corrupt ZIP Central Directory bounds' };
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let hasContentTypes = false;
  let hasXlDir = false;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== 0x02014b50) {
      return { error: 'Invalid ZIP Central Directory entry header' };
    }
    const compSize = buf.readUInt32LE(cursor + 20);
    const uncompSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);

    if (compSize === 0xffffffff || uncompSize === 0xffffffff) {
      return { error: 'ZIP64 entry detected inside spreadsheet (blocked)' };
    }
    if (cursor + 46 + nameLen + extraLen + commentLen > buf.length) {
      return { error: 'Truncated ZIP Central Directory entry' };
    }
    const entryName = buf.slice(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    const lowerName = entryName.toLowerCase();

    if (entryName.includes('..') || entryName.startsWith('/') || entryName.startsWith('\\') || entryName.includes('\x00')) {
      return { error: 'Unsafe zip-slip path traversal detected in archive' };
    }
    if (
      lowerName.includes('vbaproject.bin') ||
      /\.(exe|dll|bat|cmd|ps1|vbs|vbe|js|jse|hta|scr|msi|com|pif|jar|apk|sh|php|svg|zip|rar|7z|gz|tar)$/i.test(lowerName)
    ) {
      return { error: `Macro or executable payload (${entryName}) is blocked` };
    }
    if (uncompSize > MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES) {
      return { error: `Bloated archive entry (${entryName}: ${formatMB(uncompSize)} MB uncompressed) blocked` };
    }
    if (uncompSize > 100 * 1024 && (compSize === 0 || uncompSize / compSize > MAX_ZIP_COMPRESSION_RATIO)) {
      return { error: 'Suspicious decompression ratio detected (suspected zip bomb blocked)' };
    }
    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES) {
      return { error: 'Archive uncompressed size exceeds 25 MB server limit (zip bomb prevention)' };
    }

    if (lowerName === '[content_types].xml') hasContentTypes = true;
    if (lowerName.startsWith('xl/')) hasXlDir = true;

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  if (!hasContentTypes || !hasXlDir) {
    return { error: 'Generic ZIP archives are blocked; only valid .xlsx Excel workbooks are permitted here' };
  }
  return { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', totalEntries, totalUncompressed };
}

function verifyOleXlsSignature(buf) {
  if (
    buf.length < 512 ||
    buf[0] !== 0xd0 || buf[1] !== 0xcf || buf[2] !== 0x11 || buf[3] !== 0xe0 ||
    buf[4] !== 0xa1 || buf[5] !== 0xb1 || buf[6] !== 0x1a || buf[7] !== 0xe1
  ) {
    return null;
  }
  // Detect embedded VBA macro streams (stored as UTF-16LE "VBA_PROJECT" or ASCII)
  const utf16Text = buf.toString('utf16le').toLowerCase();
  const latin1Text = buf.toString('latin1').toLowerCase();
  if (utf16Text.includes('_vba_project') || utf16Text.includes('vbaproject') || latin1Text.includes('vbaproject')) {
    return { error: 'Macro-enabled .xls workbook is blocked for security' };
  }
  return { mime: 'application/vnd.ms-excel' };
}

function verifySafeCsv(buf) {
  if (!buf || buf.length === 0) return { error: 'CSV file is empty' };
  // Reject NUL bytes (binary disguises)
  if (buf.indexOf(0x00) !== -1) {
    return { error: 'Binary bytes detected in CSV upload (blocked)' };
  }
  const text = buf.toString('utf8');
  const headLower = text.slice(0, Math.min(text.length, 65536)).toLowerCase();
  if (
    headLower.includes('<script') ||
    headLower.includes('<svg') ||
    headLower.includes('<iframe') ||
    headLower.includes('<?php') ||
    headLower.includes('javascript:')
  ) {
    return { error: 'Active HTML/script payload detected in CSV upload' };
  }
  return { mime: 'text/csv' };
}

function detectAndValidateBinary(buf, declaredMime, mode = 'doc_or_image') {
  const allowedSet = ALLOWED_MODES[mode] || ALLOWED_MODES.doc_or_image;

  const threat = isExecutableOrActiveThreatHeader(buf);
  if (threat) return { ok: false, error: threat };

  // Try structured binary magic signatures in order
  let detected = null;

  const pngRes = verifyPngSignature(buf);
  if (pngRes) {
    if (pngRes.error) return { ok: false, error: pngRes.error };
    detected = pngRes;
  }

  if (!detected) {
    const jpgRes = verifyJpegSignature(buf);
    if (jpgRes) {
      if (jpgRes.error) return { ok: false, error: jpgRes.error };
      detected = jpgRes;
    }
  }

  if (!detected) {
    const webpRes = verifyWebpSignature(buf);
    if (webpRes) {
      if (webpRes.error) return { ok: false, error: webpRes.error };
      detected = webpRes;
    }
  }

  if (!detected) {
    const pdfRes = verifyPdfSignatureAndSecurity(buf);
    if (pdfRes) {
      if (pdfRes.error) return { ok: false, error: pdfRes.error };
      detected = pdfRes;
    }
  }

  if (!detected) {
    // ZIP container: ONLY valid when spreadsheets are allowed and must pass XLSX zip-bomb checks
    if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
      if (!allowedSet.has('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')) {
        return { ok: false, error: 'Archive / ZIP-based formats are blocked on this upload field' };
      }
      const xlsxRes = inspectXlsxZipContainer(buf);
      if (xlsxRes && xlsxRes.error) return { ok: false, error: xlsxRes.error };
      detected = xlsxRes;
    }
  }

  if (!detected) {
    const oleRes = verifyOleXlsSignature(buf);
    if (oleRes) {
      if (!allowedSet.has('application/vnd.ms-excel')) {
        return { ok: false, error: 'Legacy binary .xls file is not allowed on this upload field' };
      }
      if (oleRes.error) return { ok: false, error: oleRes.error };
      detected = oleRes;
    }
  }

  if (!detected) {
    const normDeclared = normalizeMime(declaredMime);
    if (allowedSet.has('text/csv') && (normDeclared === 'text/csv' || normDeclared === 'text/plain')) {
      const csvRes = verifySafeCsv(buf);
      if (csvRes.error) return { ok: false, error: csvRes.error };
      detected = csvRes;
    }
  }

  if (!detected || !allowedSet.has(detected.mime)) {
    return {
      ok: false,
      error: `Unsupported or spoofed file signature. Allowed types: ${Array.from(allowedSet).join(', ')}`
    };
  }

  // Enforce strict declared-vs-detected compatibility to stop MIME spoofing
  const normDeclared = normalizeMime(declaredMime);
  if (normDeclared && normDeclared !== 'application/octet-stream' && normDeclared !== detected.mime) {
    // CSV declared as text/plain is ok when CSV is detected
    const csvPlainMatch = detected.mime === 'text/csv' && normDeclared === 'text/plain';
    if (!csvPlainMatch) {
      return {
        ok: false,
        error: `MIME spoofing blocked: header claims ${normDeclared} but file signature is ${detected.mime}`
      };
    }
  }

  return { ok: true, mime: detected.mime, details: detected };
}

/**
 * Validates and canonicalizes an uploaded Data URL (single upload).
 * @param {string} rawInput
 * @param {{ mode?: 'image'|'doc_or_image'|'spreadsheet_or_doc', allowEmpty?: boolean, label?: string }} opts
 */
function validateAndNormalizeUpload(rawInput, opts = {}) {
  const { mode = 'doc_or_image', allowEmpty = true, label = 'Document' } = opts;

  if (rawInput === undefined || rawInput === null || String(rawInput).trim() === '') {
    if (allowEmpty) return { ok: true, value: null };
    return { ok: false, error: `${label} is required` };
  }

  if (typeof rawInput !== 'string') {
    return { ok: false, error: `${label} must be a valid encoded document` };
  }

  const trimmed = rawInput.trim();
  if (trimmed.length > MAX_ENCODED_DATAURL_CHARS) {
    return { ok: false, error: `${label} exceeds the strict < 10 MB upload limit` };
  }

  // Strict Data URL check (no javascript:, html, http SSRF, svg, or non-base64 payloads)
  const match = /^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(trimmed);
  if (!match) {
    return { ok: false, error: `${label} format is invalid or contains an unverified non-base64 URI` };
  }

  const declaredMime = normalizeMime(match[1]);
  const b64Clean = match[2].replace(/[\r\n]/g, '');
  const estimatedBytes = Math.floor((b64Clean.length * 3) / 4);
  if (estimatedBytes <= 0 || estimatedBytes > MAX_RAW_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `${label} size (~${formatMB(estimatedBytes)} MB) must be strictly below 10 MB`
    };
  }

  const buf = Buffer.from(b64Clean, 'base64');
  if (!buf || buf.length === 0 || buf.length > MAX_RAW_UPLOAD_BYTES) {
    return {
      ok: false,
      error: `${label} decoded size (${formatMB(buf ? buf.length : 0)} MB) must be strictly below 10 MB`
    };
  }

  const sigCheck = detectAndValidateBinary(buf, declaredMime, mode);
  if (!sigCheck.ok) {
    return { ok: false, error: `${label} rejected: ${sigCheck.error}` };
  }

  // Re-emit canonical data URL using the verified signature MIME type (never blindly trust client MIME)
  const canonicalDataUrl = `data:${sigCheck.mime};base64,${buf.toString('base64')}`;
  return {
    ok: true,
    value: canonicalDataUrl,
    mime: sigCheck.mime,
    bytes: buf.length,
    buffer: buf
  };
}

/**
 * Validates and canonicalizes an array (or JSON-encoded array) of Data URLs (or {name, dataUrl} attachment objects),
 * enforcing both per-file and combined payload < 10 MB limits.
 */
function validateUploadAttachmentList(rawAttachments, opts = {}) {
  const { mode = 'doc_or_image', maxFiles = 5, label = 'Attachments' } = opts;
  if (rawAttachments === undefined || rawAttachments === null || rawAttachments === '') {
    return { ok: true, list: [], json: '[]' };
  }

  let parsed = rawAttachments;
  if (typeof rawAttachments === 'string') {
    if (rawAttachments.length > MAX_ENCODED_DATAURL_CHARS * 2) {
      return { ok: false, error: `${label} total payload exceeds server limit` };
    }
    try {
      parsed = JSON.parse(rawAttachments);
    } catch {
      // Allow single raw dataUrl string wrapped as list
      if (rawAttachments.trim().startsWith('data:')) {
        parsed = [rawAttachments.trim()];
      } else {
        return { ok: false, error: `${label} metadata is corrupted JSON` };
      }
    }
  }

  if (!Array.isArray(parsed)) {
    return { ok: false, error: `${label} must be an array` };
  }
  if (parsed.length > maxFiles) {
    return { ok: false, error: `Maximum ${maxFiles} attachment(s) allowed per record` };
  }

  let combinedBytes = 0;
  const out = [];
  for (let i = 0; i < parsed.length; i++) {
    const item = parsed[i];
    if (!item) continue;
    const isObj = typeof item === 'object' && !Array.isArray(item);
    const dataVal = isObj ? (item.data || item.dataUrl || item.url || item.file_url) : item;
    const v = validateAndNormalizeUpload(dataVal, {
      mode,
      allowEmpty: false,
      label: `${label} #${i + 1}`
    });
    if (!v.ok) return v;
    combinedBytes += v.bytes;
    if (combinedBytes > MAX_RAW_UPLOAD_BYTES) {
      return {
        ok: false,
        error: `Combined ${label.toLowerCase()} size (${formatMB(combinedBytes)} MB) must be strictly below 10 MB`
      };
    }
    if (isObj) {
      out.push({
        name: sanitizeFilename(item.name || `attachment_${i + 1}`),
        type: v.mime,
        size: v.bytes,
        data: v.value
      });
    } else {
      out.push(v.value);
    }
  }

  return { ok: true, list: out, json: JSON.stringify(out), totalBytes: combinedBytes };
}

/**
 * Decodes and signature-verifies an already stored data URL before serving it on view/download endpoints,
 * attaching strict noindex + nosniff + XSS defense headers.
 */
function parseStoredDataUrlForDownload(storedValue, mode = 'spreadsheet_or_doc') {
  if (!storedValue || typeof storedValue !== 'string') return null;
  const m = /^data:([a-zA-Z0-9.+\-\/]+);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(storedValue.trim());
  if (!m) return null;
  const declaredMime = normalizeMime(m[1]);
  const buf = Buffer.from(m[2].replace(/[\r\n]/g, ''), 'base64');
  // Re-verify safe content even on read to prevent serving legacy unsafe SVG/HTML inline
  const sig = detectAndValidateBinary(buf, declaredMime, mode);
  if (!sig.ok) return null;
  return { mime: sig.mime, buffer: buf };
}

function applyNoIndexSecurityHeaders(res, filename = 'document', mime = 'application/octet-stream', forceDownload = false) {
  const safeName = sanitizeFilename(filename, 'document');
  const isInlineSafe =
    !forceDownload &&
    (mime === 'application/pdf' || mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp');

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${isInlineSafe ? 'inline' : 'attachment'}; filename="${safeName}"`);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'none'; object-src 'self'");
}

module.exports = {
  MAX_RAW_UPLOAD_BYTES,
  MAX_ENCODED_DATAURL_CHARS,
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_ENTRY_UNCOMPRESSED_BYTES,
  MAX_ZIP_TOTAL_UNCOMPRESSED_BYTES,
  sanitizeFilename,
  detectAndValidateBinary,
  validateAndNormalizeUpload,
  validateUploadAttachmentList,
  parseStoredDataUrlForDownload,
  applyNoIndexSecurityHeaders
};
