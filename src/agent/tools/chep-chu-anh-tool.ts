import { tool } from "ai";
import { z } from "zod";
import { getEffectiveLlmSettings } from "../../config/runtime-llm-settings.js";
import { getVisionSettings, isSidecarConfigured, type VisionSidecarSettings } from "../../config/runtime-vision-settings.js";
import { modelReadsImages } from "../model-vision-detection.js";
import { soKhopHaiBanDoc } from "../so-khop-hai-ban-doc-anh.js";
import { defaultCaller, type SidecarCaller } from "../vision-sidecar-caller.js";
import { chonAnhCuaLuot, RECENT_IMAGE_LIMIT } from "./chon-anh-cua-luot.js";
import type { ToolContext } from "./index.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { wrapUntrustedContent } from "./wrap-untrusted-content.js";

/**
 * Tool `chep_chu_anh`: chép NGUYÊN VĂN chữ trong một ảnh, đọc bằng HAI model độc lập rồi máy so từng chữ.
 *
 * Ca thật: ảnh bảng danh sách + "note ra để tui copy" -> bot chép "Tĩnh" thành "Tịnh" (và lần đo khác
 * "Nhu" thành "Như"). Đo trên ảnh thật, mỗi lời dặn chép đúng 6 lần:
 * - model phụ (`cx/gpt-6.1-terra`): "Tĩnh" sai 6/6, "Nhu" đúng 4/6;
 * - model chính (combo): "Tĩnh" đúng 2/6 (còn lại "Tỉnh"), "Nhu" đúng 4/6;
 * - phóng to cả ảnh không đỡ; dặn model chính "đối chiếu bản mô tả với ảnh" thì nó vẫn chép trơn chữ
 *   sai 5/5 - nó không biết mình sai ở đâu.
 * Hai model mù ở CHỖ KHÁC NHAU, nên so hai bản thì chỗ đáng ngờ hiện ra chắc chắn và người dùng được báo
 * kiểm đúng chữ đó. Chỉ chạy khi được nhờ chép (gọi theo yêu cầu) nên ảnh thường không tốn thêm lời gọi.
 *
 * Chữ trong ảnh là nội dung của người gửi ảnh -> bọc nonce như mọi nội dung ngoài.
 */

/** Lời dặn chép: cùng một khuôn cho cả hai model để bản ra so được với nhau */
export const LOI_DAN_CHEP_CHU =
  "Chép lại NGUYÊN VĂN mọi chữ và số nhìn thấy trong ảnh, đúng từng ký tự như in: giữ đúng dấu thanh, hoa thường, " +
  "chữ viết tắt. TUYỆT ĐỐI không sửa chính tả, không đổi một tên người, pháp danh, tên nhóm, địa danh sang chữ quen hơn, " +
  "kể cả khi trông như lỗi. Mỗi dòng chữ trong ảnh một dòng; bảng thì mỗi hàng một dòng, các ô cách nhau ' | ', giữ cả hàng " +
  "tiêu đề và ô trống. Chỉ trả về phần chữ chép được - không mô tả, không giải thích, không markdown.";

const TRAN_TOKEN_CHEP = 4096;

export type NguoiDocAnh = VisionSidecarSettings;

export type PhuThuocChepChuAnh = {
  /** Các model đọc ảnh dùng được (tối đa 2 cái đầu được dùng) */
  nguoiDoc: () => Promise<NguoiDocAnh[]>;
  goi: SidecarCaller;
};

/**
 * Model phụ đọc ảnh (bắt buộc - tool chỉ bật khi có) + model chính nếu nó đọc được ảnh và đi qua endpoint
 * OpenAI-compatible (cùng đường gọi). Hai model trùng tên thì chỉ một - so một model với chính nó vô nghĩa.
 */
async function nguoiDocThat(): Promise<NguoiDocAnh[]> {
  const ds: NguoiDocAnh[] = [];
  const v = getVisionSettings();
  if (isSidecarConfigured(v)) ds.push(v.sidecar);
  const llm = getEffectiveLlmSettings();
  if (llm.provider === "openai-compatible" && llm.baseUrl && llm.apiKey && llm.model !== v.sidecar.model && (await modelReadsImages())) {
    ds.push({ baseUrl: llm.baseUrl, apiKey: llm.apiKey, model: llm.model });
  }
  return ds;
}

