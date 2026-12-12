/**
 * Dựng luồng ADTS / MP3 / MP4 GIẢ cho test bộ cắt - CHỈ test dùng.
 *
 * Tệp thật dài vài phút (cần để ra nhiều đoạn) quá nặng để commit; dựng bằng
 * code thì vừa nhỏ vừa điều khiển được cỡ từng khung (giả "im lặng" ở đúng mốc
 * muốn kiểm). Đúng cấu trúc đã đối chiếu với tệp ffmpeg sinh trong `fixtures/`.
 */

/** AAC-LC 16 kHz mono: profile 1, chỉ số tần số 8, kênh 1 */
export const ASC_LC_16K_MONO = Buffer.from([0x14, 0x08]);

/** Một khung ADTS (header 7 byte, không CRC) với phần thân `soByteThan` byte */
export function khungAdtsGia(soByteThan: number, chiSoTanSo = 8, kenh = 1): Buffer {
  const n = soByteThan + 7;
  const b = Buffer.alloc(n, 0x21);
  b[0] = 0xff;
  b[1] = 0xf1;
  b[2] = (1 << 6) | (chiSoTanSo << 2) | (kenh >> 2);
  b[3] = ((kenh & 3) << 6) | (n >> 11);
  b[4] = (n >> 3) & 0xff;
  b[5] = ((n & 7) << 5) | 0x1f;
  b[6] = 0xfc;
  return b;
}

export function luongAdtsGia(coThan: number[]): Buffer {
  return Buffer.concat(coThan.map((c) => khungAdtsGia(c)));
}

/** Khung MPEG-1 Layer III 128 kbps 44,1 kHz không padding: 417 byte, 1152 mẫu */
export function khungMp3Gia(): Buffer {
  const b = Buffer.alloc(417, 0);
  b[0] = 0xff;
  b[1] = 0xfb;
  b[2] = 0x90;
  b[3] = 0x00;
  return b;
}

export function hop(loai: string, ...noiDung: Buffer[]): Buffer {
  const than = Buffer.concat(noiDung);
  const dau = Buffer.alloc(8);
  dau.writeUInt32BE(8 + than.length, 0);
  dau.write(loai, 4, "latin1");
  return Buffer.concat([dau, than]);
}

export function hopDay(loai: string, version: number, flags: number, ...noiDung: Buffer[]): Buffer {
  const vf = Buffer.alloc(4);
  vf.writeUInt32BE(((version & 0xff) << 24) | (flags & 0xffffff), 0);
  return hop(loai, vf, ...noiDung);
}

export function u32(...so: number[]): Buffer {
  const b = Buffer.alloc(4 * so.length);
  so.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4));
  return b;
}

function moTa(tag: number, ...noiDung: Buffer[]): Buffer {
  const than = Buffer.concat(noiDung);
  return Buffer.concat([Buffer.from([tag, 0x80, 0x80, 0x80, than.length]), than]);
}

export function esdsGia(asc: Buffer, oti = 0x40): Buffer {
  const dcd = moTa(0x04, Buffer.from([oti, 0x15, 0, 0, 0]), u32(0, 0), moTa(0x05, asc));
  return hopDay("esds", 0, 0, moTa(0x03, Buffer.from([0, 1, 0]), dcd, moTa(0x06, Buffer.from([2]))));
}

function mp4aGia(esds: Buffer, loai = "mp4a"): Buffer {
  const audioEntry = Buffer.alloc(28);
  audioEntry.writeUInt16BE(1, 6);
  audioEntry.writeUInt16BE(1, 16);
  audioEntry.writeUInt16BE(16, 18);
  audioEntry.writeUInt32BE(16000 << 16, 24);
  return hop(loai, audioEntry, esds);
}

type TuyChonMp4 = {
  mau: Buffer[];
  phanManh?: boolean;
  asc?: Buffer;
  oti?: number;
  timescale?: number;
  delta?: number;
  handler?: string;
  loaiMau?: string;
};

function trakGia(o: TuyChonMp4, bangMau: Buffer[]): Buffer {
  const tkhd = hopDay("tkhd", 0, 7, u32(0, 0, 1, 0, 0), Buffer.alloc(60));
  const mdhd = hopDay("mdhd", 0, 0, u32(0, 0, o.timescale ?? 16000, 0), Buffer.alloc(4));
  const hdlr = hopDay("hdlr", 0, 0, u32(0), Buffer.from(o.handler ?? "soun", "latin1"), Buffer.alloc(13));
  const stsd = hopDay("stsd", 0, 0, u32(1), mp4aGia(esdsGia(o.asc ?? ASC_LC_16K_MONO, o.oti), o.loaiMau));
  const stbl = hop("stbl", stsd, ...bangMau);
  return hop("trak", tkhd, hop("mdia", mdhd, hdlr, hop("minf", stbl)));
}

/** MP4 một track âm thanh, mẫu nằm liền nhau trong một `mdat` */
export function mp4Gia(o: TuyChonMp4): Buffer {
  const ftyp = hop("ftyp", Buffer.from("M4A \0\0\0\0isom", "latin1"));
  const delta = o.delta ?? 1024;
  const n = o.mau.length;
  const data = Buffer.concat(o.mau);
  if (o.phanManh) {
    const rong = [hopDay("stts", 0, 0, u32(0)), hopDay("stsc", 0, 0, u32(0)), hopDay("stsz", 0, 0, u32(0, 0)), hopDay("stco", 0, 0, u32(0))];
    const moov = hop("moov", trakGia(o, rong), hop("mvex", hopDay("trex", 0, 0, u32(1, 1, delta, 0, 0))));
    const dungMoof = (dataOffset: number) =>
      hop(
        "moof",
        hopDay("mfhd", 0, 0, u32(1)),
        hop("traf", hopDay("tfhd", 0, 0x20000, u32(1)), hopDay("trun", 0, 0x201, u32(n, dataOffset), ...o.mau.map((m) => u32(m.length)))),
      );
    const moof = dungMoof(dungMoof(0).length + 8);
    return Buffer.concat([ftyp, moov, moof, hop("mdat", data)]);
  }
  const dungMoov = (offsetMdat: number) =>
    hop(
      "moov",
      trakGia(o, [
        hopDay("stts", 0, 0, u32(1, n, delta)),
        hopDay("stsc", 0, 0, u32(1, 1, n, 1)),
        hopDay("stsz", 0, 0, u32(0, n), ...o.mau.map((m) => u32(m.length))),
        hopDay("stco", 0, 0, u32(1, offsetMdat)),
      ]),
    );
  const moov = dungMoov(0);
  return Buffer.concat([ftyp, dungMoov(ftyp.length + moov.length + 8), hop("mdat", data)]);
}
