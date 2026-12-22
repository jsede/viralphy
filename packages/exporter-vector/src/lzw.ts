/**
 * 100% client-side, zero-dependency TIFF 6.0 LZW compressor & decompressor (Section 13).
 * - Strict MSB-first bit packing (distinct from GIF LSB-first LZW)
 * - Exact TIFF 6.0 "early change" bit-width transitions (9 -> 10 -> 11 -> 12 bits)
 * - CLEAR = 256, EOI = 257, dictionary resets at 4094 entries
 * - Optional Horizontal Differencing Predictor (Predictor = 2)
 */

const CLEAR_CODE = 256;
const EOI_CODE = 257;
const FIRST_CODE = 258;
const MAX_TABLE_ENTRIES = 4094; // Clear safely before hitting 4096
const HASH_SIZE = 8192;
const HASH_MASK = HASH_SIZE - 1;

/**
 * Apply TIFF Predictor = 2 (Horizontal Differencing) in-place onto a copy of a strip.
 */
export function applyHorizontalPredictor(
  raw: Uint8Array,
  width: number,
  rows: number,
  samplesPerPixel: number
): Uint8Array {
  const out = new Uint8Array(raw.length);
  const rowBytes = width * samplesPerPixel;
  for (let y = 0; y < rows; y++) {
    const base = y * rowBytes;
    for (let s = 0; s < samplesPerPixel; s++) {
      out[base + s] = raw[base + s]!;
    }
    for (let i = samplesPerPixel; i < rowBytes; i++) {
      out[base + i] = (raw[base + i]! - raw[base + i - samplesPerPixel]!) & 0xff;
    }
  }
  return out;
}

/**
 * Inverse of TIFF Predictor = 2 (Horizontal Differencing) for independent decoding tests.
 */
export function undoHorizontalPredictor(
  diff: Uint8Array,
  width: number,
  rows: number,
  samplesPerPixel: number
): Uint8Array {
  const out = new Uint8Array(diff.length);
  const rowBytes = width * samplesPerPixel;
  for (let y = 0; y < rows; y++) {
    const base = y * rowBytes;
    for (let s = 0; s < samplesPerPixel; s++) {
      out[base + s] = diff[base + s]!;
    }
    for (let i = samplesPerPixel; i < rowBytes; i++) {
      out[base + i] = (diff[base + i]! + out[base + i - samplesPerPixel]!) & 0xff;
    }
  }
  return out;
}

/**
 * Compress a raw byte strip into a TIFF 6.0 compliant LZW bitstream (Compression = 5).
 */
export function compressTiffLzw(input: Uint8Array): Uint8Array {
  const len = input.length;
  // Worst-case expansion is ~1.5x plus small header; grow dynamically if needed
  let cap = Math.max(64, Math.ceil(len * 1.25) + 32);
  let out = new Uint8Array(cap);
  let outPos = 0;

  let bitBuf = 0;
  let bitCount = 0;

  const ensureCap = (extra: number) => {
    if (outPos + extra <= cap) return;
    const nextCap = Math.max(cap * 2, outPos + extra + 64);
    const next = new Uint8Array(nextCap);
    next.set(out.subarray(0, outPos));
    out = next;
    cap = nextCap;
  };

  const writeCode = (code: number, bits: number) => {
    bitBuf = (bitBuf << bits) | code;
    bitCount += bits;
    if (outPos + 4 > cap) ensureCap(16);
    while (bitCount >= 8) {
      bitCount -= 8;
      out[outPos++] = (bitBuf >>> bitCount) & 0xff;
    }
  };

  // Emit CLEAR at start of every strip (TIFF 6.0 spec)
  writeCode(CLEAR_CODE, 9);

  if (len === 0) {
    writeCode(EOI_CODE, 9);
    if (bitCount > 0) {
      ensureCap(2);
      out[outPos++] = (bitBuf << (8 - bitCount)) & 0xff;
    }
    return out.subarray(0, outPos);
  }

  const hashKeys = new Int32Array(HASH_SIZE).fill(-1);
  const hashVals = new Int32Array(HASH_SIZE);
  let nextCode = FIRST_CODE;
  let codeBits = 9;

  let omega = input[0]!;

  for (let i = 1; i < len; i++) {
    const k = input[i]!;
    const key = (omega << 8) | k;
    let slot = ((omega << 5) ^ (omega >>> 2) ^ (k * 2654435761)) & HASH_MASK;
    let found = -1;

    while (true) {
      const existing = hashKeys[slot]!;
      if (existing === -1) break;
      if (existing === key) {
        found = hashVals[slot]!;
        break;
      }
      slot = (slot + 1) & HASH_MASK;
    }

    if (found !== -1) {
      omega = found;
    } else {
      // Emit code for omega at current bit width
      writeCode(omega, codeBits);

      // Insert (omega, k) -> nextCode
      hashKeys[slot] = key;
      hashVals[slot] = nextCode;
      nextCode++;

      // TIFF 6.0 early-change transitions:
      // Decoder lags by 1 step; after reading the code that causes encoder's nextCode to reach
      // 512 / 1024 / 2048, decoder's table has reached 511 / 1023 / 2047 and bumps bit width immediately!
      if (nextCode === 512) {
        codeBits = 10;
      } else if (nextCode === 1024) {
        codeBits = 11;
      } else if (nextCode === 2048) {
        codeBits = 12;
      } else if (nextCode >= MAX_TABLE_ENTRIES) {
        writeCode(CLEAR_CODE, codeBits);
        hashKeys.fill(-1);
        nextCode = FIRST_CODE;
        codeBits = 9;
      }

      omega = k;
    }
  }

  // Emit final omega
  writeCode(omega, codeBits);

  // Critical TIFF 6.0 boundary case: if emitting final omega causes decoder's table to hit
  // 511 / 1023 / 2047 right after reading final omega, decoder bumps bit width BEFORE reading EOI!
  if (nextCode === 511) {
    codeBits = 10;
  } else if (nextCode === 1023) {
    codeBits = 11;
  } else if (nextCode === 2047) {
    codeBits = 12;
  }

  writeCode(EOI_CODE, codeBits);

  // Flush trailing bits padded with zeros on LSB side (MSB-first packing)
  if (bitCount > 0) {
    ensureCap(2);
    out[outPos++] = (bitBuf << (8 - bitCount)) & 0xff;
  }

  return out.subarray(0, outPos);
}