const phuThuocThat: PhuThuocChepChuAnh = { nguoiDoc: nguoiDocThat, goi: defaultCaller };

const NGUON = "chữ trong ảnh";

export function createChepChuAnhTool(ctx: ToolContext, deps: PhuThuocChepChuAnh = phuThuocThat) {
  return tool({
    description:
      "Chép NGUYÊN VĂN chữ và số trong một ảnh đã nhận (danh sách, bảng, thông báo, giấy tờ) để người dùng sao chép đi dùng. " +
      "Gọi khi người dùng nhờ chép, ghi ra, note, gõ lại, copy chữ trong ảnh - đừng tự chép từ mô tả ảnh. Hai model đọc độc lập " +
      "rồi máy so từng chữ; chỗ hai bản khác nhau ghi dạng 'A/B(?)'. Người dùng bấm Trả lời một ảnh thì anhSo=0.",
    inputSchema: z.object({
      anhSo: z.coerce
        .number()
        .int()
        .min(0)
        .max(RECENT_IMAGE_LIMIT)
        .optional()
        .describe("0 = ảnh của tin người dùng đang bấm Trả lời; 1 = ảnh mới nhất, 2 = ảnh trước đó..."),
    }),
    execute: async ({ anhSo }) => {
      try {
        const chon = chonAnhCuaLuot(ctx, anhSo);
        if (!chon.ok) return ketQuaLoi(chon.loi);
        const ds = (await deps.nguoiDoc()).slice(0, 2);
        if (ds.length === 0) return ketQuaLoi("Chưa cấu hình model đọc ảnh nên không chép được chữ trong ảnh. Nói thật với người dùng.");

        const kq = await Promise.allSettled(ds.map((d) => deps.goi(d, chon.image, LOI_DAN_CHEP_CHU, TRAN_TOKEN_CHEP)));
        // Bản bị cắt giữa chừng không dùng để so: thiếu đuôi sẽ thành hàng loạt "chỗ lệch" giả
        const ban = kq.flatMap((r) => (r.status === "fulfilled" && r.value.text && !r.value.truncated ? [r.value.text] : []));
        if (ban.length === 0) {
          return ketQuaLoi("Hệ thống đọc ảnh đang lỗi, chưa chép được. Nói thật với người dùng, đừng tự chép đoán từ mô tả ảnh.");
        }
        if (ban.length === 1) {
          return (
            "Chỉ MỘT model đọc được ảnh lần này nên không so được hai bản. Đưa lại nguyên văn, và nhắc người dùng kiểm kỹ tên riêng, số điện thoại trước khi dùng.\n" +
            wrapUntrustedContent(ban[0]!, NGUON)
          );
        }
        const so = soKhopHaiBanDoc(ban[0]!, ban[1]!);
        if (so.lechNhieu) {
          return (
            "Hai model đọc ảnh ra hai bản lệch nhau QUÁ NHIỀU (ảnh mờ, chữ viết tay hoặc quá dài). Đưa lại bản dưới, nói rõ là bản đọc chưa chắc và nhờ người dùng soát lại toàn bộ.\n" +
            wrapUntrustedContent(ban[0]!, NGUON)
          );
        }
        const dau =
          so.soChoLech === 0
            ? "Hai model đọc độc lập, khớp nhau từng chữ. Đưa lại nguyên văn, không trang trí."
            : `Hai model đọc độc lập, lệch nhau ${so.soChoLech} chỗ - ghi dạng "A/B(?)". ĐỪNG tự chọn một bên: giữ nguyên dạng "A/B(?)" trong bản đưa người dùng và cuối tin nhắc ngắn họ nhìn ảnh kiểm các chữ đó. Phần còn lại hai bản khớp nhau - đưa nguyên văn, không trang trí.`;
        return `${dau}\n${wrapUntrustedContent(so.chu, NGUON)}`;
      } catch {
        // Tool không ném ra agent loop - luật repo
        return ketQuaLoi("Chép chữ trong ảnh gặp lỗi bất ngờ. Nói thật với người dùng là chưa chép được, đừng đoán.");
      }
    },
  });
}
