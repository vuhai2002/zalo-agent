import { ThreadType } from "zca-js";
import { pickImageVariant, type ImageQuality } from "./zalo-image-variant.js";
import { lamSachTenTep } from "../attachments/ten-tep-an-toan.js";
import { mocGuiCuaTinZalo } from "./zalo-message-timestamp.js";
import { coKhaiCua, docParams } from "./zalo-content-params.js";
import { laThongBaoHeThong } from "./zalo-system-notice.js";
import { dongThongBaoNhom } from "./zalo-group-notice-history.js";
import { chuTinLink } from "./zalo-shared-link.js";
import { theDanhThiep } from "./zalo-contact-card.js";
import { docKieuChuTinDen, type KieuChu } from "./kieu-chu-zalo.js";
import { docTrichDan, type TrichDan } from "./zalo-reply-quote-in.js";
import { docChumAnh, type ChumAnh } from "./chum-anh-zalo.js";
import {
  DUOI_NGHE,
  docTepThoaiVideo,
  ghiChuMotTep,
  type LoaiTepNghe,
  type LoiChepTinThoai,
} from "./zalo-media-attachment.js";

export type IncomingImage = {
  url: string;
  /** Đường dẫn file đã lưu trong data/media (tương đối với DATA_DIR) - có sau khi persist */
  localPath?: string;
  /**
   * Ảnh gửi DẠNG TỆP (`share.file`, cho khỏi bể nét): tệp gốc, có thể rất lớn (archive: p90 12,3 MB,
   * max 389 MB) nên tải theo trần riêng rồi thu nhỏ. `coKhai` = cỡ byte client người gửi tự khai, chỉ để báo.
   */
  laTep?: boolean;
  coKhai?: number | null;
  /** Đuôi tệp client khai (ảnh dạng tệp) - chỉ để chặn sớm định dạng biết chắc không đọc được (tif) */
  duoiKhai?: string;
  /** Link do máy chủ Zalo đặt (kênh bot), không do client người gửi khai - xem `taiAnhCoTran` */
  tuMayChuZalo?: boolean;
  /** Lưu không được: lý do để dòng tin nói rõ thay vì ảnh mất âm thầm (gắn ở `persistBatchImages`) */
  loi?: LyDoAnhHong;
};

/**
 * Vì sao một ảnh không lưu được. Tách loại để bot nói ĐÚNG bệnh: "quá nặng" thì người vận hành nâng
 * trần được, "định dạng" thì người gửi đổi cách gửi, "tải hỏng" thì gửi lại.
 */
export type LyDoAnhHong = "qua-nang" | "qua-lon" | "dinh-dang-chua-ho-tro" | "khong-phai-anh" | "tai-hong" | "khong-doc-duoc";

/**
 * Tệp đính kèm của tin `share.file`. `href`/`duoiKhai`/`coKhai` do client NGƯỜI
 * GỬI tự khai (zca-js `sendMessage.ts`) - coi như dữ liệu không tin được: trần
 * byte đếm trên byte thật, loại tệp nhận bằng byte thật.
 */
export type IncomingFile = {
  href: string;
  ten: string;
  duoiKhai: string;
  coKhai: number | null;
  /** Có = thứ để NGHE (tin thoại, video, tệp âm thanh) - xem `zalo-media-attachment.ts` */
  loai?: LoaiTepNghe;
  /** Video: thời lượng client người gửi tự khai, chỉ để hiển thị */
  thoiLuongKhaiMs?: number;
  /** Tin thoại: kết quả chép lời trong lượt (gắn ở `chep-loi-tin-thoai-trong-luot.ts`) */
  loiChep?: LoiChepTinThoai;
};