/**
 * Independent TIFF 6.0 LZW decompressor (MSB-first, early-change) for verification & tests.
 */
export function decompressTiffLzw(encoded: Uint8Array, expectedLength?: number): Uint8Array {
  let bytePos = 0;
  let bitBuf = 0;
  let bitCount = 0;

  const readCode = (bits: number): number => {
    while (bitCount < bits) {
      if (bytePos >= encoded.length) return EOI_CODE;
      bitBuf = (bitBuf << 8) | encoded[bytePos++]!;
      bitCount += 8;
    }
    bitCount -= bits;
    return (bitBuf >>> bitCount) & ((1 << bits) - 1);
  };

  const prefix = new Int32Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4096);

  let nextCode = FIRST_CODE;
  let codeBits = 9;
  let oldCode = -1;

  let cap = Math.max(64, expectedLength ?? encoded.length * 4);
  let out = new Uint8Array(cap);
  let outPos = 0;

  const appendBytes = (bytes: Uint8Array, count: number) => {
    if (outPos + count > cap) {
      const nextCap = Math.max(cap * 2, outPos + count + 256);
      const next = new Uint8Array(nextCap);
      next.set(out.subarray(0, outPos));
      out = next;
      cap = nextCap;
    }
    for (let i = count - 1; i >= 0; i--) {
      out[outPos++] = bytes[i]!;
    }
  };

  const emitString = (code: number): number => {
    let cur = code;
    let sp = 0;
    while (cur >= 256) {
      if (sp >= 4096) throw new Error('Corrupt TIFF LZW stream: dictionary cycle detected.');
      stack[sp++] = suffix[cur]!;
      cur = prefix[cur]!;
    }
    stack[sp++] = cur;
    appendBytes(stack, sp);
    return cur; // First byte of the emitted string
  };

  while (true) {
    const code = readCode(codeBits);
    if (code === EOI_CODE) break;

    if (code === CLEAR_CODE) {
      nextCode = FIRST_CODE;
      codeBits = 9;
      const first = readCode(codeBits);
      if (first === EOI_CODE) break;
      if (first === CLEAR_CODE) continue;
      if (first >= 256) {
        throw new Error(`Invalid first LZW code after CLEAR: ${first}`);
      }
      if (outPos + 1 > cap) {
        const nextCap = cap * 2;
        const next = new Uint8Array(nextCap);
        next.set(out.subarray(0, outPos));
        out = next;
        cap = nextCap;
      }
      out[outPos++] = first;
      oldCode = first;
      continue;
    }

    if (oldCode === -1) {
      // Handle rare stream missing leading CLEAR
      if (code >= 256) throw new Error(`Invalid initial LZW code: ${code}`);
      out[outPos++] = code;
      oldCode = code;
      continue;
    }

    let firstChar: number;
    if (code < nextCode) {
      firstChar = emitString(code);
    } else if (code === nextCode) {
      // Special KwKwK case
      let cur = oldCode;
      let sp = 0;
      while (cur >= 256) {
        stack[sp++] = suffix[cur]!;
        cur = prefix[cur]!;
      }
      firstChar = cur;
      stack[sp++] = firstChar;
      // Push firstChar at bottom (since appendBytes reverses stack[0..sp-1])
      if (outPos + sp + 1 > cap) {
        const nextCap = Math.max(cap * 2, outPos + sp + 64);
        const next = new Uint8Array(nextCap);
        next.set(out.subarray(0, outPos));
        out = next;
        cap = nextCap;
      }
      for (let i = sp - 1; i >= 0; i--) {
        out[outPos++] = stack[i]!;
      }
      out[outPos++] = firstChar;
    } else {
      throw new Error(`Invalid TIFF LZW code ${code} (table size ${nextCode}).`);
    }

    if (nextCode < 4096) {
      prefix[nextCode] = oldCode;
      suffix[nextCode] = firstChar;
      nextCode++;
      // TIFF 6.0 early-change bit-width increase on decoder
      if (nextCode === 511) codeBits = 10;
      else if (nextCode === 1023) codeBits = 11;
      else if (nextCode === 2047) codeBits = 12;
    }

    oldCode = code;
  }

  return out.subarray(0, outPos);
}
