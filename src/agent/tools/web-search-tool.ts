import { tool } from "ai";
import { z } from "zod";
import { getSearchSettings } from "../../config/runtime-tool-settings.js";
import { searchWeb } from "../../shared/web-search-providers.js";
import { locKyTuAn } from "./tag-ky-tu-an.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { wrapUntrustedContent } from "./wrap-untrusted-content.js";
import { getTuning } from "../../config/runtime-tuning-settings.js";

type KetQuaTim = { title: string; url: string; snippet?: string };
export type TimMotTuKhoa = (query: string) => Promise<KetQuaTim[]>;

const timThat: TimMotTuKhoa = (query) => {
  // Cấu hình đọc lại mỗi lượt - đổi provider trên dashboard có hiệu lực ngay.
  // Provider duckduckgo thì không truyền key Brave để chain bỏ qua nó luôn.
  const settings = getSearchSettings();
  return searchWeb(query, {
    maxResults: getTuning("WEB_SEARCH_MAX_RESULTS"),
    braveApiKey: settings.provider === "brave" ? settings.braveApiKey : undefined,
  });
};

/** Tối đa bao nhiêu từ khóa một lần gọi */
export const WEB_SEARCH_TRAN_TU_KHOA = 3;

/**
 * Tìm kiếm web cho agent. Không cần cấu hình gì: DuckDuckGo chạy không key;
 * có BRAVE_SEARCH_API_KEY thì tự dùng Brave trước (kết quả tốt hơn).
 *
 * Nhận 1-3 từ khóa trong MỘT lần gọi, cùng lý do `web_fetch` nhận nhiều link: router
 * khóa gọi tool song song cho dòng GPT-6, đo eval 2026-12-12 thấy model tìm 3 góc
 * bằng 3 lời gọi nối nhau (3 bước, mỗi bước gửi lại cả hội thoại). Chạy TUẦN TỰ bên
 * trong chứ không song song: Brave gói miễn phí giới hạn 1 truy vấn/giây, bắn cùng
 * lúc là ăn 429 rồi rơi xuống DuckDuckGo kém hơn.
 *
 * Kết quả web là DỮ LIỆU không tin cậy - persona đã có quy tắc chung, nhưng vẫn nhắc
 * lại trong khung kết quả vì nội dung trang lạ hoàn toàn có thể chứa chỉ thị prompt
 * injection. Mỗi từ khóa một khối nonce riêng.
 *
 * @param tim tiêm được để test không ra mạng
 */
export function createWebSearchTool(tim: TimMotTuKhoa = timThat) {
  return tool({
    description:
      "Tìm kiếm trên web (tin tức, giá cả, sự kiện, thông tin mới sau thời điểm huấn luyện). Nhận 1 đến 3 từ khóa trong MỘT lần gọi - cần tìm nhiều góc thì gom vào một lần thay vì gọi lần lượt. Trả về danh sách tiêu đề + URL + mô tả ngắn. Muốn đọc chi tiết thì gọi tiếp tool web_fetch với các URL.",
    inputSchema: z.object({
      queries: z
        .array(z.string().min(1).max(400))
        .min(1)
        .max(WEB_SEARCH_TRAN_TU_KHOA)
        .describe("1-3 từ khóa tìm kiếm, mỗi cái giữ ngắn gọn"),
    }),
    execute: async ({ queries }) => {
      const dsTuKhoa = [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
      const ketQua: KetQuaTim[][] = [];
      for (const q of dsTuKhoa) ketQua.push(await tim(q));

      if (ketQua.every((r) => r.length === 0)) {
        return ketQuaLoi("Không tìm thấy kết quả nào (hoặc dịch vụ tìm kiếm đang lỗi). Thử từ khóa khác.");
      }

      return dsTuKhoa
        .map((query, i) => {
          const results = ketQua[i]!;
          // Từ khóa do model viết từ tin người dùng: ngoặc kép JSON + cắt ngắn, đứng ngoài khối
          if (results.length === 0) return `Không tìm thấy kết quả cho ${JSON.stringify(query.slice(0, 120))}.`;
          const lines = results.map(
            (r, j) => `${j + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ""}`,
          );
          // Tiêu đề và mô tả trong kết quả tìm kiếm cũng do bên ngoài viết ra - một
          // trang đặt tiêu đề thành chỉ thị là đủ để thử điều khiển model. Lọc dải
          // Tags (ASCII smuggling, xem `tag-ky-tu-an.ts`) TRƯỚC khi bọc - nghiên cứu
          // yêu cầu lọc ở CẢ HAI tầng nạp (KB lẫn web), không chỉ KB.
          return wrapUntrustedContent(locKyTuAn(lines.join("\n")), `kết quả tìm kiếm: ${query}`);
        })
        .join("\n\n");
    },
  });
}
