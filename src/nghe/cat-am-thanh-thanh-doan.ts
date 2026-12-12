import { chiaDoanTheoKhung } from "./chia-doan-theo-khung.js";
import { DayKhung } from "./day-khung.js";
import { LoiCatAmThanh, type DoanAmThanh, type LuongKhung, type MaLoiCat } from "./kieu-am-thanh.js";
import { mocGio } from "./moc-gio.js";
import { MIME_THEO_DINH_DANG, nhanDienDinhDangAmThanh } from "./nhan-dien-dinh-dang-am-thanh.js";
import { tachKhungAdts, tachKhungMp3 } from "./tach-khung-tuan-tu.js";
import { ghiDauAdts, trichAmThanhTuMp4 } from "./trich-am-thanh-tu-mp4.js";

/**
 * Cắt một tệp âm thanh/video thành các đoạn router chép lời được (<= 120 giây,
 * <= 25 MiB mỗi đoạn), không giải mã và không cần ffmpeg.
 *
 *  - ADTS, MP3, MP4/M4A/3GP/MOV có AAC hoặc MP3: tách khung, cắt ở chỗ gần im
 *    lặng nhất. TRẦN THỜI LƯỢNG chặn ngay lúc tách (`DayKhung`): tệp dài hơn
 *    trần bị từ chối trước khi dựng đoạn nào, RAM không phình theo tệp.
 *  - WAV/OGG/WebM/FLAC: không tách khung được - gửi nguyên nếu vừa 25 MiB,
 *    router tự từ chối khi quá 120 giây. Thời lượng không biết trước (`null`).
 *  - AMR và định dạng lạ: không hỗ trợ (router cũng không nhận AMR).
 *
 * RAM đỉnh: buffer gốc + dãy khung (20 byte/khung, tối đa ~130 khung/giây trong
 * trần) + các đoạn (~= cỡ phần TIẾNG). Không ném: mọi lỗi trả về có mã.
 */

/** Trần byte mỗi đoạn - dưới 25 MiB của router một chút cho phần multipart */
export const TRAN_BYTE_MOI_DOAN = 24 * 1024 * 1024;

export type TuyChonCat = { toiDaGiayMoiDoan: number; cuaSoTimGiay: number; tranTongGiay: number };

export const TUY_CHON_CAT_MAC_DINH: TuyChonCat = { toiDaGiayMoiDoan: 110, cuaSoTimGiay: 30, tranTongGiay: 45 * 60 };

export type KetQuaCat =
  | { ok: true; doan: DoanAmThanh[]; tongGiay: number | null }
  | { ok: false; ma: MaLoiCat; chiTiet: string }
  /** Dài hơn `tranTongGiay` - dừng tách ngay khi chạm trần, nên không biết tổng thật */
  | { ok: false; ma: "qua-dai"; chiTiet: string };

function tachLuong(buf: Buffer, dinhDang: "adts" | "mp3" | "mp4", day: DayKhung): LuongKhung {
  if (dinhDang === "adts") {
    tachKhungAdts(buf, day);
    return { loai: "aac", adts: null };
  }
  if (dinhDang === "mp3") {
    tachKhungMp3(buf, day);
    return { loai: "mp3", adts: null };
  }
  return trichAmThanhTuMp4(buf, day);
}

/** Chép khung [tu, den) vào MỘT buffer cấp phát đúng cỡ; mẫu AAC thô được gắn header ADTS */
function dongDoan(buf: Buffer, day: DayKhung, luong: LuongKhung, k: { tuKhung: number; denKhung: number }): Buffer {
  const them = luong.adts ? 7 : 0;
  let tong = 0;
  for (let i = k.tuKhung; i < k.denKhung; i++) tong += day.co[i]! + them;
  if (tong > TRAN_BYTE_MOI_DOAN) throw new LoiCatAmThanh("khong-ho-tro", "bitrate quá cao, đoạn vượt 24 MiB");
  const out = Buffer.allocUnsafe(tong);
  let p = 0;
  for (let i = k.tuKhung; i < k.denKhung; i++) {
    const co = day.co[i]!;
    if (luong.adts) {
      ghiDauAdts(out, p, luong.adts, co);
      p += 7;
    }
    buf.copy(out, p, day.viTri[i]!, day.viTri[i]! + co);
    p += co;
  }
  return out;
}

export function catAmThanhThanhDoan(buf: Buffer, o: TuyChonCat = TUY_CHON_CAT_MAC_DINH): KetQuaCat {
  try {
    const dinhDang = nhanDienDinhDangAmThanh(buf);
    if (dinhDang === "khong-ro" || dinhDang === "amr") {
      return { ok: false, ma: "khong-ho-tro", chiTiet: `định dạng ${dinhDang}` };
    }
    if (dinhDang !== "adts" && dinhDang !== "mp3" && dinhDang !== "mp4") {
      if (buf.length > TRAN_BYTE_MOI_DOAN) return { ok: false, ma: "khong-ho-tro", chiTiet: `${dinhDang} quá lớn để gửi nguyên` };
      const { mime, duoi } = MIME_THEO_DINH_DANG[dinhDang];
      return { ok: true, tongGiay: null, doan: [{ byte: buf, mime, tenTep: `doan-01.${duoi}`, batDauGiay: 0, ketThucGiay: 0 }] };
    }

    const day = DayKhung.theoTranGiay(o.tranTongGiay);
    const luong = tachLuong(buf, dinhDang, day);
    if (day.vuot === "qua-dai") return { ok: false, ma: "qua-dai", chiTiet: `dài hơn ${mocGio(o.tranTongGiay)}` };
    if (day.vuot === "qua-nhieu") return { ok: false, ma: "hong", chiTiet: "quá nhiều khung so với thời lượng" };
    if (day.so === 0) return { ok: false, ma: "hong", chiTiet: `không tìm thấy khung ${dinhDang}` };

    const khoang = chiaDoanTheoKhung(day.giay, day.co, day.so, { toiDaGiay: o.toiDaGiayMoiDoan, cuaSoTimGiay: o.cuaSoTimGiay });
    const laAac = luong.loai === "aac";
    const doan = khoang.map((k, i) => ({
      byte: dongDoan(buf, day, luong, k),
      mime: laAac ? "audio/aac" : "audio/mpeg",
      tenTep: `doan-${String(i + 1).padStart(2, "0")}.${laAac ? "aac" : "mp3"}`,
      batDauGiay: k.batDauGiay,
      ketThucGiay: k.ketThucGiay,
    }));
    return { ok: true, doan, tongGiay: khoang[khoang.length - 1]!.ketThucGiay };
  } catch (err) {
    if (err instanceof LoiCatAmThanh) return { ok: false, ma: err.ma, chiTiet: err.message };
    // Bộ đọc đã kiểm biên mọi chỗ; tới được đây là lỗi lập trình hoặc tệp quái -
    // coi là tệp hỏng chứ không để lỗi thô chảy lên tool.
    return { ok: false, ma: "hong", chiTiet: "lỗi không lường trước khi đọc cấu trúc" };
  }
}
