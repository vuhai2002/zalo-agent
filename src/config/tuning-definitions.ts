/**
 * Danh mục tham số chỉnh được từ dashboard, thay vì phải mở `.env` rồi khởi
 * động lại bot.
 *
 * MỘT nguồn sự thật cho cả ba phía: giá trị hiệu lực lúc chạy, ràng buộc khi
 * lưu, và giao diện (nhãn + gợi ý + nhóm đều lấy từ đây). Thêm tham số mới chỉ
 * cần thêm một dòng ở file này - không phải sửa route, không phải sửa web.
 *
 * Chỉ đưa vào đây thứ đọc LẠI mỗi lần dùng. Tham số đọc một lần lúc khởi động
 * (cổng dashboard, mật khẩu, đường log) thì đổi nóng không có tác dụng, để
 * nguyên trong `.env` còn trung thực hơn là bày một ô nhập không ăn thua.
 *
 * `min`/`max` khớp đúng schema Zod trong `env.ts`: hai nơi lệch nhau thì hoặc
 * dashboard cho nhập giá trị mà env từ chối, hoặc chặn oan giá trị hợp lệ.
 */

import {
  MOC_CUA_SO_NGU_CANH,
  MOC_TRAN_TOKEN_VIET_RA,
  type MocSoGoiY,
} from "./tuning-number-presets.js";
import type { env } from "./env.js";

/** Tên tham số trùng KHỚP tên biến môi trường - env chính là giá trị mặc định */
export type TuningKey = keyof typeof TUNING_BY_KEY;

export type TuningGroup = {
  id: string;
  title: string;
  /** Câu giải thích nhóm này ảnh hưởng tới cái gì */
  hint: string;
  /**
   * Câu dẫn ngắn hiện ở nav trái. TÁCH khỏi `hint` vì hai chỗ cần độ dài khác
   * hẳn nhau: nav là ô hẹp (2 dòng là hết chỗ), panel chi tiết có cả chiều
   * ngang để giải thích cho đủ ý. Dùng chung một câu thì hoặc nav bị cắt chữ,
   * hoặc panel cụt lủn.
   */
  navHint: string;
};

export type TuningDef = {
  group: string;
  label: string;
  hint: string;
} & (
  // `presets` là mốc CHỌN NHANH, không phải danh sách đóng: ô nhập tay vẫn
  // nhận mọi giá trị trong `min`..`max`. Có nó thì giao diện hiện menu kèm mục
  // "Tùy chỉnh"; không có thì vẫn là ô nhập số như cũ.
  // `hienQuyDoiToken`: ô đo bằng KÝ TỰ nhưng nội dung của nó đi thẳng vào
  // request gửi model, nên nó cạnh tranh trực tiếp với Cửa sổ ngữ cảnh và Trần
  // token viết ra. Bật cờ này thì dưới ô hiện thêm "≈ N token" để đối chiếu
  // được với hai ô kia.
  //
  // CHỈ bật cho ô mà nội dung THẬT SỰ vào ngữ cảnh. `ZALO_MAX_MESSAGE_CHARS`
  // là giới hạn của Zalo lúc GỬI TIN và `AGENT_TRACE_MAX_CHARS` chỉ cắt để lưu
  // trace - hai ô đó không dính model, gắn con số token vào là bịa ra một mối
  // liên hệ không có thật.
  | {
      kind: "number";
      min: number;
      max: number;
      unit?: string;
      presets?: readonly MocSoGoiY[];
      hienQuyDoiToken?: boolean;
    }
  | { kind: "boolean" }
  | { kind: "enum"; options: readonly string[] }
  // Danh sách chọn quá dài để nhét vào `enum` (418 tên timezone IANA) nên
  // KHÔNG gửi options qua JSON - trình duyệt tự dựng bằng
  // `Intl.supportedValuesOf("timeZone")`, đúng bộ dữ liệu server cũng dùng để
  // kiểm hợp lệ. Gõ tay tên zone là đường sai chính tả rồi lệch giờ âm thầm.
  | { kind: "timezone" }
);

export const TUNING_GROUPS: TuningGroup[] = [
  {
    // Nhóm KHÔNG có tham số nào - nội dung là form nhà cung cấp LLM do trình
    // duyệt gắn vào (`extra` của TuningDetailPanel), giống cách "Đổi mật khẩu"
    // đang nằm trong nhóm Chung.
    //
    // Cố ý KHÔNG biến 4 ô đó thành tham số ở đây: trang này tự lưu từng ô lúc
    // rời ô, mà lưu Base URL mới trong khi Model còn của nhà cũ là bot gọi sai
    // suốt quãng giữa. Form riêng có nút Lưu tường minh và nút Test kết nối.
    //
    // Đứng ĐẦU danh sách vì đây là việc phải làm đầu tiên khi cài mới - thiếu
    // nó thì bot không trả lời được tin nào.
    id: "providers",
    title: "Nhà cung cấp LLM",
    navHint: "API key, model, base URL",
    hint: "Nguồn cấu hình LLM chính cho mọi agent - áp dụng ngay, không cần khởi động lại bot.",
  },
  {
    id: "general",
    title: "Chung",
    navHint: "Múi giờ, mật khẩu, đặt lại",
    hint: "Múi giờ bot dùng để hiểu thời gian, mật khẩu đăng nhập dashboard và nút đặt lại toàn bộ cấu hình.",
  },
  {
    id: "turn",
    title: "Lượt trả lời",
    navHint: "Giới hạn số lượt trả lời",
    hint: "Bot được phép làm bao nhiêu, trong bao lâu, nghĩ kỹ tới đâu.",
  },
  {
    id: "context",
    title: "Ngữ cảnh & Trí nhớ",
    navHint: "Quản lý ngữ cảnh hội thoại",
    hint: "Bot nhớ lại bao nhiêu trước khi trả lời.",
  },
  {
    id: "web",
    title: "Tra cứu web",
    navHint: "Thiết lập tìm kiếm thông tin",
    hint: "Số nguồn và lượng chữ đọc từ mỗi trang.",
  },
  {
    id: "documents",
    title: "Tạo file Word/Excel",
    navHint: "Xuất dữ liệu & báo cáo",
    hint: "Trần kích thước file và số file mỗi giờ.",
  },
  {
    id: "video",
    title: "Tải video",
    navHint: "TikTok, Facebook",
    hint: "Người dùng dán link TikTok hoặc Facebook, bot tải bản không watermark rồi gửi lại. Video đăng LẠI thì watermark đã nằm sẵn trong file gốc - không công cụ nào gỡ được.",
  },
  {
    id: "images",
    title: "Vẽ ảnh",
    navHint: "Tạo và chỉnh sửa hình ảnh",
    hint: "Số ảnh mỗi giờ và thời gian chờ nhà cung cấp.",
  },
  {
    id: "sending",
    title: "Gửi tin trên Zalo",
    navHint: "Cấu hình gửi tin nhắn",
    hint: "Cách bot chia tin và giãn nhịp gửi cho tự nhiên, và lấy bù tin lỡ khi mất kết nối.",
  },
  {
    id: "logs",
    title: "Trace và dọn dẹp",
    navHint: "Nhật ký & lưu trữ",
    hint: "Ghi lại bao nhiêu, giữ trong bao lâu.",
  },
  {
    id: "schedule",
    title: "Lịch hẹn",
    navHint: "Quản lý lịch hẹn",
    hint: "Bot tự nhắn theo lịch: tần suất quét, trần chống spam, giữ log bao lâu.",
  },
  {
    id: "kb",
    title: "Kho tri thức",
    navHint: "Cắt đoạn tài liệu",
    hint: "Tài liệu nạp lên được cắt thành đoạn thế nào trước khi lưu để bot tra cứu.",
  },
  {
    id: "attachments",
    title: "Tệp người dùng gửi",
    navHint: "Đọc pdf, Word, Excel, OCR",
    hint: "Người dùng gửi tệp vào Zalo, bot tải về RAM, đọc chữ trong tiến trình phụ có trần bộ nhớ, PDF quét thì chép chữ bằng model đọc ảnh.",
  },
  {
    id: "transcribe",
    title: "Nghe lời thoại",
    navHint: "Tin thoại, ghi âm, lời video",
    hint: "Bot chép lời tin nhắn thoại, ghi âm và video (gửi trong chat hoặc link TikTok/Facebook/Instagram) qua model chép lời của router. Âm thanh cắt thành đoạn dưới 2 phút ngay trong bộ nhớ, không ghi ra đĩa.",
  },
  {
    id: "mcp",
    title: "MCP server ngoài",
    navHint: "Tool từ server ngoài",
    hint: "Cho agent dùng tool từ các MCP server bên ngoài (chỉ HTTP), gán riêng theo từng agent.",
  },
];

