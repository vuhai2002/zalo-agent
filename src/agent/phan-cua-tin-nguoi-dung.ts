import type { UserContent } from "ai";
import type { StoredMessage } from "../conversation/history-store.js";
import { dongTinNguoiDung, formatTimestamp, tenNguoiGuiAnToan } from "./user-message-line.js";
import { chuCoDinhDang } from "../zalo/dinh-dang-sang-cu-phap-bot.js";
import { NHAN_THONG_BAO_ZALO } from "../zalo/zalo-group-notice-history.js";
import { nhanViTriTrongChum, type ChumAnh } from "../zalo/chum-anh-zalo.js";
import type { LyDoAnhHong } from "../zalo/zalo-message-parser.js";
import { ganTheTraLoi } from "./reply-quote-line.js";
import type { TraAnhTinGoc, TrangThaiAnh } from "./ke-hoach-anh-cua-luot.js";

/**
 * Dựng nội dung MỘT tin của người dùng cho model: ảnh (của tin được trả lời rồi của chính tin) + dòng
 * `[dd/mm hh:mm] Tên: nội dung`. DÙNG CHUNG cho dòng lịch sử (`historyToModelMessages`) và tin của
 * lượt hiện tại (`agent-turn-content.ts`): cùng một tin phải ra cùng từng byte ở hai nơi để tiền tố
 * request trùng nhau và router trúng cache - kể cả phần ảnh (đo: nối thêm 85% trúng, lệch thì ~0).
 *
 * Mỗi ảnh đứng NGAY TRƯỚC dòng chữ của chính tin đó: bản cũ dồn mọi ảnh của cụm lên đầu, chữ xuống
 * dưới, nên "ảnh A, chép bảng này" + "ảnh B, ảnh này mấy người" phải đoán ghép.
 */

/** Đọc ảnh đã lưu từ đĩa - inject được để test không cần filesystem */
export type StoredImageLoader = (relPath: string) => { base64: string; mediaType: string } | null;

/**
 * Nhãn gắn trước tin của người KHÔNG có trong allowlist. Persona giải thích nhãn
 * này nghĩa là gì; ở đây chỉ lo gắn cho đúng chỗ.
 */
export const UNVERIFIED_TAG = "[chưa xác minh]";

export type SenderTrust = {
  isUnverified: (senderId?: string) => boolean;
  /** Chế độ danh sách: có phân biệt người lạ - dòng thông báo Zalo luôn mang nhãn */
  phanBietNguoiLa?: boolean;
};

/**
 * Dựng bộ kiểm tra từ cấu hình allowlist của account.
 *
 * Chế độ "all" trả về không-bao-giờ-đánh-dấu: chủ bot đã chủ động cho mọi người
 * nhắn, gắn nhãn lên tất cả thì nhãn mất hết ý nghĩa và chỉ tổ tốn token. Chỉ
 * chế độ "list" mới có khái niệm người-ngoài-danh-sách.
 */
export function senderTrustFrom(allowlist: { mode: "all" | "list"; userIds: string[] }): SenderTrust {
  if (allowlist.mode !== "list") return { isUnverified: () => false };
  const trong = new Set(allowlist.userIds);
  // Tin cũ lưu trước khi có cột sender_id không có id - không đoán bừa là người
  // lạ, vì gắn nhãn sai lên chính chủ bot còn tai hại hơn là bỏ sót
  return { isUnverified: (senderId?: string) => senderId !== undefined && !trong.has(senderId), phanBietNguoiLa: true };
}


/** Một dòng cần dựng: dòng lịch sử, hoặc tin của lượt hiện tại kèm lý do các ảnh không lưu được */
export type DongCanDung = StoredMessage & { anhHong?: LyDoAnhHong[] };

const LY_DO_ANH_HONG: Record<LyDoAnhHong, string> = {
  "qua-nang": "tệp quá nặng, vượt trần tải ảnh dạng tệp",
  "qua-lon": "ảnh quá lớn (quá nhiều điểm ảnh) để giải mã",
  "dinh-dang-chua-ho-tro": "định dạng ảnh chưa hỗ trợ (vd tif)",
  "khong-phai-anh": "tệp gửi kèm không phải ảnh",
  "tai-hong": "tải ảnh từ Zalo không được",
  "khong-doc-duoc": "ảnh hỏng hoặc không giải mã được",
};

/** Nhãn vị trí trong chùm, mã chùm rút gọn để phân biệt hai chùm gửi liền nhau */
function nhanChum(c: ChumAnh | undefined): string {
  // Mã chùm do client người gửi tự khai: chỉ giữ chữ/số để không chen được dấu đóng ngoặc hay ký tự ẩn
  return c ? ` (ảnh ${nhanViTriTrongChum(c)} của chùm #${c.id.replace(/[^A-Za-z0-9]/g, "").slice(-4)})` : "";
}

