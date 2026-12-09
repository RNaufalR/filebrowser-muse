import { describe, expect, it } from "vitest";
import { parseExif } from "@/utils/exif";

/**
 * Builds a minimal JPEG containing one EXIF APP1 segment. The TIFF
 * block is laid out programmatically: header, IFD0, external string
 * data, Exif SubIFD, GPS IFD (optional), GPS external data.
 */
function buildExifJpeg(
  opts: { gps?: boolean; bigEndian?: boolean } = {}
): Uint8Array {
  const le = !opts.bigEndian;
  const tiff: number[] = [];
  const push16 = (v: number) => {
    if (le) tiff.push(v & 0xff, (v >> 8) & 0xff);
    else tiff.push((v >> 8) & 0xff, v & 0xff);
  };
  const push32 = (v: number) => {
    if (le) (push16(v & 0xffff), push16((v >> 16) & 0xffff));
    else (push16((v >> 16) & 0xffff), push16(v & 0xffff));
  };
  const patch32 = (at: number, v: number) => {
    const bytes: number[] = [];
    if (le)
      bytes.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >> 24) & 0xff);
    else
      bytes.push((v >> 24) & 0xff, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff);
    for (let i = 0; i < 4; i++) tiff[at + i] = bytes[i];
  };
  const ascii = (s: string) => {
    const out: number[] = [];
    for (const ch of s) out.push(ch.charCodeAt(0));
    out.push(0);
    return out;
  };

  // Header
  if (le) tiff.push(0x49, 0x49);
  else tiff.push(0x4d, 0x4d);
  push16(42);
  push32(8); // IFD0 right after header

  // IFD0: 6 entries (with GPS pointer) or 5 (without)
  const ifd0Count = opts.gps ? 6 : 5;
  push16(ifd0Count);
  const ifd0EntriesStart = tiff.length;
  void ifd0EntriesStart;
  // Reserve entries; fill via helpers below using absolute positions.
  const entryPos: number[] = [];
  for (let i = 0; i < ifd0Count; i++) {
    entryPos.push(tiff.length);
    for (let j = 0; j < 12; j++) tiff.push(0);
  }
  push32(0); // next IFD

  const external: { at: number; bytes: number[] }[] = [];
  const writeEntry = (
    idx: number,
    tag: number,
    type: number,
    count: number,
    value: number | number[]
  ) => {
    const at = entryPos[idx];
    let p = at;
    const w16 = (v: number) => {
      if (le) {
        tiff[p] = v & 0xff;
        tiff[p + 1] = (v >> 8) & 0xff;
      } else {
        tiff[p] = (v >> 8) & 0xff;
        tiff[p + 1] = v & 0xff;
      }
      p += 2;
    };
    const w32 = (v: number) => {
      if (le) {
        w16(v & 0xffff);
        w16((v >> 16) & 0xffff);
      } else {
        w16((v >> 16) & 0xffff);
        w16(v & 0xffff);
      }
    };
    w16(tag);
    w16(type);
    w32(count);
    if (Array.isArray(value)) {
      if (value.length <= 4) {
        for (let i = 0; i < 4; i++) tiff[p + i] = value[i] ?? 0;
      } else {
        external.push({ at: p, bytes: value });
        w32(0); // patched later with the external offset
      }
    } else if (type === 3) {
      w16(value);
      w16(0);
    } else {
      w32(value);
    }
  };

  writeEntry(0, 0x010f, 2, 8, ascii("TestCam"));
  writeEntry(1, 0x0110, 2, 5, ascii("TC-1"));
  writeEntry(2, 0x0112, 3, 1, 6); // orientation
  writeEntry(3, 0x0132, 2, 20, ascii("2020:01:02 03:04:05"));
  const exifPtrIdx = 4;
  const gpsPtrIdx = 5;

  // Flush external data referenced by IFD0 entries.
  const externalOffsets = new Map<number, number>();
  for (const ext of external) {
    externalOffsets.set(ext.at, tiff.length);
    tiff.push(...ext.bytes);
  }
  for (const [at, off] of externalOffsets) patch32(at, off);
  external.length = 0;

  // Exif SubIFD: one entry, DateTimeOriginal.
  const exifIfdStart = tiff.length;
  push16(1);
  const subEntryPos = tiff.length;
  for (let j = 0; j < 12; j++) tiff.push(0);
  push32(0);
  {
    // write the single sub entry
    let p = subEntryPos;
    const w16 = (v: number) => {
      if (le) {
        tiff[p] = v & 0xff;
        tiff[p + 1] = (v >> 8) & 0xff;
      } else {
        tiff[p] = (v >> 8) & 0xff;
        tiff[p + 1] = v & 0xff;
      }
      p += 2;
    };
    const w32 = (v: number) => {
      if (le) {
        w16(v & 0xffff);
        w16((v >> 16) & 0xffff);
      } else {
        w16((v >> 16) & 0xffff);
        w16(v & 0xffff);
      }
    };
    w16(0x9003);
    w16(2);
    w32(20);
    external.push({ at: p, bytes: ascii("2024:05:01 12:30:00") });
    w32(0);
  }
  for (const ext of external) {
    const off = tiff.length;
    tiff.push(...ext.bytes);
    patch32(ext.at, off);
  }
  external.length = 0;

  // GPS IFD (optional): version + latitude rationals holding a real
  // coordinate (37° 46' 30") that must never surface in the output.
  let gpsIfdStart = 0;
  if (opts.gps) {
    gpsIfdStart = tiff.length;
    push16(2);
    const gpsEntries: number[] = [];
    for (let i = 0; i < 2; i++) {
      gpsEntries.push(tiff.length);
      for (let j = 0; j < 12; j++) tiff.push(0);
    }
    push32(0);
    // entry 0: GPSVersionID BYTE[4] = 2,3,0,0 inline
    {
      let p = gpsEntries[0];
      const w16 = (v: number) => {
        if (le) {
          tiff[p] = v & 0xff;
          tiff[p + 1] = (v >> 8) & 0xff;
        } else {
          tiff[p] = (v >> 8) & 0xff;
          tiff[p + 1] = v & 0xff;
        }
        p += 2;
      };
      const w32 = (v: number) => {
        if (le) {
          w16(v & 0xffff);
          w16((v >> 16) & 0xffff);
        } else {
          w16((v >> 16) & 0xffff);
          w16(v & 0xffff);
        }
      };
      w16(0x0000);
      w16(1);
      w32(4);
      tiff[p] = 2;
      tiff[p + 1] = 3;
      tiff[p + 2] = 0;
      tiff[p + 3] = 0;
    }
    // entry 1: GPSLatitude RATIONAL[3] external
    {
      let p = gpsEntries[1];
      const w16 = (v: number) => {
        if (le) {
          tiff[p] = v & 0xff;
          tiff[p + 1] = (v >> 8) & 0xff;
        } else {
          tiff[p] = (v >> 8) & 0xff;
          tiff[p + 1] = v & 0xff;
        }
        p += 2;
      };
      const w32 = (v: number) => {
        if (le) {
          w16(v & 0xffff);
          w16((v >> 16) & 0xffff);
        } else {
          w16((v >> 16) & 0xffff);
          w16(v & 0xffff);
        }
      };
      w16(0x0002);
      w16(5);
      w32(3);
      const latOff = tiff.length;
      // rationals 37/1, 46/1, 3000/100
      const rats: number[] = [];
      const rw32 = (v: number) => {
        if (le)
          rats.push(
            v & 0xff,
            (v >> 8) & 0xff,
            (v >> 16) & 0xff,
            (v >> 24) & 0xff
          );
        else
          rats.push(
            (v >> 24) & 0xff,
            (v >> 16) & 0xff,
            (v >> 8) & 0xff,
            v & 0xff
          );
      };
      rw32(37);
      rw32(1);
      rw32(46);
      rw32(1);
      rw32(3000);
      rw32(100);
      // value field holds the offset; write after reserving
      w32(latOff);
      tiff.push(...rats);
    }
  }

  // Patch SubIFD pointers in IFD0 now that offsets are known.
  writeEntry(exifPtrIdx, 0x8769, 4, 1, exifIfdStart);
  if (opts.gps) writeEntry(gpsPtrIdx, 0x8825, 4, 1, gpsIfdStart);

  // Wrap in a JPEG APP1 segment.
  const app1Data = [...ascii("Exif").slice(0, 4), 0, 0, ...tiff];
  const segLen = app1Data.length + 2;
  const jpeg = new Uint8Array(2 + 2 + segLen + 2);
  jpeg[0] = 0xff;
  jpeg[1] = 0xd8;
  jpeg[2] = 0xff;
  jpeg[3] = 0xe1;
  jpeg[4] = (segLen >> 8) & 0xff;
  jpeg[5] = segLen & 0xff;
  jpeg.set(app1Data, 6);
  jpeg[jpeg.length - 2] = 0xff;
  jpeg[jpeg.length - 1] = 0xd9;
  return jpeg;
}

