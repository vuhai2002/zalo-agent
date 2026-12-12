import { tool } from "ai";
import { z } from "zod";
import { getFetchSettings } from "../../config/runtime-tool-settings.js";
import { extractHtmlTitle, htmlToReadableText } from "../../shared/html-to-text.js";
import { laNoiDungHtml } from "./web-fetch-content-type.js";
import { fetchViaJinaReader } from "../../shared/jina-reader-fallback.js";
import { createLogger } from "../../shared/logger.js";
import { downloadFromPublicUrl } from "../../shared/safe-remote-download.js";
import { locKyTuAn } from "./tag-ky-tu-an.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { wrapUntrustedContent } from "./wrap-untrusted-content.js";
import { getTuning } from "../../config/runtime-tuning-settings.js";

// HTML 3MB là quá đủ cho trang tin/bài viết; cap TRƯỚC khi parse để trang
// khổng lồ không ăn RAM. Text trả cho model cap riêng (WEB_FETCH_MAX_CHARS)
// để không phình context.
const MAX_HTML_BYTES = 3 * 1024 * 1024;

/**
 * Dưới ngưỡng này coi như "fetch được nhưng rỗng" - trang render bằng
 * JavaScript hay ra vài chục ký tự khung sườn. Đáng để thử lại qua Jina.
 */
const TOO_LITTLE_TEXT = 200;

const log = createLogger("web-fetch");

export type FetchedPage = { text: string; title: string; via: "truc-tiep" | "jina-reader" };

/** Tự fetch: nhanh, riêng tư, miễn phí. Hỏng thì trả null để rơi xuống lưới đỡ. */
async function fetchDirect(url: string, signal?: AbortSignal): Promise<FetchedPage | null> {
  try {
    const file = await downloadFromPublicUrl(url, { maxBytes: MAX_HTML_BYTES, signal });
    const raw = file.data.toString("utf-8");
    const isHtml = laNoiDungHtml(file.mediaType, raw);
    const text = isHtml ? htmlToReadableText(raw) : raw.trim();
    if (text.length < TOO_LITTLE_TEXT) {
      log.debug({ url, length: text.length }, "Fetch trực tiếp ra quá ít chữ");
      return null;
    }
    return { text, title: isHtml ? extractHtmlTitle(raw) : "", via: "truc-tiep" };
  } catch (err) {
    log.debug({ url, err }, "Fetch trực tiếp thất bại");
    return null;
  }
}

/**
 * Đọc MỘT trang theo chuỗi 2 tầng (pattern ExtractorChain của GoClaw): tự fetch
 * trước cho nhanh và riêng tư, hỏng hoặc ra quá ít chữ thì đẩy qua Jina Reader -
 * dịch vụ này render được trang JavaScript và qua được một phần chặn bot.
 *
 * Tầng tự fetch đi qua safe-remote-download nên thừa hưởng toàn bộ guard SSRF.
 * Tầng Jina gửi URL ra bên thứ ba, tắt được bằng WEB_FETCH_FALLBACK_ENABLED.
 */
export type DocMotTrang = (url: string, maxChars: number, signal?: AbortSignal) => Promise<FetchedPage | null>;

const docMotTrangThat: DocMotTrang = async (url, maxChars, signal) => {
  const page = await fetchDirect(url, signal);
  if (page || !getFetchSettings().fallbackEnabled) return page;
  const jina = await fetchViaJinaReader(url, { maxChars, signal });
  return jina ? { ...jina, via: "jina-reader" } : null;
};

/**
 * Tối đa bao nhiêu link một lần gọi. KHÔNG lấy 5 như `web_extract` của hermes-agent: với
 * ngân sách 2 x trần chia đều, 4-5 link thì mỗi trang còn 7.500 / 6.000 ký tự - dưới mốc
 * 8.000 đã gây lỗi thật (bảng kết quả xổ số nằm sau ký tự 8.300, xem `WEB_FETCH_MAX_CHARS`
 * trong env.ts). 3 link: mỗi trang 10.000, tổng vẫn 2 lần trần.
 */
export const WEB_FETCH_TRAN_URL = 3;

