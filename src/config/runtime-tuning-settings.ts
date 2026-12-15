import { totalmem } from "node:os";

import { db } from "../conversation/database.js";
import { isValidTimezone } from "../shared/current-datetime.js";
import { uocTokenTuKyTu } from "../shared/ky-tu-moi-token.js";
import { env } from "./env.js";
import { TUNING_DEFS, type TuningKey } from "./tuning-definitions.js";
import { TRAN_TONG_CHUM } from "../zalo/chum-anh-zalo.js";

/**
 * Giá trị hiệu lực của các tham số chỉnh được: DB (nhập từ dashboard) đè lên
 * `.env`. Chưa đặt trên dashboard thì rơi về env, nên hành vi mặc định không đổi
 * và file `.env` cũ vẫn còn tác dụng.
 *
 * ĐỌC LẠI MỖI LẦN GỌI, không cache: đó là cả mục đích của việc đưa lên web.
 * Cache ở đây là quay về đúng chỗ cũ - phải khởi động lại mới thấy thay đổi.
 * `runtime_settings` là bảng nhỏ đọc bằng câu lệnh đã chuẩn bị sẵn nên rẻ.
 *
 * Ràng buộc GIỮA các tham số nằm ở `validateTuning`, không nằm ở giao diện: đặt
 * trần lượt thấp hơn trần vẽ ảnh là giết ngang lượt vẽ hợp lệ, mà nhìn hai ô
 * nhập rời nhau thì không ai nhận ra.
 */

const PREFIX = "tuning_";

const getStmt = db.prepare("SELECT value FROM runtime_settings WHERE key = ?");
const setStmt = db.prepare(`
  INSERT INTO runtime_settings (key, value, updated_at)
  VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
`);
const delStmt = db.prepare("DELETE FROM runtime_settings WHERE key = ?");

function readRaw(key: TuningKey): string | undefined {
  return (getStmt.get(PREFIX + key) as { value: string } | undefined)?.value;
}

/** Giá trị đang hiệu lực. Giá trị hỏng trong DB bị bỏ qua thay vì làm chết bot. */
export function getTuning<K extends TuningKey>(key: K): (typeof env)[K] {
  const def = TUNING_DEFS[key]!;
  const raw = readRaw(key);
  const fallback = env[key];
  if (raw === undefined) return fallback;

  if (def.kind === "boolean") return (raw === "true") as (typeof env)[K];
  if (def.kind === "enum") {
    return (def.options.includes(raw) ? raw : fallback) as (typeof env)[K];
  }
  // Kiểm lại lúc ĐỌC chứ không chỉ lúc ghi. Một zone hỏng lọt vào DB (sửa tay,
  // hoặc bản cũ ghi trước khi có kiểm) mà cứ thế trả ra thì luxon rơi về UTC
  // âm thầm - lịch hẹn lệch 7 tiếng mà không ai thấy lỗi ở đâu.
  if (def.kind === "timezone") {
    return (isValidTimezone(raw) ? raw : fallback) as (typeof env)[K];
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < def.min || num > def.max) return fallback;
  return num as (typeof env)[K];
}

/**
 * Múi giờ đang hiệu lực. Có hàm riêng vì đây là tham số bị đọc ở nhiều chỗ
 * nhất (18 điểm gọi): để mỗi nơi tự `getTuning("BOT_TIMEZONE")` thì sớm muộn
 * có chỗ quên và tiếp tục đọc `env` - lúc đó dashboard đổi múi giờ mà một nửa
 * hệ thống vẫn chạy theo giờ cũ, kiểu lệch âm thầm rất khó truy.
 */
export function botTimeZone(): string {
  return getTuning("BOT_TIMEZONE");
}

export type TuningValue = number | boolean | string;

/**
 * Toàn bộ giá trị hiệu lực + cái nào đang lấy từ env (để giao diện nói rõ).
 *
 * `macDinh` = giá trị KHI KHÔNG CÓ dòng đè nào, tức `.env` nếu người deploy có
 * đặt, còn không thì `.default()` của schema. Trình duyệt cần nó để biết lúc
 * nào nên gửi `null` (xóa dòng đè) thay vì ghi một giá trị trùng y hệt mặc
 * định. Thiếu nó thì bật/tắt một công tắc rồi bật lại vẫn để lại dòng đè, và
 * giao diện báo "đã chỉnh" mãi dù giá trị không khác gì mặc định.
 */
