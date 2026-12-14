import type { ModelMessage } from "ai";
import type { StoredMessage } from "../conversation/history-store.js";
import { chuCoDinhDang } from "../zalo/dinh-dang-sang-cu-phap-bot.js";
import type { TraAnhTinGoc, TrangThaiAnh } from "./ke-hoach-anh-cua-luot.js";
import { phanCuaTinNguoiDung, type SenderTrust, type StoredImageLoader } from "./phan-cua-tin-nguoi-dung.js";

export type { StoredImageLoader } from "./phan-cua-tin-nguoi-dung.js";

/**
 * Tùy chọn ảnh khi dựng lịch sử. `keHoach` (từ `ke-hoach-anh-cua-luot.ts`, ngân sách theo token) quyết
 * định tấm nào có pixel; không truyền thì lùi về trần SỐ TẤM `imageLimit` từ mới về cũ như cũ.
 * `anhTinGoc`: tin trả lời một tin có ảnh thì gắn kèm ảnh của tin gốc.
 */
export type TuyChonAnhLichSu = {
  keHoach?: Map<string, TrangThaiAnh>;
  anhTinGoc?: TraAnhTinGoc;
  /** Ảnh đã kèm trong request (dùng chung với tin của lượt) - xem `phanCuaTinNguoiDung` */
  daKem?: Set<string>;
};

/**
 * Chia ngân sách ảnh từ tin mới nhất ngược lên: tin càng gần càng đáng được kèm
 * ảnh. Trả về map index tin -> số ảnh được lấy. Tách hàm để agent-loop biết
 * TRƯỚC những ảnh nào sắp vào context (cần mô tả trước khi build messages).
 */
export function planImageBudget(history: StoredMessage[], imageLimit: number): Map<number, number> {
  const imageBudgetByIndex = new Map<number, number>();
  let budget = imageLimit;
  for (let i = history.length - 1; i >= 0 && budget > 0; i--) {
    const message = history[i]!;
    const count = message.role === "user" ? (message.images?.length ?? 0) : 0;
    if (count === 0) continue;
    const take = Math.min(count, budget);
    imageBudgetByIndex.set(i, take);
    budget -= take;
  }
  return imageBudgetByIndex;
}

export { UNVERIFIED_TAG, senderTrustFrom, type SenderTrust } from "./phan-cua-tin-nguoi-dung.js";

/**
 * History -> ModelMessage, kèm lại pixel của các ảnh trong ngân sách để model xem lại được ảnh cũ
 * ("group trên ảnh tên gì?" sau khi gửi ảnh vài phút). Ảnh ngoài ngân sách (hoặc tệp đã dọn) chỉ còn
 * thẻ chữ sẵn có "[gửi kèm N ảnh]" - persona dặn thẻ trơn đó là ảnh cũ bạn không còn xem được.
 *
 * Mỗi dòng dựng qua `phanCuaTinNguoiDung` - CÙNG hàm dựng tin của lượt hiện tại (`agent-turn-content.ts`),
 * để một tin render y hệt nhau lúc nó mới tới và lúc nó đã thành lịch sử: tiền tố hai request trùng
 * từng byte thì router mới trúng cache (cả phần ảnh).
 */
export function historyToModelMessages(
  history: StoredMessage[],
  imageLimit: number,
  loadImage: StoredImageLoader,
  timeZone: string,
  anh?: TuyChonAnhLichSu,
  senderTrust?: SenderTrust,
): ModelMessage[] {
  const theoSoTam = anh?.keHoach ? undefined : planImageBudget(history, imageLimit);
  return history.map((message, index) => {
    if (message.role !== "user") {
      // Màu/đậm bot đã tô dựng lại thành đúng cú pháp nó viết - không có thì lượt sau
      // "thêm xanh lá, giữ nguyên màu gốc" là đoán mò (ca thật, phải ra lệnh 3 lần)
      return { role: "assistant", content: chuCoDinhDang(message.content, message.dinhDang) };
    }
    const lay = theoSoTam ? new Set((message.images ?? []).slice(0, theoSoTam.get(index) ?? 0)) : undefined;
    const trangThai = (p: string): TrangThaiAnh => (lay ? (lay.has(p) ? "pixel" : "ngoai-ngan-sach") : (anh!.keHoach!.get(p) ?? "ngoai-ngan-sach"));
    return { role: "user", content: phanCuaTinNguoiDung(message, { timeZone, senderTrust, loadImage, trangThai, anhTinGoc: anh?.anhTinGoc, daKem: anh?.daKem }) };
  });
}
