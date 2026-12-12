import { mocGio } from "../nghe/moc-gio.js";
import { coKhaiCua, docParams } from "./zalo-content-params.js";
import type { IncomingFile } from "./zalo-message-parser.js";

/**
 * Tin nhắn thoại và video gửi trong chat -> "tệp để nghe" (`IncomingFile` có
 * `loai`). Trước đây parser không nhận hai loại này nên chúng ra `text` rỗng và
 * bộ lọc bỏ lặng ("không có nội dung xử lý được") - đếm trên prod: 241 tin.
 *
 * Hình dạng payload đối chiếu với kho lưu trữ tin Zalo thật: `chat.voice` /
 * `chat.video.msg` mang link ở `content.href` (đôi khi `content.url`); video có
 * `content.params` (chuỗi JSON) với `duration` tính bằng MILI GIÂY. Mọi trường
 * do client người gửi tự khai: thời lượng khai chỉ để HIỂN THỊ, trần thật đo
 * trên byte (`src/nghe/`). URL tin thoại đuôi `.amr` vẫn chở AAC - nhận diện
 * định dạng bằng byte, không theo đuôi.
 */

export type LoaiTepNghe = "thoai" | "video" | "tep-nghe";

/** Kết quả chép lời tin thoại trong lượt - gắn lên chính `IncomingFile` để dòng lượt và dòng lịch sử render giống nhau */
export type LoiChepTinThoai = { ok: true; chu: string; giay: number | null } | { ok: false; lyDo: string };

/** Đuôi tệp âm thanh/video gửi dạng TỆP (share.file) - đi đường nghe, không đi `doc_file` */
export const DUOI_NGHE = new Set([
  "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "amr", "wma",
  "mp4", "m4v", "mov", "3gp", "webm", "mkv", "avi",
]);

const LOAI_THEO_MSG_TYPE: Record<string, Exclude<LoaiTepNghe, "tep-nghe">> = {
  "chat.voice": "thoai",
  "chat.video.msg": "video",
  "chat.video": "video",
};

function soDuong(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** `null` = không phải tin thoại/video, hoặc không có link */
export function docTepThoaiVideo(msgType: string, content: unknown): IncomingFile | null {
  const loai = LOAI_THEO_MSG_TYPE[msgType];
  if (!loai || !content || typeof content !== "object") return null;
  const c = content as Record<string, unknown>;
  const href = typeof c.href === "string" && c.href ? c.href : typeof c.url === "string" ? c.url : "";
  if (!/^https?:\/\//i.test(href)) return null;
  const params = docParams(c.params);
  const thoiLuongKhaiMs = soDuong(params.duration);
  return {
    href,
    ten: loai === "thoai" ? "tin-nhan-thoai.aac" : "video.mp4",
    duoiKhai: loai === "thoai" ? "aac" : "mp4",
    coKhai: coKhaiCua(params.fileSize),
    loai,
    ...(thoiLuongKhaiMs !== null && thoiLuongKhaiMs < 86_400_000 ? { thoiLuongKhaiMs } : {}),
  };
}

/**
 * Thẻ của MỘT tệp trong dòng tin. Tin thoại đã chép lời thì lời chép đi LIỀN
 * sau thẻ, như chữ người đó gõ: đó là lời CHÍNH người gửi nói, cùng mức tin cậy
 * với tin họ gõ (khác bản chép video/ghi âm của người khác - cái đó chỉ vào
 * qua tool, bọc nonce). Lý do hỏng là chữ do máy chủ dựng.
 */
export function ghiChuMotTep(f: IncomingFile): string {
  if (f.loai === "video") {
    return ` [video gửi kèm${f.thoiLuongKhaiMs ? `, dài ${mocGio(f.thoiLuongKhaiMs / 1000)}` : ""}]`;
  }
  if (f.loai === "thoai") {
    const c = f.loiChep;
    if (!c) return " [tin nhắn thoại]";
    if (!c.ok) return ` [tin nhắn thoại - bot chưa nghe được: ${c.lyDo}]`;
    const dai = c.giay !== null ? ` ${mocGio(c.giay)}` : "";
    return ` [tin nhắn thoại${dai}, máy chép lời] ${c.chu.trim() || "(không nghe thấy lời nói)"}`;
  }
  // Thẻ RIÊNG cho tệp âm thanh/video: "[tệp đính kèm]" là tín hiệu của luật
  // persona "gọi doc_file", mà doc_file không thấy tệp này - nó sẽ đọc nhầm
  // tài liệu mới nhất rồi tóm tắt như thể đó là bản ghi âm
  if (f.loai === "tep-nghe") return ` [tệp âm thanh/video ${JSON.stringify(f.ten)}]`;
  return ` [tệp đính kèm ${JSON.stringify(f.ten)}]`;
}
