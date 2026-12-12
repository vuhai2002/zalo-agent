/**
 * Đọc header MỘT khung ADTS / MPEG audio (MP3) và thẻ ID3v2 - dùng chung cho
 * bộ nhận diện định dạng và bộ tách khung. Module thuần, không cấp phát.
 *
 * ADTS và MP3 cùng mở đầu bằng 11 bit đồng bộ; phân biệt bằng 2 bit `layer`:
 * ADTS luôn là 00, MPEG audio thì khác 00.
 */

export const TAN_SO_AAC = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** Độ dài + thời lượng của khung bắt đầu tại một vị trí */
export type DauKhung = { doDai: number; giay: number };

/** Độ dài thẻ ID3v2 ở đầu tệp (0 nếu không có) - kích thước syncsafe 4 x 7 bit */
export function doDaiId3v2(buf: Buffer): number {
  if (buf.length < 10 || buf.toString("latin1", 0, 3) !== "ID3") return 0;
  const s = buf.subarray(6, 10);
  if (s.some((b) => b & 0x80)) return 0;
  const coChanTrang = (buf[5]! & 0x10) !== 0;
  return 10 + ((s[0]! << 21) | (s[1]! << 14) | (s[2]! << 7) | s[3]!) + (coChanTrang ? 10 : 0);
}

export function docDauAdts(buf: Buffer, p: number): DauKhung | null {
  if (p + 7 > buf.length || buf[p] !== 0xff || (buf[p + 1]! & 0xf6) !== 0xf0) return null;
  const tanSo = TAN_SO_AAC[(buf[p + 2]! >> 2) & 0xf];
  if (tanSo === undefined) return null;
  const coCrc = (buf[p + 1]! & 1) === 0;
  const doDai = ((buf[p + 3]! & 3) << 11) | (buf[p + 4]! << 3) | (buf[p + 5]! >> 5);
  if (doDai < (coCrc ? 9 : 7)) return null;
  return { doDai, giay: (1024 * ((buf[p + 6]! & 3) + 1)) / tanSo };
}

/** kbit/s theo [MPEG1 L1, L2, L3, MPEG2/2.5 L1, L2/L3], chỉ số 1..14 */
const BITRATE = [
  [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  [32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
];
/** Hz theo phiên bản: 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5 */
const TAN_SO_MP3: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/**
 * Bitrate tự do (chỉ số 0) không tính được độ dài khung nên không nhận. Khung
 * MP3 có "bit reservoir" (mượn byte khung trước) - cắt ở ranh giới khung thì
 * một hai khung đầu đoạn có thể rè, ffmpeg tự bỏ qua. Chấp nhận.
 */
export function docDauMp3(buf: Buffer, p: number): DauKhung | null {
  if (p + 4 > buf.length || buf[p] !== 0xff || (buf[p + 1]! & 0xe0) !== 0xe0) return null;
  const phienBan = (buf[p + 1]! >> 3) & 3;
  const lopBit = (buf[p + 1]! >> 1) & 3;
  const chiSoBitrate = buf[p + 2]! >> 4;
  const chiSoTanSo = (buf[p + 2]! >> 2) & 3;
  if (phienBan === 1 || lopBit === 0 || chiSoBitrate === 0 || chiSoBitrate === 15 || chiSoTanSo === 3) return null;
  const lop = 4 - lopBit;
  const tanSo = TAN_SO_MP3[phienBan]![chiSoTanSo]!;
  const dem = (buf[p + 2]! >> 1) & 1;
  const mpeg1 = phienBan === 3;
  const bitrate = BITRATE[mpeg1 ? lop - 1 : lop === 1 ? 3 : 4]![chiSoBitrate - 1]! * 1000;
  if (lop === 1) return { doDai: (Math.floor((12 * bitrate) / tanSo) + dem) * 4, giay: 384 / tanSo };
  const soMau = lop === 3 && !mpeg1 ? 576 : 1152;
  const doDai = Math.floor(((soMau / 8) * bitrate) / tanSo) + dem;
  return doDai >= 4 ? { doDai, giay: soMau / tanSo } : null;
}
