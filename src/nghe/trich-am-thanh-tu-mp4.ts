import { duyetMauFragment, duyetMauStbl, laMp4PhanManh } from "./bang-mau-mp4.js";
import { TAN_SO_AAC } from "./dau-khung-am-thanh.js";
import type { DayKhung } from "./day-khung.js";
import { BoDoc, cacHopCon, timHop, timTheoDuong, type HopMp4 } from "./hop-mp4.js";
import { LoiCatAmThanh, type CauHinhAac, type LuongKhung } from "./kieu-am-thanh.js";

/**
 * Rút luồng âm thanh khỏi MP4/M4A/3GP/MOV mà không giải mã.
 *
 * Mẫu AAC trong MP4 là khung "thô" (không header) + cấu hình chung ở `esds`
 * (AudioSpecificConfig). Gắn lại cho mỗi mẫu một header ADTS 7 byte là ra luồng
 * ADTS chuẩn - cùng định dạng với tin nhắn thoại, cắt được ở ranh giới khung.
 * MP3 bọc trong MP4 thì mẫu chính là khung MP3, lấy nguyên.
 *
 * Không nhận: AMR (`samr`/`sawb`, ghi âm 3GP đời cũ), Opus, luồng mã hóa
 * (`enca`), AAC có PCE (channelConfiguration 0) - ADTS không chở được.
 *
 * Cố ý BỎ QUA edit list (`elst`): đo trên 400 video Zalo thật, 3 tệp có edit
 * list cắt bớt 1-4,8 giây ở luồng tiếng - số mẫu đọc ra khớp đúng `nb_frames`
 * của header, chỉ là trình phát không phát phần ngoài edit list. Hệ quả duy
 * nhất là tổng thời lượng dư vài giây (nhãn + suất phút), không đáng một bộ
 * phân tích edit list. Cùng phép đo: 206/206 m4a và 389/389 video có tiếng
 * đọc được, 11 video báo không tiếng đều đúng là không có luồng âm thanh.
 */

const OTI_AAC = new Set([0x40, 0x66, 0x67, 0x68]);
const OTI_MP3 = new Set([0x69, 0x6b]);

class DocBit {
  private bit = 0;
  constructor(private readonly b: Buffer) {}
  doc(n: number): number | null {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const byte = this.b[this.bit >> 3];
      if (byte === undefined) return null;
      v = v * 2 + ((byte >> (7 - (this.bit & 7))) & 1);
      this.bit++;
    }
    return v;
  }
}

/** AudioSpecificConfig -> thông số header ADTS. HE-AAC (SBR/PS) ghi theo lõi AAC-LC - bộ giải mã tự nhận SBR ngầm. */
export function docAudioSpecificConfig(asc: Buffer): CauHinhAac | null {
  const r = new DocBit(asc);
  const docAot = () => {
    const a = r.doc(5);
    return a === 31 ? (r.doc(6) ?? -1) + 32 : a;
  };
  const docChiSoTanSo = () => {
    const i = r.doc(4);
    if (i !== 15) return i;
    const tanSo = r.doc(24);
    const khop = TAN_SO_AAC.indexOf(tanSo ?? -1);
    return khop >= 0 ? khop : null;
  };
  let aot = docAot();
  const chiSoTanSo = docChiSoTanSo();
  const kenh = r.doc(4);
  if (aot === 5 || aot === 29) {
    docChiSoTanSo();
    aot = docAot();
  }
  if (aot === null || chiSoTanSo === null || kenh === null) return null;
  if (aot < 1 || aot > 4 || chiSoTanSo > 12 || kenh < 1 || kenh > 7) return null;
  return { profile: aot - 1, chiSoTanSo, kenh };
}

/** Ghi header ADTS 7 byte (không CRC) cho một khung `doDaiKhung` byte vào `out` tại `p` */
export function ghiDauAdts(out: Buffer, p: number, ch: CauHinhAac, doDaiKhung: number): void {
  const n = doDaiKhung + 7;
  out[p] = 0xff;
  out[p + 1] = 0xf1;
  out[p + 2] = (ch.profile << 6) | (ch.chiSoTanSo << 2) | (ch.kenh >> 2);
  out[p + 3] = ((ch.kenh & 3) << 6) | (n >> 11);
  out[p + 4] = (n >> 3) & 0xff;
  out[p + 5] = ((n & 7) << 5) | 0x1f;
  out[p + 6] = 0xfc;
}

export function dauAdts(ch: CauHinhAac, doDaiKhung: number): Buffer {
  const b = Buffer.alloc(7);
  ghiDauAdts(b, 0, ch, doDaiKhung);
  return b;
}

function docDoDaiMoTa(d: BoDoc): number | null {
  let n = 0;
  for (let i = 0; i < 4; i++) {
    const b = d.u8();
    if (b === null) return null;
    n = (n << 7) | (b & 0x7f);
    if (!(b & 0x80)) return n;
  }
  return n;
}