const TUNING_BY_KEY = {
  // --- Chung ---
  BOT_TIMEZONE: {
    kind: "timezone",
    group: "general",
    label: "Múi giờ của bot",
    hint: 'Bot sẽ hiểu "hôm nay", "3 giờ chiều" theo múi giờ bạn chọn. Sai múi giờ có thể dẫn đến nhắc lịch sai thời gian.',
  },
  UPDATE_CHECK_ENABLED: {
    kind: "boolean",
    group: "general",
    label: "Kiểm tra bản cập nhật",
    hint: "Định kỳ hỏi GitHub xem có bản phát hành mới hơn bản đang chạy không, rồi hiện nút cập nhật ở chân sidebar. Chỉ là một lời gọi ra GitHub (có nhớ đệm nên không đụng giới hạn), tắt nếu bạn không muốn máy chủ gọi ra ngoài.",
  },
  UPDATE_CHECK_INTERVAL_MINUTES: {
    kind: "number",
    group: "general",
    label: "Nhịp kiểm tra bản mới",
    hint: "Bao lâu mới hỏi GitHub một lần rồi nhớ đệm kết quả. Thấp thì bản mới hiện nhanh hơn nhưng gọi ra GitHub nhiều hơn; cao thì ngược lại. 60 phút là cân bằng tốt (GitHub cho 60 lần/giờ mà có nhớ đệm + gộp lời gọi nên không bao giờ chạm trần). Chỉ có tác dụng khi 'Kiểm tra bản cập nhật' đang bật.",
    min: 5,
    max: 1440,
    unit: "phút",
  },

  // --- Lượt trả lời ---
  LLM_MAX_STEPS: {
    kind: "number",
    group: "turn",
    label: "Số bước tối đa mỗi lượt",
    hint: "Một bước là một lần bot nói chuyện với model, có thể gọi nhiều công cụ cùng lúc. Trò chuyện thường tốn 1 bước, tra cứu web 3-5 bước. Hết bước mà chưa xong thì bot chạy thêm một lượt chốt để trả lời bằng dữ liệu đã có.",
    min: 1,
    max: 30,
    unit: "bước",
  },
  LLM_MAX_OUTPUT_TOKENS: {
    kind: "number",
    group: "turn",
    label: "Trần token bot viết ra",
    hint: "Độ dài tối đa của MỘT câu trả lời, tính cho TỪNG bước chứ không phải cả lượt. Phải đủ chỗ cho bước tốn nhất là tạo file: bot viết cả nội dung file vào lệnh gọi công cụ. Ô này bị kẹp hai đầu: hạ quá thấp thì phải hạ Trần ký tự tài liệu theo, nâng quá cao thì phải nới Cửa sổ ngữ cảnh theo (cửa sổ phải lớn hơn khoảng 3,4 lần). Với bộ mặc định, khoảng dùng được là 11.429 - 38.399.",
    min: 256,
    max: 200_000,
    unit: "token",
    presets: MOC_TRAN_TOKEN_VIET_RA,
  },
  LLM_TURN_TIMEOUT_MS: {
    kind: "number",
    group: "turn",
    label: "Trần thời gian mỗi lượt",
    hint: "Bỏ cuộc khi cả lượt chạy quá lâu, tránh một cuộc trò chuyện bị treo cứng làm mọi tin nhắn sau phải xếp hàng. PHẢI lớn hơn thời gian chờ vẽ ảnh, vì lúc vẽ ảnh cũng tính vào lượt.",
    min: 60_000,
    max: 3_600_000,
    unit: "ms",
  },
  LLM_REASONING_EFFORT: {
    kind: "enum",
    group: "turn",
    label: "Mức suy nghĩ mặc định",
    hint: "Không bật thì bot lướt qua dữ liệu dài mà không nghĩ từng bước - đã gặp thật: dữ liệu đã có sẵn trong ngữ cảnh mà bot vẫn bảo chưa lấy được. Từng agent đặt riêng được, để trống là theo mức này.",
    options: ["off", "low", "medium", "high", "xhigh"],
  },
  TOOL_LOOP_SAME_ARGS_BLOCK: {
    kind: "number",
    group: "turn",
    label: "Chặn khi lặp y hệt",
    hint: "Bot gọi cùng một công cụ với cùng tham số và cùng bị lỗi bấy nhiêu lần thì dừng, không thử tiếp. Thử lại y hệt sau khi đã hỏng vài lần là vô vọng, chỉ tốn thêm bước và bắt người dùng đợi.",
    min: 2,
    max: 30,
    unit: "lần",
  },
  TOOL_LOOP_SAME_TOOL_BLOCK: {
    kind: "number",
    group: "turn",
    label: "Chặn khi một công cụ lỗi liên tục",
    hint: "Cùng một công cụ lỗi bấy nhiêu lần trong một lượt thì dừng, dù mỗi lần thử tham số khác nhau. Ngưỡng cao hơn mức trên vì đổi tham số còn có thể là đang dò tìm.",
    min: 2,
    max: 50,
    unit: "lần",
  },
  TOOL_LOOP_NO_PROGRESS_BLOCK: {
    kind: "number",
    group: "turn",
    label: "Chặn khi tra mãi ra cùng kết quả",
    hint: "Công cụ CHỈ ĐỌC (tìm kiếm, đọc trang) trả về đúng một kết quả bấy nhiêu lần thì dừng - gọi thêm không có gì mới. Không áp cho công cụ gửi hay sửa, vì gửi hai lần giống nhau là chuyện bình thường.",
    min: 2,
    max: 30,
    unit: "lần",
  },
  LLM_CACHE_SESSION_ENABLED: {
    kind: "boolean",
    group: "turn",
    label: "Bật prompt cache theo phiên",
    hint: "Gửi kèm mã phiên ổn định theo cuộc trò chuyện để router tái dùng phần đầu prompt, rẻ hơn nhiều. Chỉ tắt khi router đổi quy ước hoặc cần mỗi lượt hoàn toàn độc lập.",
  },
  MID_TURN_INJECTION_ENABLED: {
    kind: "boolean",
    group: "turn",
    label: "Nhận tin nhắn thêm giữa chừng",
    hint: "Bot đang làm dở mà bạn nhắn thêm thì nó đọc luôn và tính vào việc đang làm, thay vì làm xong theo yêu cầu cũ rồi mới đọc. Tắt đi thì tin nhắn thêm phải đợi hết lượt.",
  },
  BUSY_ACK_AFTER_MS: {
    kind: "number",
    group: "sending",
    label: "Nhắn trấn an khi bắt chờ quá lâu",
    hint: "Việc chạy lâu hơn ngần này mà có người nhắn thêm thì bot nói một câu cho biết vẫn đang làm. Mặc định 10 phút vì trước đó dấu 'đang nhập...' đã nói thay rồi. Đặt 0 để không bao giờ nhắn câu này.",
    min: 0,
    max: 3_600_000,
    unit: "ms",
  },

  // --- Ngữ cảnh và trí nhớ ---
  HISTORY_CONTEXT_LIMIT: {
    kind: "number",
    group: "context",
    label: "Số tin nhắn nạp lại",
    hint: "Bot đọc lại ít nhất bấy nhiêu tin gần nhất, có lúc tới gấp 3 (lịch sử chỉ nối thêm cho tới khi quá gấp đôi rồi mới cắt về mức này, để nhà cung cấp dùng lại bộ nhớ đệm). Tăng thì bot nhớ dai hơn nhưng mỗi lượt tốn thêm token, và mỗi bước đều gửi lại toàn bộ.",
    min: 1,
    max: 200,
    unit: "tin",
  },
  LLM_CONTEXT_WINDOW: {
    kind: "number",
    group: "context",
    label: "Cửa sổ ngữ cảnh (Context window)",
    hint: "Lượng token tối đa bot gửi đi trong MỘT lần gọi model. Vượt mức này bot tự bỏ bớt ảnh cũ trước, rồi mới bỏ tin cũ. Đừng đặt lớn hơn cửa sổ thật của model đang chạy - đặt cao hơn thì bot tưởng còn chỗ nên không cắt, và nhà cung cấp trả lỗi. Agent dùng model khác đặt riêng được ở trang Agents.",
    min: 4_000,
    max: 2_000_000,
    unit: "token",
    presets: MOC_CUA_SO_NGU_CANH,
  },
  HISTORY_IMAGE_CONTEXT_LIMIT: {
    kind: "number",
    group: "context",
    label: "Số ảnh cũ kèm lại",
    hint: "Trần số ảnh của các lượt trước bot còn xem lại được (hỏi tiếp về chùm ảnh vừa gửi). Trần chính là phần ngân sách dành cho ảnh ở ô dưới; ô này chỉ chặn thêm số tấm.",
    min: 0,
    max: 200,
    unit: "ảnh",
  },
  IMAGE_CONTEXT_BUDGET_PERCENT: {
    kind: "number",
    group: "context",
    label: "Ngân sách dành cho ảnh",
    hint: "Phần trăm ngân sách ngữ cảnh mỗi lượt được dùng cho ảnh. Ảnh của lượt hiện tại lấy trước, phần còn lại cho ảnh cũ từ mới về cũ. Cửa sổ 256k với 60% chứa khoảng 50 ảnh.",
    min: 10,
    max: 90,
    unit: "%",
  },
  SUMMARY_TRIGGER_MESSAGES: {
    kind: "number",
    group: "context",
    label: "Tóm tắt sau mỗi",
    hint: "Cứ bấy nhiêu tin thì bot tóm tắt lại đoạn đã trôi khỏi cửa sổ nhớ, để chuyện cũ không mất hẳn.",
    min: 5,
    max: 500,
    unit: "tin",
  },
  MEMORY_MAX_FACTS_PER_SUBJECT: {
    kind: "number",
    group: "context",
    label: "Số điều ghi nhớ mỗi người",
    hint: "Trần số mẩu thông tin bot tự lưu về một người.",
    min: 1,
    max: 1000,
    unit: "mục",
  },
  VERBATIM_NOTE_MAX_PER_SUBJECT: {
    kind: "number",
    group: "context",
    label: "Số ghi chú nguyên văn mỗi người",
    hint: "Trần số đoạn nguyên văn (thông báo, mẫu tin...) bot lưu giùm một người. Chạm trần thì bot từ chối lưu thêm và nhờ người dùng xóa bớt, không tự xóa ghi chú cũ.",
    min: 1,
    max: 500,
    unit: "mục",
  },
  VERBATIM_NOTE_MAX_CHARS: {
    kind: "number",
    group: "context",
    label: "Độ dài tối đa mỗi ghi chú nguyên văn",
    hint: "Đoạn dài hơn mức này bot từ chối lưu. Ghi chú chỉ được đọc khi người dùng hỏi tới nên không tốn token ở các lượt khác.",
    min: 200,
    max: 20_000,
    unit: "ký tự",
  },
  HISTORY_MAX_MESSAGES_PER_THREAD: {
    kind: "number",
    group: "context",
    label: "Giữ lịch sử mỗi cuộc trò chuyện",
    hint: "Tin cũ hơn mức này bị xóa khỏi cơ sở dữ liệu - trừ tin chưa kịp vào bản tóm tắt, được giữ thêm tới tối đa gấp đôi mức này để bot không quên những gì nhóm nói lúc bot im. Khác với số tin nạp lại: đây là lưu trữ, kia là thứ bot đọc.",
    min: 20,
    max: 100_000,
    unit: "tin",
  },

  // --- Tra cứu web ---
  WEB_SEARCH_MAX_RESULTS: {
    kind: "number",
    group: "web",
    label: "Số kết quả tìm kiếm",
    hint: "Mỗi lần tìm trả về bấy nhiêu đường dẫn để bot chọn đọc tiếp.",
    min: 1,
    max: 10,
    unit: "kết quả",
  },
  WEB_FETCH_MAX_CHARS: {
    kind: "number",
    group: "web",
    label: "Trần chữ đọc từ mỗi trang",
    hint: "Cắt bớt trang quá dài. Đặt thấp quá thì phần cần tìm nằm sau chỗ cắt - đã gặp thật: bảng dữ liệu cần đọc nằm sau ký tự thứ 8.300.",
    min: 2000,
    max: 100_000,
    unit: "ký tự",
    hienQuyDoiToken: true,
  },

  // --- Tạo file ---
  DOCUMENT_MAX_PER_HOUR: {
    kind: "number",
    group: "documents",
    label: "Số file mỗi giờ",
    hint: "Chặn việc đốt token và gửi file dồn dập.",
    min: 1,
    max: 200,
    unit: "file",
  },

  // --- Tải video ---
  VIDEO_MAX_DURATION_MINUTES: {
    kind: "number",
    group: "video",
    label: "Thời lượng tối đa",
    hint: "Video dài hơn mức này thì bot từ chối ngay, TRƯỚC khi tải byte nào - thời lượng lấy được ở bước đọc thông tin, chỉ tốn một lượt hỏi. Đây là cái chặn hiệu quả nhất cho video dài.",
    min: 1,
    max: 300,
    unit: "phút",
  },
  VIDEO_MAX_SIZE_MB: {
    kind: "number",
    group: "video",
    label: "Dung lượng tối đa",
    hint: "Lưới đỡ thứ hai cho video ngắn mà nặng. Video được giữ trong BỘ NHỚ chứ không ghi ra đĩa, nên mức này nhân với số lượt tải cùng lúc chính là RAM bot chiếm lúc cao điểm - đặt quá tay là máy chủ hết bộ nhớ.",
    min: 1,
    max: 2000,
    unit: "MB",
  },
  VIDEO_MAX_PER_HOUR: {
    kind: "number",
    group: "video",
    label: "Số video mỗi giờ",
    hint: "Tính riêng cho từng cuộc trò chuyện. Rủi ro lớn nhất của tính năng này không phải máy chủ quá tải mà là KHÓA NICK Zalo - gửi video dồn dập từ tài khoản cá nhân là dấu hiệu spam rất rõ.",
    min: 1,
    max: 200,
    unit: "video",
  },
  VIDEO_MAX_CONCURRENT: {
    kind: "number",
    group: "video",
    label: "Tải cùng lúc tối đa",
    hint: "Quá số này thì xếp hàng chờ. Mỗi lượt ăn khoảng 75 MB cho tiến trình tải, CỘNG dung lượng video vì byte được giữ trong bộ nhớ - nhân với dung lượng tối đa ở trên ra đúng lượng RAM bot chiếm lúc cao điểm.",
    min: 1,
    max: 8,
    unit: "lượt",
  },
  VIDEO_SOURCE_RETRIES: {
    kind: "number",
    group: "video",
    label: "Số lần thử lại mỗi nguồn",
    hint: "TikTok thỉnh thoảng trả trang chặn máy tự động thay vì dữ liệu. Thử lại vài lần thường qua được; hết số lần thì bot chuyển sang nguồn dự phòng.",
    min: 1,
    max: 10,
    unit: "lần",
  },
  VIDEO_RETRY_DELAY_MS: {
    kind: "number",
    group: "video",
    label: "Nghỉ giữa hai lần thử",
    hint: "Nguồn chính chỉ cho 1 lượt hỏi mỗi giây. Đặt dưới 1.000 thì lần thử lại tự đâm vào giới hạn đó và bot tưởng nguồn hỏng.",
    min: 1000,
    max: 30_000,
    unit: "ms",
  },
  TRANSCRIBE_MAX_MINUTES_PER_FILE: {
    kind: "number",
    group: "transcribe",
    label: "Thời lượng tối đa mỗi tệp",
    hint: "Ghi âm hay video dài hơn mức này thì bot từ chối ngay, trước khi gửi đi chép lời đoạn nào. Mỗi phút âm thanh mất khoảng 4 giây chép, nên 45 phút là gần 3 phút chờ.",
    min: 1,
    max: 120,
    unit: "phút",
  },
  TRANSCRIBE_MAX_MINUTES_PER_HOUR: {
    kind: "number",
    group: "transcribe",
    label: "Số phút chép lời mỗi người mỗi giờ",
    hint: "Tính riêng cho từng người gửi. Chép lời đi qua tài khoản của router nên đây là lớp giữ tài khoản đó khỏi bị một người lạ dội ghi âm dài. Video và ghi âm gửi trong chat dùng chung trần dung lượng với nhóm Tải video vì đều giữ trong bộ nhớ.",
    min: 5,
    max: 1000,
    unit: "phút",
  },
  TRANSCRIBE_VOICE_TURN_TIMEOUT_SECONDS: {
    kind: "number",
    group: "transcribe",
    label: "Thời gian chờ chép tin thoại",
    hint: "Tin thoại được chép lời TRƯỚC khi bot trả lời. Quá mức này (máy chép lời chậm) thì bot trả lời luôn và nói là chưa nghe kịp, thay vì bắt người nhắn chờ mãi.",
    min: 30,
    max: 600,
    unit: "giây",
  },
  DOCUMENT_MAX_BLOCKS: {
    kind: "number",
    group: "documents",
    label: "Số phần tối đa",
    hint: "Mỗi tiêu đề, đoạn văn hay bảng tính là một phần.",
    min: 1,
    max: 500,
    unit: "phần",
  },
  DOCUMENT_MAX_ROWS: {
    kind: "number",
    group: "documents",
    label: "Số dòng mỗi bảng",
    hint: "Trần cho một bảng trong Word hoặc một sheet Excel.",
    min: 1,
    max: 5000,
    unit: "dòng",
  },
  DOCUMENT_MAX_CHARS: {
    kind: "number",
    group: "documents",
    label: "Trần ký tự cả file",
    hint: "Phải nhỏ hơn trần token bot viết ra, nếu không bot bị cắt giữa chừng khi đang viết nội dung file và mất cả lượt.",
    min: 500,
    max: 500_000,
    unit: "ký tự",
    hienQuyDoiToken: true,
  },
  DOCUMENT_MAX_SHEETS: {
    kind: "number",
    group: "documents",
    label: "Số sheet mỗi file Excel",
    hint: "",
    min: 1,
    max: 50,
    unit: "sheet",
  },

  // --- Vẽ ảnh ---
  IMAGE_GEN_MAX_PER_HOUR: {
    kind: "number",
    group: "images",
    label: "Số ảnh mỗi giờ",
    hint: "Vẽ ảnh tốn tiền và tốn thời gian, nên có trần theo giờ.",
    min: 1,
    max: 100,
    unit: "ảnh",
  },
  IMAGE_GEN_STALL_MS: {
    kind: "number",
    group: "images",
    label: "Bỏ cuộc khi im lặng quá",
    hint: "Đếm khoảng LẶNG giữa hai tín hiệu, không phải tổng thời gian. Nhà cung cấp còn gửi tín hiệu sống thì cứ chờ tiếp, dù ảnh khó vẽ mất vài phút.",
    min: 30_000,
    max: 300_000,
    unit: "ms",
  },
  IMAGE_GEN_TIMEOUT_MS: {
    kind: "number",
    group: "images",
    label: "Trần thời gian mỗi ảnh",
    hint: "Chặn trên cho cả lần vẽ. Phải nhỏ hơn trần thời gian mỗi lượt, nếu không lượt bị cắt trước khi ảnh kịp xong.",
    min: 30_000,
    max: 1_800_000,
    unit: "ms",
  },
  IMAGE_GEN_QUALITY: {
    kind: "enum",
    group: "images",
    label: "Mức chi tiết khi vẽ",
    hint: 'Đo A/B cùng prompt: "Cao" ra ảnh giàu chi tiết hơn hẳn mà không chậm hơn, đổi lại nhà cung cấp thường tính phí cao hơn. Hạ xuống "Vừa" nếu thấy tốn. Hai mức cuối là của dòng dall-e.',
    options: ["auto", "low", "medium", "high", "standard", "hd"],
  },

  // --- Gửi tin ---
  ZALO_IMAGE_QUALITY: {
    kind: "enum",
    group: "sending",
    label: "Cỡ ảnh tải về từ Zalo",
    hint: "Ảnh người dùng gửi được tải ở cỡ này để bot xem. Nét nhất thì đắt gấp mấy lần token, nhỏ nhất thì rẻ nhưng hay mất chữ số trên giấy tờ.",
    options: ["thumb", "normal", "hd"],
  },
  ZALO_RICH_TEXT_ENABLED: {
    kind: "boolean",
    group: "sending",
    label: "Định dạng chữ trên Zalo",
    hint: "Dịch in đậm, tiêu đề, danh sách của model thành định dạng thật của Zalo thay vì xóa đi. Tắt thì quay lại chữ phẳng.",
  },
  ZALO_RICH_TEXT_MAX_PAYLOAD_BYTES: {
    kind: "number",
    group: "sending",
    label: "Trần byte tin có định dạng",
    hint: "Zalo từ chối tin khi chữ + định dạng cộng lại quá lớn. Đo thật: 3281 byte gửi được, 3712 byte bị chối. Vượt trần thì tin tự cắt nhỏ hơn.",
    min: 1000,
    max: 3600,
    unit: "byte",
  },
  ZALO_MAX_MESSAGE_CHARS: {
    kind: "number",
    group: "sending",
    label: "Ký tự mỗi tin",
    hint: "Zalo chặn tin quá dài nên câu trả lời dài bị chia nhỏ.",
    min: 500,
    max: 4000,
    unit: "ký tự",
  },
  ZALO_MAX_MESSAGE_PARTS: {
    kind: "number",
    group: "sending",
    label: "Số đoạn tối đa",
    hint: "Câu trả lời dài hơn mức này thì phần dư bị bỏ, tránh bot xả một tràng chục tin liên tiếp.",
    min: 1,
    max: 20,
    unit: "đoạn",
  },
  MESSAGE_BATCH_DEBOUNCE_MS: {
    kind: "number",
    group: "sending",
    label: "Chờ gộp tin",
    hint: "Người ta hay gửi ảnh rồi mới gõ chú thích. Chờ một nhịp rồi mới xử lý thì bot hiểu trọn ý thay vì trả lời hai lần.",
    min: 0,
    max: 15_000,
    unit: "ms",
  },
  IMAGE_MAX_EDGE_PX: {
    kind: "number",
    group: "sending",
    label: "Cạnh dài ảnh khi lưu",
    hint: "Ảnh nhận được thu nhỏ về cỡ này rồi mới lưu và gửi model. Token tăng theo số điểm ảnh: 1536px khoảng 2.000 token mỗi ảnh, 2048px khoảng 3.700. Lớn hơn thì chữ nhỏ rõ hơn nhưng ít ảnh vừa một lượt hơn.",
    min: 512,
    max: 2048,
    unit: "px",
  },
  IMAGE_FILE_MAX_MB: {
    kind: "number",
    group: "sending",
    label: "Trần ảnh gửi dạng tệp",
    hint: "Ảnh gửi dạng tệp (giữ nét gốc) có thể rất nặng. Vượt trần thì bot báo ảnh quá nặng thay vì tải về. Ảnh dưới trần được thu nhỏ trước khi đọc.",
    min: 1,
    max: 50,
    unit: "MB",
  },
  IMAGE_MAX_MEGAPIXELS: {
    kind: "number",
    group: "sending",
    label: "Trần điểm ảnh giải mã",
    hint: "Ảnh lớn hơn số megapixel này bị từ chối trước khi giải mã, để một tệp ảnh khổng lồ không làm tràn bộ nhớ. Ảnh điện thoại thường 12-24 MP; chế độ 48-50 MP vượt trần bộ nhớ của tiến trình giải mã.",
    min: 4,
    max: 40,
    unit: "MP",
  },
  ALBUM_WAIT_MS: {
    kind: "number",
    group: "sending",
    label: "Chờ đủ chùm ảnh",
    hint: "Chọn nhiều ảnh gửi một lần thì Zalo gửi từng tấm, có khi rải mấy chục giây. Chùm chưa đủ tấm thì bot chờ tối đa chừng này kể từ tấm mới nhất rồi mới đọc, để không cắt chùm làm hai lượt.",
    min: 0,
    max: 120_000,
    unit: "ms",
  },
  SEND_DELAY_MIN_MS: {
    kind: "number",
    group: "sending",
    label: "Giãn nhịp gửi tối thiểu",
    hint: "Trả lời tức thì mọi lúc trông rất máy móc. Chờ ngẫu nhiên trong khoảng này trước khi gửi.",
    min: 0,
    max: 60_000,
    unit: "ms",
  },
  SEND_DELAY_MAX_MS: {
    kind: "number",
    group: "sending",
    label: "Giãn nhịp gửi tối đa",
    hint: "Phải lớn hơn hoặc bằng mức tối thiểu.",
    min: 0,
    max: 60_000,
    unit: "ms",
  },
  TYPING_REFRESH_MS: {
    kind: "number",
    group: "sending",
    label: "Nhịp báo đang nhập",
    hint: "Zalo không có lệnh tắt chỉ báo nên phải bắn lại theo chu kỳ để giữ chữ đang nhập.",
    min: 1000,
    max: 10_000,
    unit: "ms",
  },

  ZALO_BOT_POLL_TIMEOUT_SECONDS: {
    kind: "number",
    group: "sending",
    label: "Thời gian giữ kết nối khi chờ tin (tài khoản bot)",
    hint:
      "Số giây xin server Zalo giữ kết nối mỗi lần hỏi tin mới. Hết hạn mà không có tin thì hỏi lại - " +
      "đó là chuyện bình thường, không phải lỗi. Đặt thấp thì hỏi dồn dập và dễ bị Zalo chặn 429.",
    min: 5,
    max: 60,
    unit: "giây",
  },
  LAY_BU_ENABLED: {
    kind: "boolean",
    group: "sending",
    label: "Lấy bù tin lỡ (tài khoản cá nhân)",
    hint: "Mỗi lần bot kết nối lại Zalo (khởi động, rớt mạng, bật lại), xin Zalo gửi lại những tin người ta nhắn trong lúc bot không nghe, ghi vào lịch sử và trả lời trễ (theo đúng luật lọc như tin thường). Tắt thì tin nhắn tới lúc bot mất kết nối bị bỏ qua. Tài khoản bot không có tính năng này.",
  },
  LAY_BU_TRAN_TUOI_GIO: {
    kind: "number",
    group: "sending",
    label: "Lấy bù: bỏ tin cũ hơn",
    hint: "Tin lỡ cũ hơn mức này bị bỏ hẳn, không ghi, không trả lời. Khi chưa có mốc (lần đầu, hoặc mốc bị bỏ), Zalo gửi lại cả khoảng 2 tuần - trần này chặn bot đi trả lời tin từ nhiều ngày trước. Tối đa 7 ngày: tin cũ hơn thế Zalo không còn cho biết đúng giờ gửi.",
    min: 1,
    max: 168,
    unit: "giờ",
  },
  LAY_BU_NGUONG_XIN_LOI_PHUT: {
    kind: "number",
    group: "sending",
    label: "Lấy bù: trễ bao lâu thì xin lỗi",
    hint: "Tin lỡ trễ từ mức này trở lên thì câu trả lời mở đầu bằng một câu vui xin lỗi vì trả lời muộn. Rớt mạng vài giây thì không cần.",
    min: 0,
    max: 1440,
    unit: "phút",
  },
  LAY_BU_GIAN_CACH_MIN_GIAY: {
    kind: "number",
    group: "sending",
    label: "Lấy bù: giãn cách tối thiểu",
    hint: "Sau một lần mất kết nối dài có thể nhiều người cùng chờ. Bot trả lời từng người, cách nhau ngẫu nhiên giữa mức tối thiểu và tối đa, để không dồn dập (kiểu dễ bị Zalo gắn cờ).",
    min: 0,
    max: 600,
    unit: "giây",
  },
  LAY_BU_GIAN_CACH_MAX_GIAY: {
    kind: "number",
    group: "sending",
    label: "Lấy bù: giãn cách tối đa",
    hint: "Phải lớn hơn hoặc bằng mức tối thiểu.",
    min: 0,
    max: 600,
    unit: "giây",
  },
  LAY_BU_KHOANG_TOI_THIEU_PHUT: {
    kind: "number",
    group: "sending",
    label: "Lấy bù: không xin lại trong",
    hint: "Kết nối lại trong khoảng này sau một lượt lấy bù đã xong thì không xin nữa (rớt mạng chớp chớp). Lượt trước dừng dở thì vẫn xin lại ngay.",
    min: 0,
    max: 1440,
    unit: "phút",
  },

  // --- Trace và dọn dẹp ---
  AGENT_TRACE_ENABLED: {
    kind: "boolean",
    group: "logs",
    label: "Ghi trace từng bước",
    hint: "Lưu lại bot đã nghĩ gì, gọi công cụ nào với tham số gì. Tắt thì trang Trace không có dữ liệu mới.",
  },
  AGENT_TRACE_MAX_CHARS: {
    kind: "number",
    group: "logs",
    label: "Trần chữ mỗi khối trace",
    hint: "Cắt bớt nội dung dài trong trace, có ghi kèm độ dài thật để biết mình đang mất bao nhiêu.",
    min: 50,
    max: 20_000,
    unit: "ký tự",
  },
  AGENT_TRACE_RETENTION_DAYS: {
    kind: "number",
    group: "logs",
    label: "Giữ trace",
    hint: "Bảng trace phình nhanh nhất trong cơ sở dữ liệu nên có dọn tự động.",
    min: 1,
    max: 365,
    unit: "ngày",
  },
  MEDIA_RETENTION_DAYS: {
    kind: "number",
    group: "logs",
    label: "Giữ ảnh đã tải",
    hint: "Ảnh người dùng gửi được lưu lại để bot xem lại ở lượt sau, quá hạn thì xóa cho nhẹ đĩa.",
    min: 1,
    max: 365,
    unit: "ngày",
  },

  // --- Lịch hẹn ---
  SCHEDULER_ENABLED: {
    kind: "boolean",
    group: "schedule",
    label: "Bật lịch hẹn",
    hint: "Tắt thì vòng quét job đến hạn dừng hẳn - job vẫn còn nguyên trong DB, chỉ đơn giản không job nào được gửi. Bật lại là chạy tiếp, không mất job.",
  },
  SCHEDULER_TICK_MS: {
    kind: "number",
    group: "schedule",
    label: "Chu kỳ quét job đến hạn",
    hint: "Bảng job rất nhỏ nên quét dày không tốn gì đáng kể, chỉ ảnh hưởng độ trễ tối đa trước khi một job đến hạn được nhặt lên.",
    min: 5000,
    max: 300_000,
    unit: "ms",
  },
  SCHEDULER_MIN_INTERVAL_MINUTES: {
    kind: "number",
    group: "schedule",
    label: "Khoảng lặp tối thiểu",
    hint: "Chặn lịch every/cron dày hơn mức này NGAY LÚC TẠO job - lưới đỡ đầu chống bot nhắn quá dày. every 1 phút là 1440 tin/ngày vào một nick cá nhân, đúng chữ ký để Zalo khoá nick.",
    min: 1,
    max: 1440,
    unit: "phút",
  },
  SCHEDULER_MAX_JOBS_PER_THREAD: {
    kind: "number",
    group: "schedule",
    label: "Số job tối đa mỗi cuộc trò chuyện",
    hint: "Trần số job ĐANG BẬT trong 1 thread, chặn một cuộc trò chuyện tạo vô số lời nhắc.",
    min: 1,
    max: 200,
    unit: "job",
  },
  SCHEDULER_MAX_PROACTIVE_PER_DAY: {
    kind: "number",
    group: "schedule",
    label: "Trần tin chủ động mỗi ngày",
    hint: "Chỉ đếm tin do scheduler TỰ BẮN (không phải trả lời tin tới), theo ngày múi giờ của bot. Lưới đỡ cuối, độc lập với khoảng lặp tối thiểu ở trên.",
    min: 1,
    max: 100,
    unit: "tin",
  },
  SCHEDULER_SEND_GAP_MS: {
    kind: "number",
    group: "schedule",
    label: "Giãn cách gửi chủ động",
    hint: "Hàng đợi TOÀN CỤC cho mọi tin chủ động (khác hàng đợi trong 1 thread đang có sẵn) - 2 job ở 2 thread khác nhau tới hạn cùng lúc vẫn cách nhau chừng này.",
    min: 0,
    max: 300_000,
    unit: "ms",
  },
  SCHEDULER_ONCE_GRACE_MINUTES: {
    kind: "number",
    group: "schedule",
    label: "Grace cho lịch một lần",
    hint: "Job 'nhắc 1 lần' trễ trong khoảng này vẫn gửi như bình thường. Trễ hơn vẫn gửi (không im lặng bỏ qua một lời đã hẹn) nhưng kèm nhãn báo trễ.",
    min: 1,
    max: 1440,
    unit: "phút",
  },
  SCHEDULER_DEFERRED_RUN_HOUR: {
    kind: "number",
    group: "schedule",
    label: "Giờ chạy lại sau khi hoãn vì trần",
    hint: "Job 'nhắc 1 lần' bị trần ngày chặn thì đẩy sang giờ này của ngày mai, không phải 00:00 - tránh dồn cả loạt job hoãn thành 1 chùm tin đúng lúc trần vừa reset.",
    min: 0,
    max: 23,
    unit: "giờ",
  },
  SCHEDULER_RUN_LOG_KEEP: {
    kind: "number",
    group: "schedule",
    label: "Số lượt chạy giữ lại mỗi job",
    hint: "Lịch sử chạy (thành công/lỗi/bỏ qua) của từng job, cũ hơn mức này bị dọn tự động.",
    min: 5,
    max: 1000,
    unit: "lượt",
  },

  // --- Kho tri thức ---
  KB_CHUNK_CHARS: {
    kind: "number",
    group: "kb",
    label: "Độ dài mỗi đoạn",
    hint: "Tài liệu nạp lên bị cắt thành từng đoạn tối đa bấy nhiêu ký tự, ưu tiên cắt ở ranh giới đoạn văn/câu chứ không cắt cứng giữa từ. Nâng lên thì cũng phải nâng Trần ký tự cho kết quả tra kho, không thì các đoạn cuối bị vứt lặng lẽ.",
    min: 400,
    max: 4000,
    unit: "ký tự",
    hienQuyDoiToken: true,
  },
  KB_CHUNK_OVERLAP_PERCENT: {
    kind: "number",
    group: "kb",
    label: "Phần chồng lấn giữa hai đoạn",
    hint: "Đoạn sau lặp lại bấy nhiêu % cuối của đoạn trước, tránh cắt đứt mạch ý nằm vắt qua ranh giới hai đoạn.",
    min: 0,
    max: 50,
    unit: "%",
  },
  KB_TOP_K: {
    kind: "number",
    group: "kb",
    label: "Số đoạn trả về mỗi lần tra",
    hint: "Bot đọc bấy nhiêu đoạn liên quan nhất khi tra cứu Kho tri thức. Cao hơn cho model nhiều ngữ cảnh hơn nhưng cũng tốn thêm token, và phải có đủ chỗ trong Trần ký tự cho kết quả tra kho - không thì các đoạn cuối bị vứt lặng lẽ mà không ai báo.",
    min: 1,
    max: 20,
    unit: "đoạn",
  },
  KB_RRF_K: {
    kind: "number",
    group: "kb",
    label: "Hằng số RRF",
    hint: "Dùng khi hợp nhất nhiều bộ xếp hạng (hiện chỉ có bm25 theo từ khóa). Nhỏ hơn làm kết quả TOP của mỗi bộ có trọng lượng hơn. 60 là mặc định chuẩn ngành cho corpus hàng nghìn tài liệu; kho vài trăm trang thì 10-20 hợp lý hơn.",
    min: 5,
    max: 100,
  },
  KB_MAX_RESULT_CHARS: {
    kind: "number",
    group: "kb",
    label: "Trần ký tự cho kết quả tra kho",
    hint: "Áp cho TOÀN BỘ chuỗi kết quả tool kb_search (đã gồm thẻ bọc và tên nguồn), không phải riêng từng đoạn - nhiều đoạn cộng lại đủ đẩy ngữ cảnh sát trần. Phải đủ chỗ cho Số đoạn trả về x Độ dài mỗi đoạn, không thì đoạn nào không vừa bị bỏ hẳn (không cắt cụt giữa chừng).",
    min: 2000,
    max: 20_000,
    unit: "ký tự",
    hienQuyDoiToken: true,
  },
  KB_MAX_FILE_MB: {
    kind: "number",
    group: "kb",
    label: "Dung lượng tối đa mỗi file",
    hint: "File nạp lên vượt mức này bị từ chối ngay ở tầng đọc (chưa ghi gì xuống đĩa).",
    min: 1,
    max: 100,
    unit: "MB",
  },
  KB_EXTRACT_TIMEOUT_MS: {
    kind: "number",
    group: "kb",
    label: "Trần thời gian trích xuất một tài liệu",
    hint: "Trích xuất chạy trong một tiến trình phụ riêng, quá mốc này bị dừng cưỡng bức - tài liệu đó không kẹt cả bot nhưng bị coi là một lần thử hỏng.",
    min: 5000,
    max: 600_000,
    unit: "ms",
  },
  KB_EXTRACT_MAX_RAM_MB: {
    kind: "number",
    group: "kb",
    label: "Trần RAM cho một lượt trích xuất",
    hint: "Trần bộ nhớ phần chữ (heap) của tiến trình phụ đọc tài liệu; vượt là nó bị dừng và tài liệu tính một lần thử hỏng. CHỈ NÂNG KHI CÓ TÀI LIỆU THẬT ĐỌC KHÔNG XONG. Bộ nhớ tổng của tiến trình phụ (kể cả PDF) do ô 'Trần bộ nhớ tiến trình đọc tài liệu' chặn.",
    min: 64,
    max: 256,
    unit: "MB",
  },
  ATTACHMENT_EXTRACT_MAX_CHARS: {
    kind: "number",
    group: "attachments",
    label: "Số chữ tối đa đọc từ một tệp",
    hint: "Tệp dài hơn mức này bị cắt và bot được báo là chỉ đọc phần đầu. Chỉ là chữ lưu tạm để bot đọc dần, không phải lượng gửi model mỗi lần.",
    min: 10_000,
    max: 2_000_000,
    unit: "ký tự",
  },
  ATTACHMENT_EXTRACT_TIMEOUT_MS: {
    kind: "number",
    group: "attachments",
    label: "Thời gian tối đa đọc một tệp",
    hint: "Quá thời gian này tiến trình đọc bị dừng (tệp có thể chứa dữ liệu gây treo).",
    min: 5_000,
    max: 600_000,
    unit: "ms",
  },
  ATTACHMENT_PDF_MAX_PAGES: {
    kind: "number",
    group: "attachments",
    label: "Số trang PDF tối đa đọc chữ",
    hint: "PDF dài hơn bị cắt ở trang này (chỉ tính trang có chữ; trang quét theo trần OCR riêng).",
    min: 10,
    max: 2000,
    unit: "trang",
  },
  ATTACHMENT_OCR_MAX_OUTPUT_TOKENS: {
    kind: "number",
    group: "attachments",
    label: "Trần chữ chép ra mỗi trang quét",
    hint: "Model đọc ảnh chép chữ một trang tới mức này thì dừng. Sao kê, bảng dày chữ cần cao; thấp quá thì trang bị cắt và bot được báo là thiếu.",
    min: 1024,
    max: 16_000,
    unit: "token",
  },
  ATTACHMENT_OCR_PREFETCH_PAGES: {
    kind: "number",
    group: "attachments",
    label: "Số trang quét chép sẵn lúc nhận tệp",
    hint: "Tệp quét gửi cho bot được chép chữ sẵn bấy nhiêu trang đầu. Trang sau chỉ chép khi bot cần (ví dụ được nhờ tóm tắt cả tệp). Đặt 0 để chỉ chép khi được hỏi.",
    min: 0,
    max: 20,
    unit: "trang",
  },
  ATTACHMENT_OCR_MAX_PAGES_PER_FILE: {
    kind: "number",
    group: "attachments",
    label: "Số trang quét tối đa mỗi tệp",
    hint: "Tệp quét dài hơn: bot nói rõ chỉ đọc được tới trang này và nhờ người dùng chỉ ra trang cần.",
    min: 1,
    max: 150,
    unit: "trang",
  },
  ATTACHMENT_OCR_MAX_PAGES_PER_HOUR: {
    kind: "number",
    group: "attachments",
    label: "Số trang quét mỗi người mỗi giờ",
    hint: "Chặn một người dội tệp quét hàng trăm trang làm tốn tiền model đọc ảnh. Trang chép lỗi không bị tính.",
    min: 1,
    max: 1000,
    unit: "trang",
  },
  ATTACHMENT_OCR_CONCURRENCY: {
    kind: "number",
    group: "attachments",
    label: "Số trang chép chữ cùng lúc",
    hint: "Nhiều hơn thì tệp quét dài đọc nhanh hơn nhưng dễ chạm giới hạn của nhà cung cấp model. Bị siết nhịp thì bot tự giảm cho phần còn lại của tệp.",
    min: 1,
    max: 16,
    unit: "trang",
  },
  ATTACHMENT_READ_MAX_CHARS: {
    kind: "number",
    group: "attachments",
    label: "Số chữ đưa model mỗi lần đọc tệp",
    hint: "Tệp dài hơn thì bot đọc từng phần. Cao thì ít lượt gọi hơn nhưng mỗi lượt tốn nhiều token hơn.",
    min: 2_000,
    max: 100_000,
    unit: "ký tự",
  },
  ATTACHMENT_RETENTION_DAYS: {
    kind: "number",
    group: "attachments",
    label: "Giữ tệp người dùng gửi",
    hint: "Quá số ngày này (tính từ lúc gửi) bot quên hẳn tệp và nhờ gửi lại. Link tải của Zalo bắt đầu chết sau khoảng 7 ngày nên đặt cao hơn cũng không tải lại được.",
    min: 1,
    max: 30,
    unit: "ngày",
  },
  ATTACHMENT_CACHE_IDLE_HOURS: {
    kind: "number",
    group: "attachments",
    label: "Giữ chữ đã đọc khi không ai hỏi tới",
    hint: "Chữ đọc từ tệp được giữ tạm để trả lời các câu hỏi tiếp theo; mỗi lần đọc lại được gia hạn. Ngưng hỏi lâu hơn mức này thì xóa (tệp có thể chứa sao kê, giấy tờ) - hỏi lại thì bot tự tải và đọc lại.",
    min: 1,
    max: 168,
    unit: "giờ",
  },
  ATTACHMENT_MAX_MB: {
    kind: "number",
    group: "attachments",
    label: "Dung lượng tệp tối đa",
    hint: "Tệp lớn hơn bị từ chối, bot báo rõ con số. Tệp PDF quét được giữ trong bộ nhớ khi đọc: mỗi MB tệp cần thêm khoảng 2,5 MB cho tiến trình đọc tài liệu, nên nâng quá 40 MB thì phải nâng cả trần bộ nhớ tiến trình đọc tài liệu.",
    min: 1,
    max: 60,
    unit: "MB",
  },
  ATTACHMENT_OFFICE_MAX_MB: {
    kind: "number",
    group: "attachments",
    label: "Dung lượng tối đa tệp Word/Excel",
    hint: "Word/Excel nén nên 10 MB đã là rất nhiều chữ; trần riêng thấp hơn PDF để chặn tệp nén phình.",
    min: 1,
    max: 25,
    unit: "MB",
  },
  ATTACHMENT_MAX_FILES_PER_HOUR: {
    kind: "number",
    group: "attachments",
    label: "Số tệp đọc mới mỗi người mỗi giờ",
    hint: "Chặn một người dội tệp làm bận tiến trình đọc tài liệu. Đọc lại tệp đã đọc (còn trong bộ nhớ tạm) không bị tính.",
    min: 1,
    max: 200,
    unit: "tệp",
  },
  ATTACHMENT_OCR_PAGE_TIMEOUT_MS: {
    kind: "number",
    group: "attachments",
    label: "Thời gian tối đa chép chữ một trang",
    hint: "Model đọc ảnh chép một trang quá thời gian này thì bỏ trang đó (không tính suất) và đi tiếp, để một lần treo không làm đứng cả tệp.",
    min: 10_000,
    max: 600_000,
    unit: "ms",
  },
  EXTRACT_MAX_RSS_MB: {
    kind: "number",
    group: "kb",
    label: "Trần bộ nhớ tiến trình đọc tài liệu",
    hint: "Trần bộ nhớ tổng của tiến trình phụ đọc tài liệu (Kho tri thức và tệp người dùng gửi). Vượt mức này tiến trình bị dừng ngay để bot không sập. Máy 768MB chỉ chạy một tiến trình phụ mỗi lúc nên trần cao nhất là 400 - cao hơn nữa là đổi lỗi 'một tài liệu hỏng' thành 'cả bot bị giết'.",
    min: 128,
    max: 400,
    unit: "MB",
  },
  KB_MAX_INGEST_ATTEMPTS: {
    kind: "number",
    group: "kb",
    label: "Số lần thử lại một nguồn trước khi bỏ hẳn",
    hint: "Nguồn làm tiến trình phụ treo/dừng bất thường lặp lại quá số lần này bị đánh dấu Hỏng và ngừng thử tiếp, tránh treo lặp lại vô hạn qua các lần khởi động lại.",
    min: 1,
    max: 5,
  },

  // --- MCP server ngoài ---
  MCP_ENABLED: {
    kind: "boolean",
    group: "mcp",
    label: "Bật MCP client",
    hint: "Cho agent dùng tool từ các MCP server bên ngoài đã gán. Tắt thì bot không nối server nào và không tool ngoài nào xuất hiện, dù đã gán sẵn - không cần xóa từng gán để tắt tạm thời.",
  },
  MCP_CONNECT_TIMEOUT_MS: {
    kind: "number",
    group: "mcp",
    label: "Trần thời gian nối server",
    hint: "Chặn trên cho một lần bắt tay + khám phá tool với 1 server ngoài. Server chậm hoặc offline mà không có trần này sẽ làm bot treo lúc khởi động.",
    min: 1000,
    max: 120_000,
    unit: "ms",
  },
  MCP_TOOL_TIMEOUT_MS: {
    kind: "number",
    group: "mcp",
    label: "Trần một lần gọi tool ngoài",
    hint: "Tool từ server ngoài nằm ngoài tầm kiểm soát của bot nên có trần riêng, độc lập với Trần thời gian mỗi lượt - một tool treo không được giữ cả lượt trả lời.",
    min: 1000,
    max: 300_000,
    unit: "ms",
  },
  MCP_HEALTH_INTERVAL_MS: {
    kind: "number",
    group: "mcp",
    label: "Chu kỳ kiểm tra / nối lại",
    hint: "Bot tự dò lại các server đang lỗi hoặc mất kết nối theo chu kỳ này để phục hồi mà không cần khởi động lại.",
    min: 5000,
    max: 600_000,
    unit: "ms",
  },
  MCP_MAX_RESULT_CHARS: {
    kind: "number",
    group: "mcp",
    label: "Trần chữ kết quả tool ngoài",
    hint: "Cắt bớt kết quả quá dài của một lần gọi tool ngoài. Không có trần thì một kết quả vài MB làm nhà cung cấp model từ chối, hỏng cả lượt trả lời.",
    min: 2000,
    max: 100_000,
    unit: "ký tự",
    hienQuyDoiToken: true,
  },
} as const satisfies Record<string, TuningDef>;

export const TUNING_DEFS: Record<string, TuningDef> = TUNING_BY_KEY;

/** Kiểm tra lúc biên dịch: mọi key phải là biến môi trường có thật */
type _KhopVoiEnv = TuningKey extends keyof typeof env ? true : never;
const _kiemTra: _KhopVoiEnv = true;
void _kiemTra;
