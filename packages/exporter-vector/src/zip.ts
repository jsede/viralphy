/**
 * 100% Local, Zero-Dependency Standard PKWARE ZIP 2.0 Archiver + Publication Filename Builder.
 * Bundles separate multi-panel deliverables (e.g. Fig1a.pdf + Fig1b.pdf + caption.txt + manifest.json)
 * completely client-side with IEEE CRC-32 checksums and UTF-8 filename flags.
 */

import type { ExportPackagingConfig, JournalProfileId } from '@viralphy/core';

export interface ZipArchiveEntry {
  readonly name: string;
  readonly data: Uint8Array | string;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, date.getUTCFullYear());
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  return {
    dosTime: ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f),
    dosDate: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
}

/**
 * Create a standard ZIP 2.0 archive (Store method 0, IEEE CRC-32, UTF-8 names) synchronously.
 * Compatible with Python zipfile, macOS Archive Utility, Windows Explorer, and Info-ZIP.
 */
export function createZipArchive(
  entries: readonly ZipArchiveEntry[],
  timestamp = new Date('2026-12-22T12:00:00Z')
): Uint8Array {
  const { dosTime, dosDate } = toDosTimeDate(timestamp);
  const prepared = entries.map((e) => {
    const cleanName = e.name.replace(/^\/+/, '');
    const nameBytes = encodeUtf8(cleanName);
    const dataBytes = typeof e.data === 'string' ? encodeUtf8(e.data) : e.data;
    const crc = computeCrc32(dataBytes);
    return { nameBytes, dataBytes, crc };
  });

  // Compute exact total byte size
  let localSectionLen = 0;
  let centralDirLen = 0;
  for (const item of prepared) {
    localSectionLen += 30 + item.nameBytes.byteLength + item.dataBytes.byteLength;
    centralDirLen += 46 + item.nameBytes.byteLength;
  }
  const eocdLen = 22;
  const totalLen = localSectionLen + centralDirLen + eocdLen;

  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer);
  const offsets: number[] = [];

  // 1. Local file headers + file data
  let pos = 0;
  for (const item of prepared) {
    offsets.push(pos);
    dv.setUint32(pos, 0x04034b50, true); // Local file header signature
    dv.setUint16(pos + 4, 20, true); // Version needed to extract (2.0)
    dv.setUint16(pos + 6, 0x0800, true); // General purpose bit flag: UTF-8 names
    dv.setUint16(pos + 8, 0, true); // Compression method: 0 (Store)
    dv.setUint16(pos + 10, dosTime, true);
    dv.setUint16(pos + 12, dosDate, true);
    dv.setUint32(pos + 14, item.crc, true);
    dv.setUint32(pos + 18, item.dataBytes.byteLength, true); // Compressed size
    dv.setUint32(pos + 22, item.dataBytes.byteLength, true); // Uncompressed size
    dv.setUint16(pos + 26, item.nameBytes.byteLength, true);
    dv.setUint16(pos + 28, 0, true); // Extra field length
    pos += 30;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.byteLength;
    out.set(item.dataBytes, pos);
    pos += item.dataBytes.byteLength;
  }

  // 2. Central directory file headers
  const cdStart = pos;
  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i]!;
    dv.setUint32(pos, 0x02014b50, true); // Central directory signature
    dv.setUint16(pos + 4, 20, true); // Version made by
    dv.setUint16(pos + 6, 20, true); // Version needed
    dv.setUint16(pos + 8, 0x0800, true); // UTF-8
    dv.setUint16(pos + 10, 0, true); // Store
    dv.setUint16(pos + 12, dosTime, true);
    dv.setUint16(pos + 14, dosDate, true);
    dv.setUint32(pos + 16, item.crc, true);
    dv.setUint32(pos + 20, item.dataBytes.byteLength, true);
    dv.setUint32(pos + 24, item.dataBytes.byteLength, true);
    dv.setUint16(pos + 28, item.nameBytes.byteLength, true);
    dv.setUint16(pos + 30, 0, true); // Extra length
    dv.setUint16(pos + 32, 0, true); // Comment length
    dv.setUint16(pos + 34, 0, true); // Disk number
    dv.setUint16(pos + 36, 0, true); // Internal attrs
    dv.setUint32(pos + 38, 0, true); // External attrs
    dv.setUint32(pos + 42, offsets[i]!, true); // Local header offset
    pos += 46;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.byteLength;
  }

  // 3. End of Central Directory (EOCD)
  dv.setUint32(pos, 0x06054b50, true);
  dv.setUint16(pos + 4, 0, true); // Disk number
  dv.setUint16(pos + 6, 0, true); // CD start disk
  dv.setUint16(pos + 8, prepared.length, true);
  dv.setUint16(pos + 10, prepared.length, true);
  dv.setUint32(pos + 12, centralDirLen, true);
  dv.setUint32(pos + 16, cdStart, true);
  dv.setUint16(pos + 20, 0, true); // Comment length

  return out;
}

export interface ParsedZipEntry {
  readonly name: string;
  readonly data: Uint8Array;
  readonly crc32: number;
  readonly crcValid: boolean;
}

/**
 * Lightweight ZIP reader (Store method 0) for verifying generated panel archives in unit tests.
 */