describe("parseExif", () => {
  it("reads make, model, orientation and prefers DateTimeOriginal", () => {
    const info = parseExif(buildExifJpeg());
    expect(info).not.toBeNull();
    expect(info?.make).toBe("TestCam");
    expect(info?.model).toBe("TC-1");
    expect(info?.orientation).toBe(6);
    expect(info?.dateTime).toBe("2024:05:01 12:30:00");
    expect(info?.hasGPS).toBe(false);
  });

  it("handles big-endian TIFF blocks", () => {
    const info = parseExif(buildExifJpeg({ bigEndian: true }));
    expect(info?.make).toBe("TestCam");
    expect(info?.orientation).toBe(6);
  });

  it("detects GPS presence without exposing any coordinate data", () => {
    const info = parseExif(buildExifJpeg({ gps: true }));
    expect(info).not.toBeNull();
    expect(info?.hasGPS).toBe(true);
    // The fixture encodes latitude 37° 46' 30". None of it may appear
    // anywhere in the parsed result.
    const keys = Object.keys(info ?? {}).sort();
    expect(keys).toEqual([
      "dateTime",
      "hasGPS",
      "make",
      "model",
      "orientation",
    ]);
    const serialized = JSON.stringify(info);
    expect(serialized).not.toContain("37");
    expect(serialized).not.toContain("46");
    expect((info as any).latitude).toBeUndefined();
    expect((info as any).longitude).toBeUndefined();
    expect((info as any).gps).toBeUndefined();
  });

  it("returns null for non-JPEG input", () => {
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    expect(parseExif(png)).toBeNull();
  });

  it("returns null for a JPEG without an EXIF segment", () => {
    expect(parseExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
  });

  it("returns null instead of throwing on truncated EXIF", () => {
    const full = buildExifJpeg({ gps: true });
    expect(parseExif(full.slice(0, 20))).toBeNull();
    expect(parseExif(full.slice(0, 60))).toBeNull();
    expect(parseExif(new Uint8Array(0))).toBeNull();
    expect(parseExif(new Uint8Array([0xff, 0xd8, 0xff, 0xe1]))).toBeNull();
  });
});