export type ParsedMessage = {
  accountId: string;
  threadId: string;
  threadType: ThreadType;
  isGroup: boolean;
  senderId: string;
  senderName: string;
  text: string;
  images: IncomingImage[];
  /**
   * Tệp đính kèm (`share.file`). TÙY CHỌN để hàng trăm fixture `ParsedMessage`
   * trong test cũ không phải sửa; `parseIncomingMessage` LUÔN gán (rỗng khi
   * không có), chỗ đọc dùng `msg.files ?? []`.
   */
  files?: IncomingFile[];
  /** Tin này là một tấm của chùm ảnh (xem `chum-anh-zalo.ts`) - bộ gộp tin đợi đủ chùm mới chốt */
  chumAnh?: ChumAnh;
  msgId: string;
  cliMsgId: string;
  isSelf: boolean;
  mentionsMe: boolean;
  /**
   * ISO UTC - giờ NGƯỜI TA GỬI, đọc từ `data.ts` (xem `zalo-message-timestamp.ts`).
   *
   * Đây là mốc giờ DUY NHẤT của tin này: nó vừa được ghi vào `created_at` lúc
   * lưu history, vừa là nhãn `[dd/mm hh:mm]` mà model đọc. Một nguồn nên hai
   * chỗ không thể lệch nhau - trước đây `created_at` là giờ KẾT THÚC lượt nên
   * lượt dài làm nhãn lệch mấy phút so với lúc bấm gửi.
   */
  sentAt: string;
  /**
   * Tin tới từ hàng chờ LẤY BÙ của Zalo (cmd 510/511) chứ không phải tin trực
   * tiếp - tin người ta gửi lúc bot không nghe. Lượt có tin này mà trễ quá ngưỡng
   * thì mở đầu bằng một câu xin lỗi vì trả lời muộn. Xem `src/zalo/offline-replay/`.
   */
  layBu?: true;
  /**
   * Tin lấy bù trễ từ ngưỡng xin lỗi (`LAY_BU_NGUONG_XIN_LOI_PHUT`): dòng của nó
   * (lịch sử + lượt hiện tại) mang nhãn "hệ thống gián đoạn". Chốt MỘT lần lúc
   * nhận, tách khỏi `layBu`: chớp mạng vài phút thì không kể chuyện gián đoạn, và
   * `layBu` còn bị gỡ khi người đó nhắn lại (không xin lỗi) trong khi dòng lịch sử
   * đã ghi cờ - hai nơi đọc hai trường khác nhau là lệch nhau.
   */
  denTre?: true;
  /**
   * id dòng trong bảng `messages`, đóng dấu bởi `ghiTinDenVaoHistory` ngay lúc
   * nhận tin. Chưa ghi thì chưa có.
   *
   * Lượt agent dùng nó để LỌC chính tin của mình ra khỏi phần lịch sử: từ khi
   * tin được ghi lúc nhận (thay vì cuối lượt), lúc lượt đọc lịch sử thì tin của
   * nó đã nằm sẵn trong đó - không lọc là model thấy lặp hai lần.
   */
  historyRowId?: number;
  /**
   * id các dòng `tep_dinh_kem` của tin này, đóng dấu cùng lúc với
   * `historyRowId` - router dùng để tải sớm khi tin gọi bot.
   */
  tepIds?: number[];
  /**
   * Thông báo hệ thống của Zalo (ghim tin, kết bạn, cuộc gọi, bình chọn...) - không ai
   * gõ ra, bot không được trả lời và không ghi lịch sử (trừ loại có `thongBaoGhiLichSu`).
   * Xem `zalo-system-notice.ts`.
   */
  thongBaoHeThong?: true;
  /**
   * Thông báo hệ thống ĐÁNG GIỮ (tạo/khóa bình chọn, thẻ nhắc hẹn của nhóm): `text` là dòng
   * có nhãn để ghi lịch sử, vẫn KHÔNG trả lời. Xem `zalo-group-notice-history.ts`.
   */
  thongBaoGhiLichSu?: true;
  /**
   * Định dạng của tin rtf (màu, đậm, tiêu đề, danh sách) trên đúng `text`. Có mặt khi
   * thật sự có. Xem `kieu-chu-zalo.ts`.
   */
  dinhDang?: KieuChu[];
  /**
   * Tin này TRẢ LỜI một tin khác (người dùng bấm "Trả lời"): tin gốc là gì, ai viết. Lưu cột riêng
   * `messages.trich_dan`, hiện cho model bằng thẻ `theTraLoi` - xem `zalo-reply-quote-in.ts`.
   */
  trichDan?: TrichDan;
  /** data gốc của zca-js - dùng cho quote khi trả lời */
  rawData: Record<string, unknown>;
};

/**
 * Nội dung ghi vào history cho 1 tin đến. Ảnh không vào được cột text nên để
 * lại dấu vết đếm được; tin chỉ có ảnh vẫn phải có chữ, nếu không lượt sau
 * model đọc history thấy một dòng trống không hiểu chuyện gì đã xảy ra.
 */
export function describeForHistory(msg: ParsedMessage): string {
  const imageNote = msg.images.length > 0 ? ` [gửi kèm ${msg.images.length} ảnh]` : "";
  return `${msg.text}${imageNote}${ghiChuTep(msg)}`.trim() || "[ảnh]";
}

/**
 * Thẻ tệp đính kèm ghép vào dòng tin - DÙNG CHUNG cho dòng lịch sử và dòng của
 * lượt hiện tại để cùng một tin render y hệt ở cả hai nơi. Tên tệp (của người
 * lạ) đã làm sạch và nằm trong ngoặc kép JSON, bên trong chính dòng của người
 * gửi - không thành một nhãn đứng riêng kiểu bot viết.
 */
export function ghiChuTep(msg: Pick<ParsedMessage, "files">): string {
  return (msg.files ?? []).map(ghiChuMotTep).join("");
}