/** esds -> objectTypeIndication + AudioSpecificConfig */
function docEsds(buf: Buffer, esds: HopMp4): { oti: number; asc: Buffer | null } | null {
  const d = new BoDoc(buf, esds.noiDung + 4, esds.ket);
  if (d.u8() !== 0x03 || docDoDaiMoTa(d) === null) return null;
  d.boQua(2);
  const co = d.u8() ?? 0;
  if (co & 0x80) d.boQua(2);
  if (co & 0x40) d.boQua(d.u8() ?? 0);
  if (co & 0x20) d.boQua(2);
  if (d.u8() !== 0x04 || docDoDaiMoTa(d) === null) return null;
  const oti = d.u8();
  if (oti === null || !d.boQua(12)) return null;
  if (d.u8() !== 0x05) return { oti, asc: null };
  const n = docDoDaiMoTa(d);
  if (n === null || !d.con(n)) return { oti, asc: null };
  return { oti, asc: buf.subarray(d.p, d.p + n) };
}

type TrackAmThanh = { trak: HopMp4; trackId: number; timescale: number; loaiMau: string; esds: HopMp4 | undefined };

function docTrackAmThanh(buf: Buffer, trak: HopMp4): TrackAmThanh | null {
  const hdlr = timTheoDuong(buf, trak, ["mdia", "hdlr"]);
  if (!hdlr || buf.toString("latin1", hdlr.noiDung + 8, hdlr.noiDung + 12) !== "soun") return null;
  const tkhd = timHop(buf, trak, "tkhd");
  const mdhd = timTheoDuong(buf, trak, ["mdia", "mdhd"]);
  const stsd = timTheoDuong(buf, trak, ["mdia", "minf", "stbl", "stsd"]);
  if (!tkhd || !mdhd || !stsd) return null;
  const docU32 = (p: number, h: HopMp4) => (p + 4 <= h.ket ? buf.readUInt32BE(p) : 0);
  const trackId = docU32(tkhd.noiDung + 4 + (buf[tkhd.noiDung] === 1 ? 16 : 8), tkhd);
  const timescale = docU32(mdhd.noiDung + (buf[mdhd.noiDung] === 1 ? 20 : 12), mdhd);
  const muc = cacHopCon(buf, stsd.noiDung + 8, stsd.ket)[0];
  if (!muc || timescale === 0) return null;
  // QuickTime sound description v1/v2 dài hơn 16/36 byte trước các hộp con
  const phienBan = muc.noiDung + 10 <= muc.ket ? buf.readUInt16BE(muc.noiDung + 8) : 0;
  const tuCon = muc.noiDung + 28 + (phienBan === 1 ? 16 : phienBan === 2 ? 36 : 0);
  const con = cacHopCon(buf, tuCon, muc.ket);
  const wave = con.find((h) => h.loai === "wave");
  const esds = con.find((h) => h.loai === "esds") ?? (wave ? timHop(buf, wave, "esds") : undefined);
  return { trak, trackId, timescale, loaiMau: muc.loai, esds };
}

/**
 * Đổ mẫu âm thanh của track đầu tiên vào `day` (dừng ngay khi chạm trần của
 * nó) và trả loại luồng. Ném `LoiCatAmThanh` khi không có track âm thanh, codec
 * không hỗ trợ, hoặc không đọc được mẫu nào.
 */
export function trichAmThanhTuMp4(buf: Buffer, day: DayKhung): LuongKhung {
  const moov = cacHopCon(buf, 0, buf.length).find((h) => h.loai === "moov");
  if (!moov) throw new LoiCatAmThanh("hong", "MP4 không có hộp moov");
  const tracks = cacHopCon(buf, moov.noiDung, moov.ket)
    .filter((h) => h.loai === "trak")
    .map((t) => docTrackAmThanh(buf, t))
    .filter((t): t is TrackAmThanh => t !== null);
  if (tracks.length === 0) throw new LoiCatAmThanh("khong-co-am-thanh", "Tệp không có luồng âm thanh");

  const t = tracks[0]!;
  const ma = t.esds ? docEsds(buf, t.esds) : null;
  const laMp3 = t.loaiMau === ".mp3" || t.loaiMau === "mp3 " || (ma !== null && OTI_MP3.has(ma.oti));
  const cauHinh = !laMp3 && t.loaiMau === "mp4a" && ma && OTI_AAC.has(ma.oti) && ma.asc ? docAudioSpecificConfig(ma.asc) : null;
  if (!laMp3 && !cauHinh) throw new LoiCatAmThanh("khong-ho-tro", `Codec âm thanh chưa hỗ trợ: ${t.loaiMau}`);

  const them = (viTri: number, co: number, thoiLuong: number): boolean => {
    if (co === 0) return true;
    // ADTS chở tối đa 8191 byte mỗi khung (13 bit) - lớn hơn là tệp dựng
    if (cauHinh && co + 7 > 8191) throw new LoiCatAmThanh("hong", "Khung AAC quá lớn");
    return day.them(viTri, co, thoiLuong / t.timescale);
  };
  const stbl = timTheoDuong(buf, t.trak, ["mdia", "minf", "stbl"])!;
  duyetMauStbl(buf, stbl, them);
  if (day.so === 0 && day.vuot === null && laMp4PhanManh(buf)) duyetMauFragment(buf, moov, t.trackId, them);
  if (day.so === 0 && day.vuot === null) throw new LoiCatAmThanh("hong", "Không đọc được mẫu âm thanh nào");
  return { loai: laMp3 ? "mp3" : "aac", adts: cauHinh };
}