export function parseZipArchive(bytes: Uint8Array): ParsedZipEntry[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Locate EOCD signature 0x06054b50 from end
  let eocdPos = -1;
  for (let p = bytes.byteLength - 22; p >= Math.max(0, bytes.byteLength - 65558); p--) {
    if (dv.getUint32(p, true) === 0x06054b50) {
      eocdPos = p;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('Invalid ZIP archive: EOCD signature not found.');

  const totalEntries = dv.getUint16(eocdPos + 10, true);
  const cdOffset = dv.getUint32(eocdPos + 16, true);
  const entries: ParsedZipEntry[] = [];
  let pos = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (dv.getUint32(pos, true) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry at offset ${pos}`);
    }
    const method = dv.getUint16(pos + 10, true);
    if (method !== 0) {
      throw new Error(`Unsupported ZIP compression method ${method} in lightweight reader.`);
    }
    const crc = dv.getUint32(pos + 16, true);
    const size = dv.getUint32(pos + 20, true);
    const nameLen = dv.getUint16(pos + 28, true);
    const extraLen = dv.getUint16(pos + 30, true);
    const commentLen = dv.getUint16(pos + 32, true);
    const localOff = dv.getUint32(pos + 42, true);
    const name = decodeUtf8(bytes.subarray(pos + 46, pos + 46 + nameLen));

    // Read local header payload
    if (dv.getUint32(localOff, true) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header at offset ${localOff}`);
    }
    const lNameLen = dv.getUint16(localOff + 26, true);
    const lExtraLen = dv.getUint16(localOff + 28, true);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const data = bytes.slice(dataStart, dataStart + size);
    const actualCrc = computeCrc32(data);
    entries.push({ name, data, crc32: crc, crcValid: actualCrc === crc });

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

/**
 * Sanitize a basename strictly to alphanumeric (plus optional hyphen for manuscript prefixes)
 * with zero spaces when targeting strict publishers like PLOS / JEM / EID.
 */
export function sanitizePublicationBasename(raw: string, strictAlphanumeric = false): string {
  if (strictAlphanumeric) {
    const cleaned = raw.replace(/[^A-Za-z0-9]/g, '');
    return cleaned || 'Fig1';
  }
  const cleaned = raw.replace(/\s+/g, '_').replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || 'Fig1';
}

export interface PublicationFilenames {
  readonly compositeFilename: string;
  readonly panelAFilename: string;
  readonly panelBFilename: string;
  readonly zipFilename: string;
  readonly basename: string;
}

/**
 * Build clean journal-compliant filenames for composite and separate-panel exports.
 * Example outputs:
 * - PLOS / JEM: `Fig1.tif` (strict alphanumeric, no spaces)
 * - EID with manuscript `26-0123` + revision `R1`: `26-0123-Fig1a-R1.pdf`, `26-0123-Fig1b-R1.pdf`
 * - Default separate panels: `Fig1a.pdf`, `Fig1b.pdf`, `Fig1_panels.zip`
 */
export function buildPublicationFilenames(params: {
  readonly formatExt: 'pdf' | 'svg' | 'tif' | 'png';
  readonly journalProfileId?: JournalProfileId | null;
  readonly packaging?: ExportPackagingConfig | null;
  readonly datasetName?: string;
  readonly panelALabel?: string;
  readonly panelBLabel?: string;
}): PublicationFilenames {
  const { formatExt, journalProfileId, packaging, datasetName } = params;
  const figNum = Math.max(1, Math.round(packaging?.figureNumber ?? 1));
  const strictAlpha = journalProfileId === 'plos-pathogens' || journalProfileId === 'jem';
  const msId = (packaging?.manuscriptId ?? '').trim().replace(/[^A-Za-z0-9-]/g, '');
  const rev = (packaging?.revisionSuffix ?? '').trim().replace(/[^A-Za-z0-9]/g, '');
  const panelAL = (params.panelALabel ?? 'a').toLowerCase().replace(/[^a-z0-9]/g, '') || 'a';
  const panelBL = (params.panelBLabel ?? 'b').toLowerCase().replace(/[^a-z0-9]/g, '') || 'b';

  if (strictAlpha) {
    const custom = (packaging?.customBasename ?? '').trim();
    const base = custom ? sanitizePublicationBasename(custom, true) : `Fig${figNum}`;
    const revPart = rev ? `${rev}` : '';
    return {
      basename: `${base}${revPart}`,
      compositeFilename: `${base}${revPart}.${formatExt}`,
      panelAFilename: `${base}${panelAL}${revPart}.${formatExt}`,
      panelBFilename: `${base}${panelBL}${revPart}.${formatExt}`,
      zipFilename: `${base}${revPart}Panels.zip`,
    };
  }

  const custom = (packaging?.customBasename ?? '').trim();
  if (msId || packaging?.mode === 'separate-zip' || custom) {
    const prefix = msId ? `${msId}-` : '';
    const figBase = custom ? sanitizePublicationBasename(custom, false) : `Fig${figNum}`;
    const revSuffix = rev ? `-${rev}` : '';
    return {
      basename: `${prefix}${figBase}${revSuffix}`,
      compositeFilename: `${prefix}${figBase}${revSuffix}.${formatExt}`,
      panelAFilename: `${prefix}${figBase}${panelAL}${revSuffix}.${formatExt}`,
      panelBFilename: `${prefix}${figBase}${panelBL}${revSuffix}.${formatExt}`,
      zipFilename: `${prefix}${figBase}${revSuffix}_panels.zip`,
    };
  }

  const safeDataset = sanitizePublicationBasename(datasetName || `Fig${figNum}`, false);
  const profileTag = journalProfileId && journalProfileId !== 'generic' ? `_${journalProfileId}` : '';
  const base = `${safeDataset}${profileTag}`;
  return {
    basename: base,
    compositeFilename: `${base}.${formatExt}`,
    panelAFilename: `Fig${figNum}${panelAL}.${formatExt}`,
    panelBFilename: `Fig${figNum}${panelBL}.${formatExt}`,
    zipFilename: `Fig${figNum}_panels.zip`,
  };
}