// heic/heif (iPhone gửi "ảnh gốc"), tif: vẫn đi đường ẢNH để bot nói đúng bệnh nếu không đọc được,
// thay vì rơi sang `doc_file` (đọc tài liệu, không đọc được ảnh)
const DUOI_ANH = new Set(["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "tif", "tiff"]);

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * @param imageQuality cỡ ảnh lấy từ payload Zalo - caller truyền
 * env.ZALO_IMAGE_QUALITY vào để module này thuần, test khỏi cần setupTestEnv
 * (cùng lý do với `botEnabledForThread` của allowlist-filter).
 */
export function parseIncomingMessage(
  accountId: string,
  selfId: string,
  message: any,
  imageQuality: ImageQuality = "normal",
  nhanLuc: Date = new Date(),
): ParsedMessage {
  const data = message?.data ?? {};
  const content = data.content;
  const msgType = String(data.msgType ?? "");

  let text = "";
  const images: IncomingImage[] = [];
  const files: IncomingFile[] = [];
  const tepNghe = docTepThoaiVideo(msgType, content);
  const danhThiep = theDanhThiep(msgType, content);
  const tinLink = chuTinLink(msgType, content);
  const laThongBao = laThongBaoHeThong(msgType, content);
  const dongThongBao = laThongBao ? dongThongBaoNhom(msgType, content) : null;

  if (dongThongBao) {
    // Bình chọn / giờ hẹn của nhóm: dòng có nhãn để GHI lịch sử (allowlist không cho trả lời).
    // Đứng TRƯỚC nhánh chuỗi: content dạng chuỗi JSON thì `dongThongBaoNhom` vẫn đọc được, mà
    // nhánh chuỗi sẽ ghi nguyên JSON thô, bỏ qua làm sạch và trần độ dài
    text = dongThongBao;
  } else if (typeof content === "string") {
    text = content;
  } else if (tinLink) {
    // Tin link: `title ?? description` của nhánh chung ra RỖNG khi title là "" - xem module
    text = tinLink;
  } else if (danhThiep) {
    // `title` của danh thiếp là TÊN người được giới thiệu, không phải chữ người gửi gõ
    text = danhThiep;
  } else if (msgType === "share.file" && content && typeof content === "object") {
    // CHỈ share.file - share.link cũng mang href nhưng là đường link, không phải tệp
    const c = content as Record<string, unknown>;
    const href = typeof c.href === "string" ? c.href : "";
    const tenGoc = String(c.title ?? "");
    const params = docParams(c.params);
    const duoiKhai = String(params.fileExt ?? /\.([A-Za-z0-9]{1,8})$/.exec(tenGoc)?.[1] ?? "").toLowerCase();
    text = String(c.description ?? "");
    if (href && DUOI_ANH.has(duoiKhai)) {
      // Ảnh gửi dạng tệp (cho khỏi bể nét) đi đường ảnh có sẵn
      images.push({ url: href, laTep: true, coKhai: coKhaiCua(params.fileSize), duoiKhai });
    } else if (href) {
      const tep: IncomingFile = { href, ten: lamSachTenTep(tenGoc), duoiKhai, coKhai: coKhaiCua(params.fileSize) };
      files.push(DUOI_NGHE.has(duoiKhai) ? { ...tep, loai: "tep-nghe" } : tep);
    }
  } else if (tepNghe) {
    // Tin thoại / video gửi trong chat: thành "tệp để nghe"; chú thích video (nếu có) là chữ
    files.push(tepNghe);
    const c = content as Record<string, unknown>;
    text = tepNghe.loai === "thoai" ? "" : String(c.title ?? c.description ?? "");
  } else if (content && typeof content === "object") {
    // Tin nhắn media: content là object có href/thumb + title (caption)
    text = String(content.title ?? content.description ?? "");
    // Zalo gửi kèm nhiều cỡ của cùng 1 ảnh. Lấy `hd` (bản to nhất) là tốn
    // token vô ích: ảnh HD 977x2128 ~2500 token mỗi lần vào context.
    const picked = msgType.includes("photo")
      ? pickImageVariant(content as Record<string, unknown>, imageQuality)
      : null;
    if (picked) {
      images.push({ url: picked.url });
    }
  }

  const dinhDang = docKieuChuTinDen(msgType, content, text);
  const chumAnh =
    (msgType === "chat.photo" || msgType === "chat.video.msg") && content && typeof content === "object"
      ? docChumAnh(docParams((content as Record<string, unknown>).params))
      : undefined;

  const trichDan = docTrichDan(data, selfId, nhanLuc.getTime());

  const mentions = Array.isArray(data.mentions) ? data.mentions : [];
  const mentionsMe = mentions.some((m: any) => String(m?.uid) === selfId);

  return {
    accountId,
    threadId: String(message?.threadId ?? ""),
    threadType: message?.type ?? ThreadType.User,
    isGroup: message?.type === ThreadType.Group,
    senderId: String(data.uidFrom ?? ""),
    senderName: String(data.dName ?? "Người dùng"),
    text,
    images,
    files,
    msgId: String(data.msgId ?? ""),
    cliMsgId: String(data.cliMsgId ?? ""),
    isSelf: Boolean(message?.isSelf),
    mentionsMe,
    sentAt: mocGuiCuaTinZalo(data.ts, nhanLuc),
    ...(laThongBao ? { thongBaoHeThong: true as const } : {}),
    ...(dongThongBao ? { thongBaoGhiLichSu: true as const } : {}),
    ...(dinhDang.length > 0 ? { dinhDang } : {}),
    ...(trichDan ? { trichDan } : {}),
    ...(chumAnh ? { chumAnh } : {}),
    rawData: data,
  };
}
