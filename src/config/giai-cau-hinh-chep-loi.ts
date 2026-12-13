/**
 * Phần THUẦN của cấu hình chép lời: kiểu + hàm quyết định đường gọi. Không chạm DB để test,
 * nút thử và đường chép lời dùng chung được mà không mở SQLite - phần lưu nằm ở
 * `runtime-transcribe-settings.ts`.
 */

export type TranscribeSettings = {
  /** Dùng base URL + API key của LLM chính (mặc định) */
  dungChungLlm: boolean;
  baseUrl: string;
  model: string;
  apiKey: string;
};

/** Cấu hình một lần gọi - đúng hình dạng `goiRouterChepLoi` cần */
export type CauHinhGoiChepLoi = { url: string; apiKey: string; model: string };

/** Phần của LLM chính mà chép lời dùng chung - tách ra để hàm quyết định là hàm THUẦN */
export type LlmChoChepLoi = { goiThangHang: boolean; baseUrl: string; apiKey: string };

/**
 * Đường gọi chép lời thật sự, `null` = chưa đủ cấu hình. Dùng chung: cần LLM chính đi qua
 * router (gọi thẳng Anthropic/Google thì không có endpoint chép lời). Nhập riêng: cần đủ base
 * URL + API key của riêng nó, KHÔNG lấy lẫn key của LLM (lấy lẫn là gửi khóa chat tới một
 * endpoint người dùng chưa từng giao nó).
 */
export function giaiCauHinhChepLoi(s: TranscribeSettings, llm: LlmChoChepLoi): CauHinhGoiChepLoi | null {
  const model = s.model.trim();
  if (!model) return null;
  const nguon = s.dungChungLlm
    ? llm.goiThangHang
      ? null
      : { baseUrl: llm.baseUrl, apiKey: llm.apiKey }
    : { baseUrl: s.baseUrl, apiKey: s.apiKey };
  if (!nguon?.baseUrl || !nguon.apiKey) return null;
  return { url: `${nguon.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`, apiKey: nguon.apiKey, model };
}
