import { docDauAdts, docDauMp3, doDaiId3v2, type DauKhung } from "./dau-khung-am-thanh.js";
import type { DayKhung } from "./day-khung.js";

/**
 * Tách luồng khung tự mô tả (ADTS, MP3) bằng cách đi từ header này sang header
 * kế tiếp, không giải mã. Tin nhắn thoại Zalo là ADTS (AAC-LC mono 16/44,1 kHz,
 * đo 321 tệp thật); cắt ở ranh giới khung ra tệp hợp lệ, ffmpeg của router đọc
 * thẳng được.
 *
 * Dữ liệu người lạ:
 *  - gặp rác thì dò tiếp từng byte, nhưng sau quãng rác chỉ nhận một header khi
 *    header KẾ TIẾP cũng hợp lệ - hai byte 0xFFF1 lạc trong rác không đủ;
 *  - quãng rác dài hơn `TRAN_RAC` thì dừng: luồng thật không có 64 KB rác liền,
 *    còn dò từng byte qua cả trăm MB rác là khóa event loop cả giây;
 *  - khung cụt ở đuôi bị bỏ; vượt trần của `DayKhung` thì dừng ngay.
 */

const TRAN_RAC = 64 * 1024;

export function tachKhungTheoDau(
  buf: Buffer,
  batDau: number,
  docDau: (b: Buffer, p: number) => DauKhung | null,
  day: DayKhung,
): void {
  let p = batDau;
  let lienMach = true;
  let racTu = p;
  while (p + 4 <= buf.length) {
    const dau = docDau(buf, p);
    const het = dau ? p + dau.doDai : 0;
    const nhan = dau !== null && het <= buf.length && (lienMach || het === buf.length || docDau(buf, het) !== null);
    if (!nhan) {
      if (lienMach) racTu = p;
      lienMach = false;
      if (p - racTu > TRAN_RAC) return;
      p++;
      continue;
    }
    if (!day.them(p, dau!.doDai, dau!.giay)) return;
    lienMach = true;
    p = het;
  }
}

export function tachKhungAdts(buf: Buffer, day: DayKhung): void {
  tachKhungTheoDau(buf, doDaiId3v2(buf), docDauAdts, day);
}

export function tachKhungMp3(buf: Buffer, day: DayKhung): void {
  tachKhungTheoDau(buf, doDaiId3v2(buf), docDauMp3, day);
}
