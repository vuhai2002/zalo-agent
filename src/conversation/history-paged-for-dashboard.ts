import { db } from "./database.js";
import { parseImages } from "./history-store.js";
import { hienThiTuJson } from "./hien-thi-json.js";
import { trichDanTuJson } from "./trich-dan-json.js";
import { kieuChuTuJson, type KieuChu } from "../zalo/kieu-chu-zalo.js";
import type { HienThiTin } from "../zalo/hien-thi-tin-den.js";
import { tachTheDinhKemCuoiTin } from "../zalo/tach-the-dinh-kem-cuoi-tin.js";
import { tacGiaChuaXacMinh, type TinCayTacGia } from "../agent/reply-quote-line.js";
import { senderTrustFrom } from "../agent/history-to-model-messages.js";

/**
 * Đọc tin nhắn phân trang cho trang Sessions của dashboard - tách khỏi `history-store.ts` (đường đọc
 * của AGENT) vì hai bên cần hai thứ khác nhau: model đọc chữ + thẻ, còn dashboard dựng tin như Zalo
 * nên cần cả định dạng, tin được trả lời và dữ liệu hiển thị (ảnh, thẻ tệp, video, link, danh thiếp).
 */

export type TinChoDashboard = {
  id: number;
  role: "user" | "assistant";
  senderName?: string;
  /** Gộp album theo NGƯỜI GỬI (id), không theo tên - hai người trùng tên hiển thị không được dính lưới */
  senderId?: string;
  content: string;
  /**
   * Chữ để HIỂN THỊ khi tin có dữ liệu hiển thị: `content` đã bóc các thẻ đính kèm mà thẻ thật đã vẽ
   * (xem `tach-the-dinh-kem-cuoi-tin.ts`). Không có = hiện `content`.
   */
  chuHienThi?: string;
  /** Tin thoại: lời máy chép (lời chính người gửi nói) */
  loiChepThoai?: string;
  /** Tin thoại bot chưa nghe được: lý do */
  thoaiChuaNghe?: string;
  createdAt: string;
  /** Đường dẫn ảnh đã lưu trong data/media (tương đối DATA_DIR) - tin cũ chưa có `hienThi` dùng để đếm ảnh */
  images?: string[];
  /** Định dạng chữ (màu, đậm, cỡ, danh sách) trên đúng `content` */
  dinhDang?: KieuChu[];
  /** Tin trả lời: tin gốc (chỉ các trường để vẽ ô trích dẫn) */
  trichDan?: { ten: string; chu: string; laBot: boolean; chuaXacMinh?: boolean };
  hienThi?: HienThiTin;
  /** Tin tới lúc hệ thống bot gián đoạn (lấy bù) */
  denTre?: boolean;
};

const pagedStmt = db.prepare(
  `SELECT id, role, sender_name, sender_id, content, images, created_at, dinh_dang, trich_dan, hien_thi, den_tre FROM messages
   WHERE account_id = ? AND thread_id = ? AND id < ?
   ORDER BY id DESC LIMIT ?`,
);

type Row = {
  id: number;
  role: "user" | "assistant";
  sender_name: string | null;
  sender_id: string | null;
  content: string;
  images: string | null;
  created_at: string;
  dinh_dang: string | null;
  trich_dan: string | null;
  hien_thi: string | null;
  den_tre: number | null;
};

function sangTin(r: Row, trust: TinCayTacGia | undefined): TinChoDashboard {
  const dinhDang = kieuChuTuJson(r.dinh_dang, r.content.length);
  const t = trichDanTuJson(r.trich_dan);
  const hienThi = hienThiTuJson(r.hien_thi);
  const images = parseImages(r.images);
  const tach = hienThi
    ? tachTheDinhKemCuoiTin(r.content, {
        anh: Boolean(hienThi.anh?.length),
        soTep: hienThi.tep?.length ?? 0,
        video: Boolean(hienThi.video),
        thoai: Boolean(hienThi.thoai),
        danhThiep: Boolean(hienThi.danhThiep),
      })
    : undefined;
  return {
    id: r.id,
    role: r.role,
    ...(r.sender_name ? { senderName: r.sender_name } : {}),
    ...(r.sender_id ? { senderId: r.sender_id } : {}),
    content: r.content,
    ...(tach ? { chuHienThi: tach.chu } : {}),
    ...(tach?.loiChepThoai ? { loiChepThoai: tach.loiChepThoai } : {}),
    ...(tach?.thoaiChuaNghe ? { thoaiChuaNghe: tach.thoaiChuaNghe } : {}),
    createdAt: r.created_at,
    ...(images ? { images } : {}),
    ...(dinhDang ? { dinhDang } : {}),
    ...(t ? { trichDan: { ten: t.ten, chu: t.chu, laBot: t.laBot, ...(tacGiaChuaXacMinh(t, trust) ? { chuaXacMinh: true } : {}) } } : {}),
    ...(hienThi ? { hienThi } : {}),
    ...(r.den_tre === 1 ? { denTre: true } : {}),
  };
}

/**
 * Keyset theo id (ổn định khi có tin mới chen vào, không lệch trang như OFFSET).
 * `beforeId` bỏ trống = từ tin mới nhất. Trả theo thứ tự thời gian.
 */
export function listMessagesPaged(
  accountId: string,
  threadId: string,
  options: {
    limit?: number;
    beforeId?: number;
    /** Allowlist của account - nhãn "chưa xác minh" trên ô trích dẫn, đúng nhãn model thấy */
    allowlist?: { mode: "all" | "list"; userIds: string[] };
  } = {},
): TinChoDashboard[] {
  const trust = options.allowlist ? senderTrustFrom(options.allowlist) : undefined;
  const rows = pagedStmt.all(accountId, threadId, options.beforeId ?? Number.MAX_SAFE_INTEGER, options.limit ?? 50) as unknown as Row[];
  return rows.reverse().map((r) => sangTin(r, trust));
}