export function phanCuaTinNguoiDung(
  message: DongCanDung,
  o: {
    timeZone: string;
    senderTrust?: SenderTrust;
    loadImage: StoredImageLoader;
    trangThai: (relPath: string) => TrangThaiAnh;
    anhTinGoc?: TraAnhTinGoc;
    /** Tin của lượt hiện tại: nói rõ ảnh nào chưa xem được và vì sao (lịch sử thì thẻ trơn là đủ) */
    laLuotHienTai?: boolean;
    /**
     * Ảnh đã kèm pixel trong CÙNG request: ảnh của tin được trả lời còn trong cửa sổ lịch sử thì chỉ
     * trỏ về dòng tin gốc, không gửi hai lần (gửi hai lần là trả tiền hai lần mà ngân sách chỉ tính một).
     */
    daKem?: Set<string>;
    /**
     * Gom ghi chú CHỈ-CÓ-Ở-LƯỢT-NÀY (ảnh vượt ngân sách, ảnh hỏng, ảnh tin trả lời hết hạn) về đuôi lượt
     * thay vì chèn giữa khối: chèn giữa là lệch tiền tố cache từ đúng tin đó (lượt sau dòng này là lịch
     * sử, không còn ghi chú). Không truyền (tin chen) thì ghi ngay trong tin.
     */
    ghiChuCuoi?: string[];
  },
): UserContent {
  // Kèm thời gian gửi để model biết khoảng cách giữa các đoạn hội thoại (người quay lại sau 3 ngày
  // không bị nối chuyện như vừa nhắn xong).
  //
  // Người ngoài allowlist vẫn được ghi vào lịch sử (nhánh recordOnly và groupPassiveListen) rồi phát
  // lại cho model ở lượt sau. Không đánh dấu thì chữ họ viết nằm trong lịch sử y hệt chữ của chủ bot -
  // một tin soạn khéo trong nhóm là đủ để thử điều khiển model ở lượt sau.
  const text = dongTinNguoiDung({
    createdAt: message.createdAt,
    timeZone: o.timeZone,
    senderName: message.senderName,
    // Dòng thông báo Zalo (bình chọn, thẻ hẹn) luôn mang nhãn: chữ trong đó không chắc của
    // người đứng tên dòng (`zalo-group-notice-history.ts`)
    nhanChuaXacMinh:
      o.senderTrust?.isUnverified(message.senderId) ||
      (o.senderTrust?.phanBietNguoiLa && message.content.startsWith(NHAN_THONG_BAO_ZALO))
        ? UNVERIFIED_TAG
        : undefined,
    denTre: message.denTre,
    // Tin trả lời: thẻ tin gốc đứng đầu, y hệt dòng của lượt lúc tin này mới tới
    noiDung: ganTheTraLoi(chuCoDinhDang(message.content, message.dinhDang) + nhanChum(message.chumAnh), message.trichDan, o.timeZone, o.senderTrust),
  });

  const parts: Exclude<UserContent, string> = [];
  const ghiChu: string[] = [];
  const anhGoc = message.trichDan && o.anhTinGoc ? o.anhTinGoc(message.trichDan) : [];
  const dinhKem = (duongDan: string): "pixel" | "da-kem" | "khong" => {
    if (o.trangThai(duongDan) !== "pixel") return "khong";
    if (o.daKem?.has(duongDan)) return "da-kem";
    const anh = o.loadImage(duongDan);
    if (!anh) return "khong";
    // Part "file" thay cho "image" - kiểu cũ bị AI SDK v7 deprecated
    parts.push({ type: "file", data: anh.base64, mediaType: anh.mediaType });
    o.daKem?.add(duongDan);
    return "pixel";
  };

  if (anhGoc.length > 0) {
    const dau = parts.length;
    parts.push({ type: "text", text: "(ảnh của tin đang được trả lời ở dòng dưới)" });
    const kq = anhGoc.map(dinhKem);
    if (!kq.includes("pixel")) {
      parts.length = dau;
      if (kq.includes("da-kem")) parts.push({ type: "text", text: "(ảnh của tin đang được trả lời đã kèm ở dòng tin gốc phía trên)" });
      else if (o.trangThai(anhGoc[0]!) === "het-han") ghiChu.push("ảnh của tin được trả lời đã quá hạn lưu, không xem lại được");
      else if (o.trangThai(anhGoc[0]!) === "vuot-luot") ghiChu.push("ảnh của tin được trả lời chưa xem được: lượt có quá nhiều ảnh");
    }
  }

  let vuotLuot = 0;
  for (const duongDan of message.images ?? []) {
    if (dinhKem(duongDan) === "khong" && o.trangThai(duongDan) === "vuot-luot") vuotLuot++;
  }
  if (vuotLuot > 0) ghiChu.push(`${vuotLuot} ảnh chưa xem được: lượt có quá nhiều ảnh`);
  for (const lyDo of message.anhHong ?? []) ghiChu.push(`một ảnh không xem được: ${LY_DO_ANH_HONG[lyDo]}`);

  if (o.laLuotHienTai && ghiChu.length > 0) {
    if (o.ghiChuCuoi) {
      const moc = message.createdAt ? `${formatTimestamp(message.createdAt, o.timeZone)} ` : "";
      const ten = JSON.stringify(tenNguoiGuiAnToan(message.senderName ?? "") || "Người dùng");
      o.ghiChuCuoi.push(`- tin ${moc}của ${ten}${nhanChum(message.chumAnh)}: ${ghiChu.join("; ")}`);
    } else parts.push(...ghiChu.map((g) => ({ type: "text" as const, text: `(${g})` })));
  }

  if (parts.length === 0) return text;
  parts.push({ type: "text", text });
  return parts;
}