/**
 * Đọc 1-3 URL trong MỘT lần gọi.
 *
 * Vì sao nhận nhiều link: router khóa gọi tool song song cho cả dòng GPT-6 (9Router
 * `codex.js` ép `parallel_tool_calls=false`, còn nguyên ở 0.6.1), nên luật "đọc 2-3
 * trang CÙNG MỘT LÚC" không làm được - mỗi trang thành một bước, mỗi bước gửi lại cả
 * hội thoại (lượt tra web 4-5 bước, 39-48 giây). Gom link vào một lời gọi thì một
 * bước đọc hết, tải song song ở đây.
 *
 * Ngân sách chữ: mỗi trang `min(WEB_FETCH_MAX_CHARS, 2 x WEB_FETCH_MAX_CHARS / n)` -
 * một trang y như trước, ba trang mỗi trang 2/3 trần (tổng không quá 2 lần trần).
 * Mỗi trang bọc RIÊNG một khối nonce: gộp chung một khối là trang này viết được chữ
 * giả làm "hết trang kia". Trang hỏng thành một dòng NGOÀI khối; hỏng hết mới là
 * `ketQuaLoi` (để `tool-loop-guard` thấy).
 *
 * @param docTrang tiêm được để test không ra mạng
 */
export function createWebFetchTool(docTrang: DocMotTrang = docMotTrangThat) {
  return tool({
    description:
      "Đọc nội dung văn bản của trang web theo URL (http/https công khai) - nhận 1 đến 3 link trong MỘT lần gọi, đọc song song. Đọc nhiều link thì mỗi trang bị cắt ngắn hơn - trang cần đọc kỹ tới cuối (bảng số liệu dài) thì đọc riêng. Cần đọc nhiều trang thì gom hết link vào một lần gọi thay vì gọi lần lượt. Dùng sau web_search để đọc chi tiết, hoặc khi người dùng gửi link. Trang cần đăng nhập thì không đọc được.",
    inputSchema: z.object({
      urls: z
        .array(z.string().url())
        .min(1)
        .max(WEB_FETCH_TRAN_URL)
        .describe("1-3 URL đầy đủ, vd [\"https://example.com/bai-viet\"]"),
    }),
    execute: async ({ urls }, { abortSignal }) => {
      const maxChars = getTuning("WEB_FETCH_MAX_CHARS");
      const dsUrl = [...new Set(urls)];
      const nganSach = Math.min(maxChars, Math.floor((2 * maxChars) / dsUrl.length));

      // `abortSignal` do AI SDK cấp, bắn khi lượt hết `LLM_TURN_TIMEOUT_MS` hoặc
      // bị hủy. Forward xuống tận socket để URL người lạ treo/nhỏ giọt không tải
      // nền sau khi lượt đã bỏ cuộc.
      const trang = await Promise.all(dsUrl.map((url) => docTrang(url, nganSach, abortSignal)));

      if (trang.every((p) => !p)) {
        return ketQuaLoi(
          dsUrl.length === 1
            ? `Không đọc được trang ${dsUrl[0]}. Trang có thể chặn bot hoặc yêu cầu đăng nhập - thử một nguồn khác.`
            : `Không đọc được trang nào trong ${dsUrl.length} link. Các trang có thể chặn bot hoặc yêu cầu đăng nhập - thử nguồn khác.`,
        );
      }

      return dsUrl
        .map((url, i) => {
          const page = trang[i];
          if (!page) return `Không đọc được trang ${url} - trang có thể chặn bot hoặc yêu cầu đăng nhập.`;
          log.info({ url, via: page.via, length: page.text.length }, "Đã đọc trang web");
          // Đọc nhiều trang thì câu cắt phải chỉ đường: trang bị cắt vì CHIA ngân sách, gọi lại
          // riêng link đó là đọc được tới trần đầy đủ - thiếu câu này model tưởng trang hết chữ
          const ghiChuCat =
            dsUrl.length > 1
              ? `[...đã cắt vì đọc ${dsUrl.length} trang cùng lúc - cần phần sau thì gọi lại web_fetch với riêng link này]`
              : "[...đã cắt bớt, trang còn dài]";
          const body = page.text.length > nganSach ? `${page.text.slice(0, nganSach)}\n${ghiChuCat}` : page.text;
          // Lọc dải Tags (ASCII smuggling, xem `tag-ky-tu-an.ts`) TRƯỚC khi bọc -
          // trang web là nguồn KHÔNG kiểm soát y hệt tài liệu KB, nghiên cứu yêu
          // cầu lọc ở CẢ HAI tầng nạp.
          return wrapUntrustedContent(locKyTuAn(body), `${url}${page.title ? ` - ${page.title}` : ""}`);
        })
        .join("\n\n");
    },
  });
}
