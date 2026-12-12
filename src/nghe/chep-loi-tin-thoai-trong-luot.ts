import { describeForHistory, type ParsedMessage } from "../zalo/zalo-message-parser.js";
import { lyDoNgan } from "./cau-loi-nghe.js";
import type { KetQuaLoiThoai } from "./lay-loi-thoai-tep.js";

/**
 * Chép lời các tin nhắn thoại của một batch TRƯỚC khi dựng nội dung cho model
 * (gọi ở đầu lượt và với tin chen). Kết quả gắn lên chính `IncomingFile`
 * (`loiChep`) nên dòng của lượt này và dòng lịch sử (viết lại ngay tại đây)
 * render y hệt nhau - cùng nếp `ghiChuTep`.
 *
 * Lời chép là lời CHÍNH người gửi nói: vào dòng tin như chữ họ gõ, không bọc
 * nonce (khác bản chép video/ghi âm qua tool). Hỏng thì thẻ nói rõ bot chưa
 * nghe được và vì sao - model trả lời thật thay vì đoán nội dung.
 *
 * Không bao giờ ném: một tin thoại hỏng không được giết cả lượt.
 *
 * Có NGÂN SÁCH thời gian chung cho cả batch (`hanMs`): bước này chạy TRƯỚC lượt
 * agent nên nằm ngoài trần thời gian của lượt mà vẫn giữ khóa thread - router
 * chậm (503 chờ thử lại, 60 giây mỗi lời gọi) không được treo cả hội thoại.
 * Hết giờ thì tin còn lại mang thẻ "đang chậm"; model gọi tool sau nếu cần.
 */

export type PhuThuocChepThoaiTrongLuot = {
  /** Tool `nghe_noi_dung` còn bật cho agent + account - tắt nó là tắt luôn việc tự nghe tin thoại */
  duocNghe: () => boolean;
  layLoi: (tepId: number, nguoiGuiKey: string, signal: AbortSignal) => Promise<KetQuaLoiThoai>;
  /** Ngân sách thời gian cho cả batch */
  hanMs: () => number;
  capNhatLichSu: (messageId: number, content: string) => void;
};

export async function chepLoiTinThoaiTrongLuot(
  accountId: string,
  batch: ParsedMessage[],
  deps: PhuThuocChepThoaiTrongLuot,
): Promise<void> {
  if (!batch.some((m) => (m.files ?? []).some((f) => f.loai === "thoai" && !f.loiChep))) return;
  const signal = AbortSignal.timeout(deps.hanMs());
  for (const msg of batch) {
    const files = msg.files ?? [];
    let doi = false;
    for (let i = 0; i < files.length; i++) {
      const f = files[i]!;
      if (f.loai !== "thoai" || f.loiChep) continue;
      doi = true;
      const tepId = msg.tepIds?.[i];
      if (!deps.duocNghe()) {
        f.loiChep = { ok: false, lyDo: "tính năng nghe tin thoại đang tắt" };
      } else if (tepId === undefined) {
        f.loiChep = { ok: false, lyDo: "lỗi lưu tin thoại" };
      } else if (signal.aborted) {
        f.loiChep = { ok: false, lyDo: lyDoNgan("het-gio") };
      } else {
        try {
          const kq = await deps.layLoi(tepId, `${accountId}:${msg.senderId}`, signal);
          f.loiChep = kq.ok ? { ok: true, chu: kq.chu, giay: kq.tongGiay } : { ok: false, lyDo: lyDoNgan(kq.ma) };
        } catch {
          f.loiChep = { ok: false, lyDo: "máy chép lời đang lỗi" };
        }
      }
    }
    if (doi && msg.historyRowId !== undefined) {
      try {
        deps.capNhatLichSu(msg.historyRowId, describeForHistory(msg));
      } catch {
        // Lịch sử giữ thẻ cũ: lượt này vẫn có lời, chỉ lượt sau thiếu - không đáng giết lượt
      }
    }
  }
}
