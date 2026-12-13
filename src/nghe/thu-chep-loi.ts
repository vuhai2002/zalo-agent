import { giaiCauHinhChepLoi, type CauHinhGoiChepLoi, type LlmChoChepLoi, type TranscribeSettings } from "../config/giai-cau-hinh-chep-loi.js";
import { goiRouterChepLoi } from "./goi-router-chep-loi.js";

/**
 * Nút "Thử chép lời" trên modal Settings: gửi 0,5 giây im lặng tới đúng đường gọi mà bot sẽ
 * dùng. Gần như không tốn gì, nhưng lộ ra NGAY những lỗi cấu hình mà trước đây chỉ người dùng
 * thật mới gặp - ca 2026-12-13: khóa chat bị giới hạn model nên mọi lần chép lời trả 403, bot
 * chỉ nói được "tính năng đang trục trặc".
 *
 * Thử bằng giá trị ĐANG NHẬP trong modal (chưa lưu) để sửa-thử-sửa không phải lưu từng lần;
 * ô API key bỏ trống thì dùng key đã lưu - cùng quy ước với nút Lưu.
 */

export type GiaTriDangNhap = Partial<Pick<TranscribeSettings, "dungChungLlm" | "baseUrl" | "model" | "apiKey">>;

export type KetQuaThu = { ok: true; giay: number } | { ok: false; loi: string; goiY?: string };

/** Ghép giá trị đang nhập lên cấu hình đã lưu; key trống = giữ key đã lưu */
export function ghepGiaTriThu(daLuu: TranscribeSettings, dangNhap: GiaTriDangNhap): TranscribeSettings {
  return {
    dungChungLlm: dangNhap.dungChungLlm ?? daLuu.dungChungLlm,
    baseUrl: dangNhap.baseUrl ?? daLuu.baseUrl,
    model: dangNhap.model ?? daLuu.model,
    apiKey: dangNhap.apiKey || daLuu.apiKey,
  };
}

/** Câu nói vì sao chưa gọi được - khi `giaiCauHinhChepLoi` trả `null` */
export function lyDoThieuCauHinh(s: TranscribeSettings, llm: LlmChoChepLoi): string {
  if (!s.model.trim()) return "Chưa nhập model.";
  if (!s.dungChungLlm) return "Cần đủ Base URL và API key khi không dùng chung LLM chính.";
  if (llm.goiThangHang) {
    return "LLM chính đang gọi thẳng nhà cung cấp, không qua router nên không có endpoint chép lời. Bỏ dùng chung rồi nhập router riêng.";
  }
  return "LLM chính chưa có Base URL hoặc API key - cấu hình ở trang LLM trước.";
}

/** Gợi ý sửa theo chữ lỗi của router (đo trên 9Router 0.5.131) */
export function goiYChoLoiThu(chiTiet: string): string | undefined {
  if (/not allowed to use model/i.test(chiTiet)) {
    return "Khóa này chưa được phép dùng model trên router. Cho khóa quyền dùng model đó (hoặc tắt giới hạn model của khóa), hoặc bỏ dùng chung rồi nhập một khóa khác.";
  }
  if (/invalid model format/i.test(chiTiet)) {
    return "Router không nhận tên combo ở đường chép lời - nhập tên dạng provider/model, vd cx/transcribe.";
  }
  if (/HTTP 401/.test(chiTiet)) return "Router từ chối khóa: sai khóa hoặc khóa đã bị tắt.";
  if (/HTTP 404/.test(chiTiet)) return "Không có endpoint chép lời ở Base URL này - Base URL thường kết thúc bằng /v1.";
  return undefined;
}

/** WAV PCM 16-bit mono 16 kHz, toàn số 0 */
export function wavIm(giay: number): Buffer {
  const soMau = Math.round(16_000 * giay);
  const buf = Buffer.alloc(44 + soMau * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + soMau * 2, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16_000, 24);
  buf.writeUInt32LE(32_000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(soMau * 2, 40);
  return buf;
}

/** Trần cả lần thử: router quá tải thì `goiRouterChepLoi` tự chờ thử lại, nút bấm không chờ mãi */
const HAN_THU_MS = 45_000;

export async function thuChepLoi(
  cfg: CauHinhGoiChepLoi | null,
  lyDoNeuThieu: string,
  fetchFn: typeof fetch,
): Promise<KetQuaThu> {
  if (!cfg) return { ok: false, loi: lyDoNeuThieu };
  const batDau = Date.now();
  const kq = await goiRouterChepLoi(
    { byte: wavIm(0.5), mime: "audio/wav", tenTep: "thu-chep-loi.wav", batDauGiay: 0, ketThucGiay: 0.5 },
    {
      fetch: fetchFn,
      ngu: (ms, signal) =>
        new Promise((r) => {
          const t = setTimeout(r, ms);
          signal?.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
        }),
      cauHinh: () => cfg,
      hanMsMoiLan: 30_000,
    },
    AbortSignal.timeout(HAN_THU_MS),
  );
  if (kq.ok) return { ok: true, giay: Math.round((Date.now() - batDau) / 100) / 10 };
  const loi = kq.ma === "het-gio" ? "Hết giờ chờ router." : kq.chiTiet;
  return { ok: false, loi, goiY: goiYChoLoiThu(loi) };
}

/** Thử bằng giá trị đang nhập ghép lên cấu hình đã lưu */
export function thuVoiGiaTriDangNhap(
  daLuu: TranscribeSettings,
  dangNhap: GiaTriDangNhap,
  llm: LlmChoChepLoi,
  fetchFn: typeof fetch,
): Promise<KetQuaThu> {
  const s = ghepGiaTriThu(daLuu, dangNhap);
  return thuChepLoi(giaiCauHinhChepLoi(s, llm), lyDoThieuCauHinh(s, llm), fetchFn);
}
