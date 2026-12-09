/**
 * Minimal, dependency-free JPEG EXIF reader (doc Phase 5).
 *
 * Reads only the handful of TIFF fields the preview displays:
 * orientation, camera make/model and capture date. It also detects
 * the *presence* of a GPS IFD.
 *
 * Privacy rules (hard):
 * - GPS coordinate tags are never read, returned or logged. The only
 *   GPS-derived output is the boolean `hasGPS`, so the UI can warn
 *   that the file contains location data without exposing it.
 * - Nothing is uploaded anywhere; parsing happens locally on bytes
 *   the preview already has access to.
 * - The original file is never modified. Orientation is reported,
 *   not applied — browsers already honour EXIF orientation for
 *   display via `image-orientation: from-image` behaviour.
 *
 * The parser is fully bounds-checked and returns null on any
 * malformed input instead of throwing.
 */

export interface ExifInfo {
  orientation?: number;
  make?: string;
  model?: string;
  /** DateTimeOriginal if present, else the TIFF DateTime. */
  dateTime?: string;
  /** True when a non-empty GPS IFD exists. Coordinates are never read. */
  hasGPS: boolean;
}

const TYPE_SIZES: Record<number, number> = {
  1: 1, // BYTE
  2: 1, // ASCII
  3: 2, // SHORT
  4: 4, // LONG
  5: 8, // RATIONAL
  7: 1, // UNDEFINED
  9: 4, // SLONG
  10: 8, // SRATIONAL
};

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  valueOffset: number; // offset of the raw value field within the TIFF block
}

class TiffReader {
  private view: DataView;
  private base: number; // offset of the TIFF header within the buffer
  private little: boolean;

  constructor(buf: Uint8Array, base: number) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    this.base = base;
    // 0x4949 = "II" little-endian, 0x4D4D = "MM" big-endian.
    const b0 = buf[base];
    const b1 = buf[base + 1];
    if (b0 === 0x49 && b1 === 0x49) this.little = true;
    else if (b0 === 0x4d && b1 === 0x4d) this.little = false;
    else throw new Error("bad byte order");
    if (this.u16(2) !== 42) throw new Error("bad TIFF magic");
  }

  private inRange(off: number, len: number): boolean {
    return (
      this.base + off >= 0 &&
      this.base + off + len <= this.view.byteLength &&
      off >= 0 &&
      len >= 0
    );
  }

  u16(off: number): number {
    if (!this.inRange(off, 2)) throw new Error("u16 out of range");
    return this.view.getUint16(this.base + off, this.little);
  }

  u32(off: number): number {
    if (!this.inRange(off, 4)) throw new Error("u32 out of range");
    return this.view.getUint32(this.base + off, this.little);
  }

  /** Read an IFD at a TIFF-relative offset. Returns null when invalid. */
  readIfd(off: number): IfdEntry[] | null {
    try {
      const count = this.u16(off);
      const entries: IfdEntry[] = [];
      for (let i = 0; i < count; i++) {
        const at = off + 2 + i * 12;
        if (!this.inRange(at, 12)) return null;
        entries.push({
          tag: this.u16(at),
          type: this.u16(at + 2),
          count: this.u32(at + 4),
          valueOffset: at + 8,
        });
      }
      return entries;
    } catch {
      return null;
    }
  }

  /** Resolve an entry's value location (inline or via offset). */
  private valuePos(e: IfdEntry): number | null {
    const size = TYPE_SIZES[e.type];
    if (size === undefined) return null;
    const total = size * e.count;
    if (total <= 4) return e.valueOffset;
    try {
      return this.u32(e.valueOffset);
    } catch {
      return null;
    }
  }

  ascii(e: IfdEntry): string | undefined {
    if (e.type !== 2) return undefined;
    const pos = this.valuePos(e);
    if (pos === null || !this.inRange(pos, e.count)) return undefined;
    let out = "";
    for (let i = 0; i < e.count; i++) {
      const c = this.view.getUint8(this.base + pos + i);
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    const trimmed = out.trim();
    return trimmed === "" ? undefined : trimmed;
  }

  shortValue(e: IfdEntry): number | undefined {
    if (e.type !== 3 || e.count < 1) return undefined;
    const pos = this.valuePos(e);
    if (pos === null) return undefined;
    try {
      return this.view.getUint16(this.base + pos, this.little);
    } catch {
      return undefined;
    }
  }

  longValue(e: IfdEntry): number | undefined {
    if (e.type === 4 && e.count >= 1) {
      const pos = this.valuePos(e);
      if (pos === null) return undefined;
      try {
        return this.view.getUint32(this.base + pos, this.little);
      } catch {
        return undefined;
      }
    }
    if (e.type === 3) return this.shortValue(e);
    return undefined;
  }
}

function parseTiff(buf: Uint8Array, tiffStart: number): ExifInfo | null {
  const tiff = new TiffReader(buf, tiffStart);
  const ifd0Offset = tiff.u32(4);
  const ifd0 = tiff.readIfd(ifd0Offset);
  if (!ifd0) return null;

  const info: ExifInfo = { hasGPS: false };
  let exifIfdOffset: number | undefined;
  let gpsIfdOffset: number | undefined;

  for (const e of ifd0) {
    switch (e.tag) {
      case 0x010f:
        info.make = tiff.ascii(e);
        break;
      case 0x0110:
        info.model = tiff.ascii(e);
        break;
      case 0x0112:
        info.orientation = tiff.shortValue(e);
        break;
      case 0x0132:
        info.dateTime = tiff.ascii(e);
        break;
      case 0x8769:
        exifIfdOffset = tiff.longValue(e);
        break;
      case 0x8825:
        gpsIfdOffset = tiff.longValue(e);
        break;
    }
  }

  if (exifIfdOffset) {
    const sub = tiff.readIfd(exifIfdOffset);
    if (sub) {
      for (const e of sub) {
        if (e.tag === 0x9003) {
          info.dateTime = tiff.ascii(e) ?? info.dateTime;
        }
      }
    }
  }

  if (gpsIfdOffset) {
    const gps = tiff.readIfd(gpsIfdOffset);
    // Presence of a non-empty GPS IFD is all we report. Coordinate
    // tags (0x0002/0x0004 and friends) are deliberately never read.
    info.hasGPS = gps !== null && gps.length > 0;
  }

  return info;
}

/**
 * Parse EXIF info from the leading bytes of a JPEG file. Returns null
 * for non-JPEG input, missing EXIF segments and corrupt data.
 */
export function parseExif(input: ArrayBuffer | Uint8Array): ExifInfo | null {
  try {
    const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;

    let off = 2;
    while (off + 4 <= buf.length) {
      if (buf[off] !== 0xff) return null;
      const marker = buf[off + 1];
      if (marker === 0xda || marker === 0xd9) return null; // SOS / EOI
      const len = (buf[off + 2] << 8) | buf[off + 3];
      if (len < 2) return null;
      if (marker === 0xe1) {
        const dataStart = off + 4;
        // "Exif\0\0"
        if (
          dataStart + 6 <= buf.length &&
          buf[dataStart] === 0x45 &&
          buf[dataStart + 1] === 0x78 &&
          buf[dataStart + 2] === 0x69 &&
          buf[dataStart + 3] === 0x66 &&
          buf[dataStart + 4] === 0x00 &&
          buf[dataStart + 5] === 0x00
        ) {
          return parseTiff(buf, dataStart + 6);
        }
      }
      off += 2 + len;
    }
    return null;
  } catch {
    return null;
  }
}
