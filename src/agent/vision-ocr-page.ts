import { streamText, type LanguageModel } from "ai";
import { createLogger } from "../shared/logger.js";
import { resolveLanguageModel } from "./llm-provider.js";
import { phanLoaiLoiProvider } from "./provider-error-classifier.js";
import { chayStream } from "./stream-text-result.js";

/**
 * Chép chữ MỘT trang tài liệu quét bằng MODEL CHÍNH (gửi ảnh trang) - phần OCR của tool đọc tệp.
 *
 * Không gửi tệp PDF thẳng: đo qua router, part PDF bị bỏ hẳn và model báo không thấy tệp. Ảnh trang
 * render sẵn (tiến trình con) thì model chính đọc đúng (15-16 giây một trang A4 dày chữ).
 *
 * KHÔNG thử lại ở đây - thử lại từng trang (chờ, giảm song song khi bị siết nhịp) là việc của bộ
 * điều phối (`attachments/ocr-cac-trang.ts`); hàm này chỉ báo lỗi đã PHÂN LOẠI. Không bao giờ ném.
 * Không log nội dung trang (dữ liệu nhạy cảm).
 */

const log = createLogger("vision-ocr-page");

export const PROMPT_CHEP_CHU_TRANG =
  "Chép lại NGUYÊN VĂN toàn bộ chữ trong ảnh trang tài liệu này, theo đúng thứ tự đọc. " +
  "Giữ nguyên ngôn ngữ gốc, KHÔNG dịch, KHÔNG tóm tắt, KHÔNG thêm lời bình. " +
  'Bảng thì chép thành từng dòng, các ô cách nhau bằng " | ". ' +
  "Chữ không đọc được thì ghi [không rõ]. Trang không có chữ thì trả đúng một dòng: [trang trống]";

export type AnhTrangOcr = { base64: string; mediaType: string };

/**
 * - `tam`: thử lại có ích (siết nhịp, 5xx, mạng, hết giờ, stream cụt).
 * - `sietNhip`: provider báo siết nhịp (429 / 503 kèm Retry-After) - bộ điều phối giảm song song.
 * Lỗi vĩnh viễn (400 ảnh hỏng, 401/403 khóa, thiếu cấu hình) thì `tam: false`.
 */
export type KetQuaChepTrang =
  | { ok: true; text: string; truncated: boolean }
  | { ok: false; tam: boolean; sietNhip: boolean };

/** Lời gọi model với một ảnh - tiêm được để test không cần provider thật */
export type GoiModelDocAnh = (
  anh: AnhTrangOcr,
  prompt: string,
  maxOutputTokens: number,
  abortSignal: AbortSignal,
) => Promise<{ text: string; truncated: boolean; tokenVao?: number; tokenRa?: number }>;

/** Đường thật: model chính (cùng cấu hình lượt chat), streaming như mọi lời gọi LLM khác */
export function taoGoiModelChinh(layModel: () => LanguageModel = () => resolveLanguageModel()): GoiModelDocAnh {
  return async (anh, prompt, maxOutputTokens, abortSignal) => {
    const result = await chayStream((onError) =>
      streamText({
        model: layModel(),
        messages: [
          {
            role: "user",
            content: [
              { type: "file", data: anh.base64, mediaType: anh.mediaType },
              { type: "text", text: prompt },
            ],
          },
        ],
        maxOutputTokens,
        abortSignal,
        // Thử lại do bộ điều phối OCR lo (có chờ + giảm song song); SDK tự thử thêm là nhân đôi lời gọi
        maxRetries: 0,
        onError,
      }),
    );
    const usage = result.totalUsage as { inputTokens?: number; outputTokens?: number };
    return {
      text: result.text.trim(),
      truncated: result.finishReason === "length",
      ...(usage.inputTokens !== undefined ? { tokenVao: usage.inputTokens } : {}),
      ...(usage.outputTokens !== undefined ? { tokenRa: usage.outputTokens } : {}),
    };
  };
}

/** Hết giờ (AbortSignal.timeout) hoặc stream đóng không có finish: thử lại được dù không có mã HTTP */
function laHetGioHoacStreamCut(err: unknown): boolean {
  const e = err as { name?: unknown } | null;
  const ten = typeof e?.name === "string" ? e.name : "";
  return ["TimeoutError", "AbortError", "AI_InvalidResponseDataError", "AI_NoOutputGeneratedError"].includes(ten);
}

export async function chepChuTrang(
  anh: AnhTrangOcr,
  p: { maxOutputTokens: number; hanMs: number },
  goi: GoiModelDocAnh = taoGoiModelChinh(),
): Promise<KetQuaChepTrang> {
  try {
    // Hủy hẳn luồng khi quá hạn (không chỉ bỏ chờ): một trang treo không được giữ cả loạt OCR
    const kq = await goi(anh, PROMPT_CHEP_CHU_TRANG, p.maxOutputTokens, AbortSignal.timeout(p.hanMs));
    log.info({ chars: kq.text.length, truncated: kq.truncated, tokenVao: kq.tokenVao, tokenRa: kq.tokenRa }, "Đã chép chữ một trang");
    return { ok: true, text: kq.text, truncated: kq.truncated };
  } catch (err) {
    const loai = phanLoaiLoiProvider(err);
    const sietNhip = loai === "rate_limit";
    const tam = sietNhip || loai === "transient" || laHetGioHoacStreamCut(err);
    log.warn({ err, loai, tam }, "Chép chữ trang thất bại");
    return { ok: false, tam, sietNhip };
  }
}
