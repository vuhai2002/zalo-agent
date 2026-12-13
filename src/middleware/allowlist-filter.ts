import type { AccountConfig } from "../config/account-store.js";
import type { ParsedMessage } from "../zalo/zalo-message-parser.js";

export type FilterDecision = {
  /** Bot có chạy agent + trả lời không */
  respond: boolean;
  /**
   * Không trả lời nhưng vẫn ghi vào history (passive listening): tin group
   * thiếu @mention, hoặc thread đang tắt bot. Lần tương tác sau agent sẽ
   * thấy được ngữ cảnh xung quanh thay vì chỉ các lần mention rời rạc.
   */
  record: boolean;
  reason: string;
};

const skip = (reason: string): FilterDecision => ({ respond: false, record: false, reason });
const recordOnly = (reason: string): FilterDecision => ({ respond: false, record: true, reason });

/**
 * Quyết định bot có trả lời tin nhắn này không - chạy TRƯỚC khi gọi LLM
 * để tin bị lọc không tốn token nào.
 *
 * @param botEnabledForThread trạng thái kill switch per thread (bảng threads),
 * caller đọc từ thread-store để module này thuần, test không cần DB.
 */
export function shouldRespond(
  account: AccountConfig,
  msg: ParsedMessage,
  botEnabledForThread = true,
): FilterDecision {
  if (msg.isSelf) {
    return skip("tin của chính bot");
  }

  // Ghim tin, kết bạn, cuộc gọi, bình chọn... không ai gõ ra: không trả lời, KHÔNG
  // ghi lịch sử (kể cả nhóm nghe thụ động) - ghi vào là lượt sau model vẫn đọc
  // "X đã ghim tin nhắn" như một câu người ta nói. Xem `zalo-system-notice.ts`.
  if (msg.thongBaoHeThong) {
    // Ngoại lệ: tạo/khóa bình chọn, thẻ nhắc hẹn của nhóm - ghi dòng có nhãn để lượt sau
    // biết câu hỏi bình chọn / giờ hẹn, nhưng KHÔNG BAO GIỜ trả lời (kể cả khi được @).
    // Trong nhóm thì theo đúng cấu hình ghi tin của nhóm: tắt trả lời nhóm, hoặc bắt @ mà
    // tắt nghe thụ động, là nhóm đó không ghi gì - thông báo cũng không.
    // Allowlist áp như tin thường: chỗ nào tin thường của người này bị bỏ thì thông báo của họ
    // cũng bỏ - trừ nhóm nghe thụ động, nơi tin thường của người ngoài allowlist vốn vẫn được ghi.
    // Trong nhóm: đi đúng đường của một tin thường KHÔNG @ - nhóm bắt @ thì chỉ ghi khi bật nghe
    // thụ động, nhóm không bắt @ thì xét allowlist.
    const quaAllowlist = account.allowlist.mode !== "list" || account.allowlist.userIds.includes(msg.senderId);
    const duocGhi = msg.isGroup
      ? account.respondToGroups && (account.groupRequireMention ? account.groupPassiveListen : quaAllowlist)
      : quaAllowlist;
    if (msg.thongBaoGhiLichSu && duocGhi) {
      return recordOnly("thông báo Zalo đáng giữ (bình chọn, giờ hẹn) - chỉ ghi history");
    }
    return skip("thông báo hệ thống của Zalo");
  }

  // Tin chỉ có tệp đính kèm (không chữ) vẫn là nội dung xử lý được
  if (!msg.text.trim() && msg.images.length === 0 && (msg.files ?? []).length === 0) {
    return skip("không có nội dung xử lý được (sticker/voice/...)");
  }

  if (msg.isGroup) {
    if (!account.respondToGroups) {
      return skip("account tắt trả lời group");
    }
    if (account.groupRequireMention && !msg.mentionsMe) {
      return account.groupPassiveListen
        ? recordOnly("group không @mention - chỉ ghi history")
        : skip("group yêu cầu @mention bot");
    }
  }

  if (account.allowlist.mode === "list" && !account.allowlist.userIds.includes(msg.senderId)) {
    return skip(`sender ${msg.senderId} ngoài allowlist`);
  }

  // Check kill switch SAU allowlist: người ngoài allowlist không được ghi history
  // dù thread tắt bot
  if (!botEnabledForThread) {
    return recordOnly("thread đang tắt bot - chỉ ghi history");
  }

  return { respond: true, record: true, reason: "ok" };
}