export function listTuning(): {
  key: string;
  value: TuningValue;
  macDinh: TuningValue;
  fromEnv: boolean;
}[] {
  return Object.keys(TUNING_DEFS).map((key) => ({
    key,
    value: getTuning(key as TuningKey) as TuningValue,
    macDinh: env[key as TuningKey] as TuningValue,
    fromEnv: readRaw(key as TuningKey) === undefined,
  }));
}

/**
 * Ràng buộc GIỮA các tham số - thứ nhìn hai ô nhập rời nhau thì không ai nhận ra.
 *
 * Mỗi luật khai rõ nó liên quan tới những ô nào, và CHỈ áp khi người dùng đang
 * đổi một trong số đó. Nếu không: một cấu hình sẵn có đã lệch (đặt tay trong
 * `.env`, hoặc mình thêm luật mới sau này) sẽ chặn MỌI lần lưu, khóa cứng cả
 * trang Cấu hình và người dùng không còn đường nào sửa lại. Đã dính lúc test:
 * môi trường test hạ trần token xuống 2048 nên không lưu nổi ô nào khác.
 */
/**
 * RAM mỗi tiến trình yt-dlp, ĐO THẬT: 72,8 MB đỉnh, và con số này CỐ ĐỊNH chứ
 * không theo cỡ video (~73 MB là bản thân Python) - tải video 40 MB chỉ lên
 * 75,6 MB vì nó ghi thẳng ra luồng chứ không gom.
 */
const RAM_MOI_LUOT_YTDLP_MB = 75;

/**
 * RAM nền của tiến trình bot khi rảnh, ĐO trên prod 2026-12-15: 189 MB (container
 * 768 MB). Phần còn lại mới là chỗ cho video và tiến trình đọc tài liệu.
 */
const RAM_NEN_BOT_MB = 200;

/**
 * Mảnh đọc mạng/stdout (64 KB mỗi mảnh) đã chép vào vùng cấp sẵn nhưng chờ GC
 * thu. Khoản này CỐ ĐỊNH chứ không theo cỡ video (V8 thu khi bộ nhớ ngoài tăng
 * ~64 MB): đo trên image prod, tải 100 MB qua stdout làm tiến trình tăng 143 MB.
 */
const RAM_CHO_GC_MB = 64;

/**
 * RAM thật sự dùng được: trần cgroup của container nếu có, không thì RAM máy.
 *
 * `totalmem()` trong container trả RAM CẢ VPS - prod đo được 9707 MB trong khi
 * container chỉ được 768 MB, nên luật cũ cho đặt video tới ~2000 MB mà không
 * báo gì. `process.constrainedMemory()` trả 0 khi không bị giới hạn (Windows)
 * và một số khổng lồ khi cgroup không đặt trần - lấy số nhỏ hơn là đúng cả ba ca.
 */
export function ramDuocDungMb(tongMb: number, gioiHanMb: number): number {
  return gioiHanMb > 0 ? Math.min(tongMb, gioiHanMb) : tongMb;
}

const ramHeThongMb = () => ramDuocDungMb(totalmem() / 1048576, (process.constrainedMemory?.() ?? 0) / 1048576);
let docRamMb = ramHeThongMb;

/** CHỈ cho test: máy chạy test có RAM khác nhau, luật RAM phải kiểm được tất định. `null` = trả về RAM thật */
export function datNguonRamChoTest(f: (() => number) | null): void {
  docRamMb = f ?? ramHeThongMb;
}

/**
 * Cấu hình video này có nằm gọn trong RAM không.
 *
 * Byte video nằm trong RAM: đỉnh = số lượt x (cỡ video + tiến trình yt-dlp) +
 * mảnh chờ GC. Ngân sách là phần RAM còn lại sau nền của bot và trần RSS của
 * tiến trình đọc tài liệu (hai thứ có thể chạy CÙNG LÚC với một lượt tải video).
 *
 * Nhận RAM làm THAM SỐ chứ không tự gọi hệ thống: cửa nằm trong hàm chạm hệ
 * thống thì không có gì canh được nó - bài học đã trả giá ở `envToiThieu`.
 */
