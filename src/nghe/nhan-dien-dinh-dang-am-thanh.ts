import { docDauAdts, docDauMp3, doDaiId3v2, type DauKhung } from "./dau-khung-am-thanh.js";
import type { DinhDangAmThanh } from "./kieu-am-thanh.js";

/**
 * Nhận diện định dạng âm thanh/video bằng byte đầu.
 *
 * Không tin đuôi tên: đo trên kho lưu trữ thật, URL tin thoại đuôi `.amr` vẫn
 * chở AAC ADTS, và đuôi tệp người gửi tự khai.
 *
 * ADTS/MP3 không có chữ ký cố định: dò trong 64 KB đầu (sau thẻ ID3v2 nếu có -
 * MP3 thật hay có đệm số 0 hoặc rác giữa thẻ và khung đầu) một vị trí có header
 * hợp lệ VÀ header kế tiếp đúng chỗ độ dài khai - hai lớp, để vài byte 0xFFF
 * ngẫu nhiên không biến một tệp lạ thành "âm thanh".
 */

/** Hộp cấp đầu hợp lệ của MP4 khi thiếu `ftyp` (tệp QuickTime cũ mở bằng `moov`/`mdat`) */
const HOP_DAU_MP4 = new Set(["ftyp", "moov", "mdat", "free", "skip", "wide", "pdin"]);
const CUA_SO_DO = 64 * 1024;

function coDongKhung(buf: Buffer, tu: number, docDau: (b: Buffer, p: number) => DauKhung | null): boolean {
  const den = Math.min(buf.length, tu + CUA_SO_DO);
  for (let p = tu; p < den; p++) {
    const d = docDau(buf, p);
    if (!d) continue;
    const het = p + d.doDai;
    if (het === buf.length || (het < buf.length && docDau(buf, het) !== null)) return true;
  }
  return false;
}

export function nhanDienDinhDangAmThanh(buf: Buffer): DinhDangAmThanh {
  if (buf.length < 12) return "khong-ro";
  const chu = (a: number, b: number) => buf.toString("latin1", a, b);

  if (chu(0, 4) === "RIFF" && chu(8, 12) === "WAVE") return "wav";
  if (chu(0, 4) === "OggS") return "ogg";
  if (chu(0, 4) === "fLaC") return "flac";
  if (chu(0, 5) === "#!AMR") return "amr";
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return "matroska";
  // Cỡ hộp 1 = cỡ 64 bit ở 8 byte sau, 0 = tới hết tệp - đều hợp lệ
  const coHop = buf.readUInt32BE(0);
  if (HOP_DAU_MP4.has(chu(4, 8)) && (coHop >= 8 || coHop === 1 || coHop === 0)) return "mp4";

  const p = doDaiId3v2(buf);
  if (coDongKhung(buf, p, docDauAdts)) return "adts";
  if (coDongKhung(buf, p, docDauMp3)) return "mp3";
  return "khong-ro";
}

/** MIME + đuôi gửi kèm khi đẩy nguyên tệp (không cắt) cho router */
export const MIME_THEO_DINH_DANG: Record<Exclude<DinhDangAmThanh, "khong-ro" | "amr">, { mime: string; duoi: string }> = {
  adts: { mime: "audio/aac", duoi: "aac" },
  mp3: { mime: "audio/mpeg", duoi: "mp3" },
  mp4: { mime: "audio/mp4", duoi: "m4a" },
  wav: { mime: "audio/wav", duoi: "wav" },
  ogg: { mime: "audio/ogg", duoi: "ogg" },
  matroska: { mime: "video/webm", duoi: "webm" },
  flac: { mime: "audio/flac", duoi: "flac" },
};
