/**
 * Kiểu dùng chung của bộ cắt âm thanh. Module thuần - không chạm mạng, đĩa, DB.
 */

/** Định dạng nhận ra từ BYTE THẬT, không tin đuôi tên hay MIME */
export type DinhDangAmThanh = "adts" | "mp3" | "mp4" | "wav" | "ogg" | "matroska" | "flac" | "amr" | "khong-ro";

/** Thông số header ADTS dựng từ AudioSpecificConfig của MP4 */
export type CauHinhAac = { profile: number; chiSoTanSo: number; kenh: number };

/**
 * Loại luồng sau khi tách (khung nằm trong `DayKhung`). `adts` có nghĩa khung là
 * mẫu AAC THÔ rút từ MP4 - phải gắn header ADTS 7 byte khi đóng đoạn; ADTS gốc
 * và MP3 thì khung đã tự mang header.
 */
export type LuongKhung = { loai: "aac" | "mp3"; adts: CauHinhAac | null };

/** Một đoạn gửi đi chép lời */
export type DoanAmThanh = {
  byte: Buffer;
  mime: string;
  tenTep: string;
  batDauGiay: number;
  ketThucGiay: number;
};

/**
 * Lỗi cắt có kiểu - caller chọn câu nói với người dùng theo mã:
 *  - `khong-ho-tro`: định dạng/codec bot không cắt được (AMR, Opus dài...)
 *  - `hong`: nhận ra định dạng nhưng cấu trúc hỏng / không có khung nào
 *  - `khong-co-am-thanh`: tệp hợp lệ nhưng không có luồng âm thanh (video câm)
 */
export type MaLoiCat = "khong-ho-tro" | "hong" | "khong-co-am-thanh";

export class LoiCatAmThanh extends Error {
  constructor(
    readonly ma: MaLoiCat,
    message: string,
  ) {
    super(message);
    this.name = "LoiCatAmThanh";
  }
}