export function kiemRamVideo(coMb: number, songSong: number, ramMayMb: number, tranRssDocTaiLieuMb: number): string | null {
  const dinhMb = songSong * (coMb + RAM_MOI_LUOT_YTDLP_MB) + RAM_CHO_GC_MB;
  const tranMb = Math.round(ramMayMb - RAM_NEN_BOT_MB - tranRssDocTaiLieuMb);
  if (dinhMb <= tranMb) return null;
  return (
    `Dung lượng tối đa ${coMb} MB x ${songSong} lượt cùng lúc cần tới ${dinhMb} MB bộ nhớ ` +
    `lúc cao điểm, vượt phần còn trống ${Math.max(0, tranMb)} MB (máy chủ được ${Math.round(ramMayMb)} MB, ` +
    `bot dùng sẵn ~${RAM_NEN_BOT_MB} MB, tiến trình đọc tài liệu được tới ${tranRssDocTaiLieuMb} MB). ` +
    `Video được giữ trong bộ nhớ chứ không ghi ra đĩa, nên hạ dung lượng, số lượt, hoặc trần bộ nhớ đọc tài liệu.`
  );
}

const LUAT_CHEO: { keys: TuningKey[]; check: (so: (k: TuningKey) => number) => string | null }[] = [
  {
    // Một tệp dài đúng trần mỗi tệp phải vừa trần mỗi giờ, không thì tệp đó
    // KHÔNG BAO GIỜ chép được mà người dùng cứ được bảo "thử lại sau"
    keys: ["TRANSCRIBE_MAX_MINUTES_PER_FILE", "TRANSCRIBE_MAX_MINUTES_PER_HOUR"],
    check: (so) =>
      so("TRANSCRIBE_MAX_MINUTES_PER_HOUR") < so("TRANSCRIBE_MAX_MINUTES_PER_FILE")
        ? `Số phút chép lời mỗi giờ (${so("TRANSCRIBE_MAX_MINUTES_PER_HOUR")}) phải lớn hơn hoặc bằng thời lượng tối đa mỗi tệp (${so("TRANSCRIBE_MAX_MINUTES_PER_FILE")}), nếu không tệp dài nhất được phép sẽ không bao giờ chép được.`
        : null,
  },
  {
    keys: ["LLM_TURN_TIMEOUT_MS", "IMAGE_GEN_TIMEOUT_MS"],
    check: (so) =>
      so("LLM_TURN_TIMEOUT_MS") <= so("IMAGE_GEN_TIMEOUT_MS")
        ? "Trần thời gian mỗi lượt phải lớn hơn trần thời gian mỗi ảnh - nếu không, lượt bị cắt trước khi ảnh kịp xong."
        : null,
  },
  {
    keys: ["IMAGE_GEN_STALL_MS", "IMAGE_GEN_TIMEOUT_MS"],
    check: (so) =>
      so("IMAGE_GEN_STALL_MS") >= so("IMAGE_GEN_TIMEOUT_MS")
        ? "Thời gian im lặng phải nhỏ hơn trần thời gian mỗi ảnh, nếu không nó không bao giờ có tác dụng."
        : null,
  },
  {
    // RSS = heap + mã V8/pdf.js + ArrayBuffer ngoài heap; chừa dưới ~96 MB là
    // mọi tài liệu (kể cả tệp lành) chết vì "vượt RAM" trước khi chạm trần heap
    keys: ["EXTRACT_MAX_RSS_MB", "KB_EXTRACT_MAX_RAM_MB"],
    check: (so) =>
      so("EXTRACT_MAX_RSS_MB") < so("KB_EXTRACT_MAX_RAM_MB") + 96
        ? `Trần RSS tiến trình đọc tài liệu (${so("EXTRACT_MAX_RSS_MB")} MB) phải lớn hơn trần heap (${so("KB_EXTRACT_MAX_RAM_MB")} MB) ít nhất 96 MB, nếu không mọi tài liệu đều bị dừng vì vượt RAM.`
        : null,
  },
  {
    // Cửa sổ neo cho model thấy tới 3N tin (cộng một chùm ảnh vắt qua mốc), mà bước dọn lịch sử chỉ giữ tin
    // chưa vào bản tóm tắt tới trần cứng 2x mức lưu: mức lưu nhỏ quá thì tin ĐANG nằm trong cửa sổ bị xóa
    // trước khi được tóm tắt - mốc dời qua là mất hẳn
    keys: ["HISTORY_CONTEXT_LIMIT", "HISTORY_MAX_MESSAGES_PER_THREAD"],
    check: (so) => {
      const canIt = Math.ceil((3 * so("HISTORY_CONTEXT_LIMIT") + TRAN_TONG_CHUM) / 2);
      return so("HISTORY_MAX_MESSAGES_PER_THREAD") < canIt
        ? `Giữ lịch sử mỗi cuộc trò chuyện (${so("HISTORY_MAX_MESSAGES_PER_THREAD")} tin) phải ít nhất ${canIt} tin với số tin nạp lại ${so("HISTORY_CONTEXT_LIMIT")}: bot có lúc đọc lại tới gấp 3 số đó, giữ ít hơn thì tin bot đang đọc bị xóa trước khi kịp vào bản tóm tắt.`
        : null;
    },
  },
  {
    keys: ["ATTACHMENT_OCR_PREFETCH_PAGES", "ATTACHMENT_OCR_MAX_PAGES_PER_FILE"],
    check: (so) =>
      so("ATTACHMENT_OCR_PREFETCH_PAGES") > so("ATTACHMENT_OCR_MAX_PAGES_PER_FILE")
        ? "Số trang quét chép sẵn không được lớn hơn số trang quét tối đa mỗi tệp."
        : null,
  },
  {
    keys: ["ATTACHMENT_CACHE_IDLE_HOURS", "ATTACHMENT_RETENTION_DAYS"],
    check: (so) =>
      so("ATTACHMENT_CACHE_IDLE_HOURS") > so("ATTACHMENT_RETENTION_DAYS") * 24
        ? "Thời gian giữ chữ đã đọc không được dài hơn thời gian giữ tệp."
        : null,
  },
  {
    // Render OCR PDF quét giữ cả tệp (bản nhận qua IPC + bản pdf.js) cộng một trang
    // đã giải mã. Đo trên image prod, scan 300 dpi: 1 MB -> 191, 43 MB -> 301,
    // 63 MB -> 342, 105 MB -> 428 MB RSS. Thiếu luật này thì nâng trần tệp xong,
    // tệp to vẫn nhận nhưng chết lúc OCR vì "vượt RAM" - người dùng được bảo gửi lại vô ích.
    keys: ["ATTACHMENT_MAX_MB", "EXTRACT_MAX_RSS_MB"],
    check: (so) => {
      const canRss = 200 + Math.ceil(so("ATTACHMENT_MAX_MB") * 2.5);
      return so("EXTRACT_MAX_RSS_MB") < canRss
        ? `Dung lượng tệp tối đa ${so("ATTACHMENT_MAX_MB")} MB cần trần bộ nhớ tiến trình đọc tài liệu ít nhất ${canRss} MB (đang ${so("EXTRACT_MAX_RSS_MB")} MB), nếu không PDF quét cỡ đó sẽ bị dừng giữa chừng khi chép chữ.`
        : null;
    },
  },
  {
    keys: ["ATTACHMENT_OFFICE_MAX_MB", "ATTACHMENT_MAX_MB"],
    check: (so) =>
      so("ATTACHMENT_OFFICE_MAX_MB") > so("ATTACHMENT_MAX_MB")
        ? "Dung lượng tối đa tệp Word/Excel không được lớn hơn dung lượng tệp tối đa."
        : null,
  },
  {
    keys: ["SEND_DELAY_MIN_MS", "SEND_DELAY_MAX_MS"],
    check: (so) =>
      so("SEND_DELAY_MIN_MS") > so("SEND_DELAY_MAX_MS")
        ? "Giãn nhịp gửi tối thiểu không được lớn hơn tối đa."
        : null,
  },
  {
    keys: ["LAY_BU_GIAN_CACH_MIN_GIAY", "LAY_BU_GIAN_CACH_MAX_GIAY"],
    check: (so) =>
      so("LAY_BU_GIAN_CACH_MIN_GIAY") > so("LAY_BU_GIAN_CACH_MAX_GIAY")
        ? "Giãn cách lấy bù tối thiểu không được lớn hơn tối đa."
        : null,
  },
  {
    // Bot chỉ dùng tới 70% trần context (chừa chỗ cho phần model viết ra và cho
    // kết quả tool cộng dồn - xem `nganSachAnToan`). Trần mà không lớn hơn hẳn
    // phần model được phép viết ra thì phần chừa đó đã bị output ăn sạch trước
    // khi có chữ nào của ngữ cảnh.
    keys: ["LLM_CONTEXT_WINDOW", "LLM_MAX_OUTPUT_TOKENS"],
    check: (so) =>
      so("LLM_CONTEXT_WINDOW") * 0.3 <= so("LLM_MAX_OUTPUT_TOKENS")
        ? "Cửa sổ ngữ cảnh quá nhỏ so với trần token bot viết ra: bot chừa 30% cửa sổ cho phần viết ra và cho kết quả công cụ, nên cửa sổ phải lớn hơn khoảng 3,4 lần trần token viết ra."
        : null,
  },
  {
    // Bot viết cả nội dung file vào lệnh gọi công cụ nên trần ký tự tài liệu
    // phải nằm gọn trong trần token, chừa biên cho phần suy nghĩ và câu trả lời.
    //
    // Quy đổi PHẢI dùng `KY_TU_MOI_TOKEN` - CÙNG hằng số mà bộ cắt ngữ cảnh
    // dùng. Trước đây chỗ này tự viết riêng số 4, tức con số của TIẾNG ANH
    // (đo đối chứng 4,5) trong một bot tiếng Việt, còn bộ ước lượng thật thì
    // chạy 2,5. Hai bản lệch nhau nên luật cho qua tới 45.875 ký tự trong khi
    // bộ ước lượng chỉ chịu được 28.672 - chênh 60%: người đặt 40.000 lưu được
    // bình thường rồi bot bị cắt giữa lúc viết file, đúng cái mà luật này sinh
    // ra để chặn.
    keys: ["DOCUMENT_MAX_CHARS", "LLM_MAX_OUTPUT_TOKENS"],
    check: (so) =>
      uocTokenTuKyTu(so("DOCUMENT_MAX_CHARS")) > so("LLM_MAX_OUTPUT_TOKENS") * 0.7
        ? "Trần ký tự tài liệu quá lớn so với trần token bot viết ra - bot sẽ bị cắt giữa lúc tạo file và mất cả lượt."
        : null,
  },
  {
    // I2: trần kết quả phải CHỨA NỔI những gì kb_search sắp nhét vào, không thì
    // các đoạn cuối bị vứt lặng lẽ (đúng lỗi gốc: KB_TOP_K=5 và =20 từng cho ra
    // kết quả GIỐNG HỆT NHAU vì trần quá nhỏ so với cả hai).
    //
    // Vòng rà soát lần 3: công thức vòng 2 (chunkChars + 140) bỏ sót CHỒNG LẤN
    // (`chenChongLan`, chunk-text.ts - đoạn SAU cùng heading nối thêm tới
    // `chunkChars * overlapPercent/100` ký tự của đoạn trước, mặc định 10% ->
    // nội dung thật ~1320 với chunk=1200) - sửa bằng nhân `chunkChars *
    // (1 + overlapPercent/100)`. `150`/đoạn = 13 (khung nhãn) + 80 (tên nguồn,
    // ca CAO thực tế - KHÔNG phải trần cứng 200 của `kb-routes.ts:62`: cộng
    // 210 thay 150 làm mặc định đã chốt `KB_MAX_RESULT_CHARS=8000` tự vi phạm
    // luật, `5*(1200*1.1+210)+520=8170>8000` - xem report task-4 mục Important
    // 3 về khe hở còn lại: tên nguồn 200 ký tự CỘNG breadcrumb sâu CÙNG lúc
    // với chồng lấn cao) + 50 (breadcrumb 3 cấp, đúng "điểm cân bằng" nghiên
    // cứu heading-aware chunking) + 7 (dải phân cách). `520` = phần vỏ (thẻ
    // bọc + 3 dòng dặn dò), đo được 313-513 (513 = trần cứng thật, `nguon` bị
    // cắt ở 200 ký tự trong `wrapUntrustedContent`).
    keys: ["KB_MAX_RESULT_CHARS", "KB_TOP_K", "KB_CHUNK_CHARS", "KB_CHUNK_OVERLAP_PERCENT"],
    check: (so) => {
      const doDaiThucToiDa = so("KB_CHUNK_CHARS") * (1 + so("KB_CHUNK_OVERLAP_PERCENT") / 100);
      return so("KB_MAX_RESULT_CHARS") < so("KB_TOP_K") * (doDaiThucToiDa + 150) + 520
        ? `Trần ký tự kết quả (${so("KB_MAX_RESULT_CHARS")}) nhỏ hơn tổng chỗ mà ${so("KB_TOP_K")} đoạn x ${so("KB_CHUNK_CHARS")} ký tự (cộng chồng lấn ${so("KB_CHUNK_OVERLAP_PERCENT")}%) cần - kết quả sẽ bị cắt và mấy đoạn cuối không bao giờ tới được bot. Hạ số đoạn, độ dài đoạn hay chồng lấn, hoặc nâng trần ký tự kết quả.`
        : null;
    },
  },
  {
    // Byte của video giờ nằm trong RAM chứ không còn trên đĩa: `uploadAttachment`
    // nhận thẳng Buffer, và người dùng chốt là không muốn tải-xóa liên tục bào
    // SSD. Đổi lại RAM đỉnh = số lượt song song x (cỡ video + ~73 MB cho tiến
    // trình yt-dlp, con số CỐ ĐỊNH vì đó là bản thân Python).
    //
    // Không có luật này thì hai thanh trượt trên dashboard cho phép 2000 MB x 8
    // lượt = 16 GB, và không ô nhập nào nhìn riêng rẽ thấy được điều đó - đúng
    // loại lỗi chỉ lộ ra khi NHIỀU tham số kết hợp.
    //
    // Neo vào RAM THẬT chứ không vào một con số bịa: cùng một cấu hình thì lành
    // trên máy 16 GB và chết trên VPS 1 GB. "Thật" là trần CONTAINER, không phải
    // `totalmem()` (trả RAM cả VPS) - xem `ramDuocDungMb`.
    keys: ["VIDEO_MAX_SIZE_MB", "VIDEO_MAX_CONCURRENT", "EXTRACT_MAX_RSS_MB"],
    check: (so) =>
      kiemRamVideo(
        so("VIDEO_MAX_SIZE_MB"),
        so("VIDEO_MAX_CONCURRENT"),
        docRamMb(),
        so("EXTRACT_MAX_RSS_MB"),
      ),
  },
];

/**
 * @param sau giá trị người dùng vừa đổi; ô không có ở đây lấy giá trị hiện tại,
 * nhờ vậy sửa một ô trong cặp vẫn kiểm được với ô còn lại.
 */
export function validateTuning(sau: Record<string, TuningValue>): string[] {
  const so = (k: TuningKey): number => Number(sau[k] ?? getTuning(k));
  const dangDoi = new Set(Object.keys(sau));
  const loi: string[] = [];
  for (const luat of LUAT_CHEO) {
    if (!luat.keys.some((k) => dangDoi.has(k))) continue;
    const cau = luat.check(so);
    if (cau) loi.push(cau);
  }
  return loi;
}

/** Đặt giá trị mới; `null` nghĩa là xóa đè, quay về giá trị trong `.env` */
export function setTuning(key: TuningKey, value: TuningValue | null): void {
  if (value === null) {
    delStmt.run(PREFIX + key);
    return;
  }
  setStmt.run(PREFIX + key, String(value));
}
