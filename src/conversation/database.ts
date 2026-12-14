import path from "node:path";
// Dùng SQLite built-in của Node (>= 22.13) - không cần native build (better-sqlite3
// yêu cầu Visual Studio Build Tools trên Windows). 1 connection dùng chung cho
// mọi store (history/thread/contact/usage) - node:sqlite là sync nên không cần pool.
import { DatabaseSync } from "node:sqlite";
import { dataDir } from "../config/env.js";
import { taoBangKnowledgeBase } from "../knowledge/kb-schema.js";
import { goToolDaBoKhoiDanhSachTat } from "./go-tool-da-bo-khoi-danh-sach-tat.js";
import { taoBangMcp } from "../mcp/mcp-schema.js";
import { taoBangFriendRequests } from "./friend-schema.js";
import { taoBangVerbatimNotes } from "./verbatim-note-schema.js";
import { taoBangTepDinhKem } from "../attachments/attachment-schema.js";

export const db = new DatabaseSync(path.join(dataDir, "zalo-agent.db"));
db.exec("PRAGMA journal_mode = WAL;");
/**
 * `NORMAL` chứ không phải mặc định `FULL`.
 *
 * `node:sqlite` chạy ĐỒNG BỘ trong tiến trình một luồng, nên mỗi lần ghi là
 * chặn cả bot: không nhận tin mới, không chạy lượt nào khác, không phục vụ
 * dashboard. `FULL` bắt fsync ở MỌI commit, và đo thật trên máy dev:
 *
 *     synchronous=FULL      1.884 us / INSERT
 *     synchronous=NORMAL       37 us / INSERT
 *
 * Gấp 50 lần, và mỗi lượt trả lời ghi vài dòng (tin đến, tin trả lời, usage,
 * trace). Nhiều hội thoại nhắn cùng lúc thì các lần chặn đó cộng dồn.
 *
 * Đánh đổi: đi kèm WAL, `NORMAL` vẫn an toàn tuyệt đối khi tiến trình chết
 * (crash, kill, hết bộ nhớ) - WAL còn nguyên và phục hồi đủ. Chỉ khi MẤT ĐIỆN
 * đột ngột hay OS sập mới có thể mất vài giao dịch cuối. DB không bao giờ hỏng
 * ở cả hai mức. Với bot chat cá nhân, mất vài tin cuối lúc cúp điện là chấp
 * nhận được; treo cả bot 2ms mỗi lần ghi thì không.
 */
db.exec("PRAGMA synchronous = NORMAL;");

runMigrations();

function runMigrations(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      sender_name TEXT,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_messages_account_thread
      ON messages (account_id, thread_id, id);

    CREATE TABLE IF NOT EXISTS threads (
      account_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      thread_type INTEGER NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      bot_enabled INTEGER NOT NULL DEFAULT 1,
      message_count INTEGER NOT NULL DEFAULT 0,
      last_message_at TEXT,
      last_sender_name TEXT,
      PRIMARY KEY (account_id, thread_id)
    );

    CREATE TABLE IF NOT EXISTS contacts (
      account_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL DEFAULT '',
      first_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_seen TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      message_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (account_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS runtime_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    -- Não của bot: persona + model override, gắn vào account qua accounts.agent_id.
    -- DB là source of truth (config/accounts.json chỉ seed 1 lần đầu).
    CREATE TABLE IF NOT EXISTS agents (
      id TEXT PRIMARY KEY,
      icon TEXT NOT NULL DEFAULT '🤖',
      name TEXT NOT NULL,
      persona TEXT NOT NULL DEFAULT '',
      model_provider TEXT,
      model_name TEXT,
      max_steps INTEGER,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    -- Tài khoản Zalo (kênh): policies + gắn não. N account dùng chung 1 agent được.
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1,
      agent_id TEXT NOT NULL,
      allowlist_mode TEXT NOT NULL DEFAULT 'all' CHECK (allowlist_mode IN ('all', 'list')),
      allowlist_user_ids TEXT NOT NULL DEFAULT '[]',
      group_require_mention INTEGER NOT NULL DEFAULT 1,
      respond_to_groups INTEGER NOT NULL DEFAULT 1,
      group_passive_listen INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );

    -- Memory lớp 3: fact bền do agent tự lưu qua tool save_memory.
    -- learned_in_group quyết định quy tắc inject bất đối xứng (private không ra public)
    CREATE TABLE IF NOT EXISTS memories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      subject_id TEXT NOT NULL,
      content TEXT NOT NULL,
      learned_in_thread_id TEXT NOT NULL,
      learned_in_group INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_memories_account_subject
      ON memories (account_id, subject_id, id);

    -- Phiên đăng nhập dashboard. Có bản ghi thật thì logout mới thu hồi được
    -- (token HMAC stateless không xóa được), và password_fingerprint cho phép
    -- đổi DASHBOARD_PASSWORD là mọi phiên cũ hết hiệu lực ngay.
    CREATE TABLE IF NOT EXISTS dashboard_sessions (
      id TEXT PRIMARY KEY,
      secret_hash TEXT NOT NULL,
      password_fingerprint TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_turns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      steps INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_agent_turns_account_created
      ON agent_turns (account_id, created_at);

    -- Trace từng step của lượt agent: model nói gì, gọi tool nào với tham số
    -- gì, provider cảnh báo gì. Không có bảng này thì bot trả lời sai chỉ còn
    -- cách suy luận ngược từ câu lỗi (đã dính vụ dò vé số và vụ imageIndex).
    -- Bảng này phình nhanh nhất trong DB nên có dọn theo AGENT_TRACE_RETENTION_DAYS.
    CREATE TABLE IF NOT EXISTS agent_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      turn_id INTEGER NOT NULL,
      step_number INTEGER NOT NULL,
      text TEXT NOT NULL DEFAULT '',
      reasoning TEXT NOT NULL DEFAULT '',
      tool_calls TEXT NOT NULL DEFAULT '[]',
      tool_results TEXT NOT NULL DEFAULT '[]',
      finish_reason TEXT NOT NULL DEFAULT '',
      warnings TEXT NOT NULL DEFAULT '[]',
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    CREATE INDEX IF NOT EXISTS idx_agent_steps_turn ON agent_steps (turn_id, step_number);
    CREATE INDEX IF NOT EXISTS idx_agent_steps_created ON agent_steps (created_at);

    -- Lịch hẹn: trạng thái HIỆN TẠI của từng job (bot tự nhắn theo lịch).
    -- Tách khỏi scheduled_job_runs (bảng NGAY DƯỚI) vì last_status ở đây chỉ
    -- nói lần chạy CUỐI - job hỏng 5 lần rồi lần 6 chạy được sẽ trông khoẻ
    -- mạnh hoàn hảo nếu không có log riêng kể lại từng lần.
    CREATE TABLE IF NOT EXISTS scheduled_jobs (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      thread_type INTEGER NOT NULL,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('message', 'agent')),
      payload TEXT NOT NULL,
      schedule_kind TEXT NOT NULL CHECK (schedule_kind IN ('once', 'every', 'cron')),
      run_at TEXT,
      every_minutes INTEGER,
      cron_expr TEXT,
      -- Rỗng = hiểu theo BOT_TIMEZONE tại thời điểm CHẠY (đổi cấu hình là job
      -- đổi theo ngay); có giá trị = job pin cứng đúng zone này bất kể sau
      -- này BOT_TIMEZONE đổi ra sao.
      timezone TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      next_run_at TEXT,
      last_run_at TEXT,
      last_status TEXT,
      last_error TEXT,
      run_count INTEGER NOT NULL DEFAULT 0,
      -- NULL = vô hạn; 'once' mặc định 1. Chạm mức này thì enabled=0 và
      -- next_run_at=NULL nhưng GIỮ NGUYÊN row - xoá hẳn (như Hermes/goclaw)
      -- làm lời nhắc đã hẹn biến mất không dấu vết.
      max_runs INTEGER,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
    -- Vòng tick quét job đến hạn: WHERE enabled = 1 AND next_run_at <= now
    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_due ON scheduled_jobs (enabled, next_run_at);
    -- Tool list/cancel/update chỉ được thấy job của đúng (account, thread) đang chat
    CREATE INDEX IF NOT EXISTS idx_scheduled_jobs_thread ON scheduled_jobs (account_id, thread_id);

    -- Sổ ghi ĐÃ XẢY RA GÌ ở từng lần job chạy - khác scheduled_jobs.last_status
    -- vốn chỉ nói lần cuối. turn_id nối sang agent_turns cho job kind='agent',
    -- bấm thẳng sang trang Trace khi cần biết vì sao job trả lời sai.
    CREATE TABLE IF NOT EXISTS scheduled_job_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      turn_id INTEGER,
      status TEXT NOT NULL CHECK (status IN ('running', 'ok', 'silent', 'skipped', 'error', 'interrupted')),
      detail TEXT NOT NULL DEFAULT '',
      delivered_chars INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      finished_at TEXT
    );
    -- Lịch sử của 1 job, mới nhất trước; dọn quá SCHEDULER_RUN_LOG_KEEP theo job_id
    CREATE INDEX IF NOT EXISTS idx_scheduled_job_runs_job ON scheduled_job_runs (job_id, id DESC);

    -- Đếm tin CHỦ ĐỘNG đã gửi mỗi (account, thread, ngày VN) cho trần
    -- SCHEDULER_MAX_PROACTIVE_PER_DAY - bền qua restart. CỐ Ý không đếm từ
    -- scheduled_job_runs: bảng đó bị prune xuống SCHEDULER_RUN_LOG_KEEP dòng
    -- MỖI JOB ngay mỗi lần mở lượt, nên 1 job dày (vd every 5 phút) làm dòng
    -- 'ok' buổi sáng bị xoá trong vài giờ - đếm lại tụt về 0 giữa ngày.
    CREATE TABLE IF NOT EXISTS proactive_send_counters (
      account_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      day_key TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      notice_sent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (account_id, thread_id, day_key)
    );

    -- Mốc lấy bù tin lỡ (cmd 510 tin 1-1 / 511 tin nhóm): id việc mới nhất của
    -- hàng chờ Zalo mà bot đã có, để lần kết nối sau xin TỪ đó. Xem
    -- src/conversation/offline-replay-cursor-store.ts.
    CREATE TABLE IF NOT EXISTS offline_replay_cursors (
      account_id TEXT NOT NULL,
      queue TEXT NOT NULL,
      last_id TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      PRIMARY KEY (account_id, queue)
    );
  `);

  // Kho tri thức (nguồn -> đoạn -> FTS5 -> gán agent) - lược đồ riêng vì có
  // bảng ẢO fts5, khai chung trong template string trên sẽ lẫn với các bảng
  // thường và khó soát khi sửa sau này.
  taoBangKnowledgeBase(db);

  // Yêu cầu kết bạn ĐẾN đang chờ (tab Bạn bè). Bảng riêng vì zca-js không có API
  // list request đến - chỉ bắt được qua sự kiện listener rồi lưu ở đây.
  taoBangFriendRequests(db);

  // MCP client: server ngoài (mcp_servers) + gán theo agent (agent_mcp_servers,
  // default-deny). Xem src/mcp/mcp-schema.ts.
  taoBangMcp(db);

  // Ghi chú NGUYÊN VĂN (tool verbatim_note) - tách khỏi `memories`, lý do ở
  // verbatim-note-schema.ts.
  taoBangVerbatimNotes(db);

  // Tệp người dùng gửi (share.file): metadata + cache chữ hạn trượt - xem
  // src/attachments/attachment-schema.ts.
  taoBangTepDinhKem(db);
  // DB tạo trước khi có tính năng nghe lời thoại: thêm cột phân loại (NULL = tài liệu)
  addColumnIfMissing("tep_dinh_kem", "loai", "TEXT");

  // Tool CHẠY LỖI: AI SDK để chúng ở content dạng tool-error, không vào
  // toolResults, nên trước cột này mọi lần tool hỏng đều mất tăm khỏi trace.
  addColumnIfMissing("agent_steps", "tool_errors", "TEXT NOT NULL DEFAULT '[]'");

  // Lần chạy thứ mấy trong cùng lượt. Không có cột này thì trace của lượt có
  // retry đọc ra 1,1,2,2,3,3 và trông y hệt model lặp vô hạn. Mặc định 1 để
  // mọi dòng ghi trước đây vẫn hợp lệ.
  addColumnIfMissing("agent_steps", "attempt", "INTEGER NOT NULL DEFAULT 1");

  // Mức suy nghĩ riêng cho từng agent (NULL = theo mức mặc định chung)
  addColumnIfMissing("agents", "reasoning_effort", "TEXT");

  // DB tạo trước khi có cột sender_id: ALTER thêm (nullable - tin cũ không có id)
  addColumnIfMissing("messages", "sender_id", "TEXT");
  // Ảnh kèm tin nhắn: JSON array đường dẫn file trong data/media (tương đối DATA_DIR)
  // để lượt sau nạp lại cho model xem; NULL = tin không có ảnh
  addColumnIfMissing("messages", "images", "TEXT");
  // Mã tin Zalo của tin ĐẾN, để khử trùng: tin lỡ được Zalo gửi lại qua hàng
  // chờ lấy bù (cmd 510/511) có thể trùng tin đã tới trực tiếp. NULL ở mọi dòng
  // ghi trước khi có cột này và ở dòng của bot.
  addColumnIfMissing("messages", "msg_id", "TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS idx_messages_msg_id ON messages (account_id, thread_id, msg_id)");
  // Tin tới lúc hệ thống bot gián đoạn (lấy bù tin lỡ): 1, còn lại NULL. Dòng lịch
  // sử được dán nhãn để các lượt sau không tưởng bot đã quên (xem NHAN_DEN_TRE).
  addColumnIfMissing("messages", "den_tre", "INTEGER");
  // Định dạng chữ (màu, đậm, tiêu đề) của tin - JSON `[{start,len,st}]` trên đúng
  // `content`, NULL khi không có. `content` giữ chữ trơn (dashboard, tìm kiếm, khớp
  // nguyên văn không đổi). Xem `zalo/kieu-chu-zalo.ts`.
  addColumnIfMissing("messages", "dinh_dang", "TEXT");
  // Tin TRẢ LỜI một tin khác: JSON `TrichDan` (tin gốc, người viết, giờ) - NULL với tin thường.
  // Cột riêng chứ không nhét vào `content`, cùng lý do `dinh_dang`. Xem `zalo/zalo-reply-quote-in.ts`.
  addColumnIfMissing("messages", "trich_dan", "TEXT");
  // Tấm thứ mấy của chùm ảnh nào ({id,viTri,tong}) - dòng lịch sử mang cùng nhãn "ảnh 3/12" như lúc tin mới tới
  addColumnIfMissing("messages", "chum_anh", "TEXT");
  // Dữ liệu HIỂN THỊ tin đến cho trang Sessions (ảnh, thẻ tệp, video, link, danh thiếp): JSON
  // `HienThiTin`, NULL với tin chữ thường và mọi dòng cũ. Model KHÔNG đọc cột này. Xem `zalo/hien-thi-tin-den.ts`.
  addColumnIfMissing("messages", "hien_thi", "TEXT");
  // Memory lớp 2: rolling summary per thread
  addColumnIfMissing("threads", "summary", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing("threads", "summary_covers_to_message_id", "INTEGER NOT NULL DEFAULT 0");

  // Số lần ngữ cảnh của thread bị xóa sạch. Vào khóa phiên gửi router
  // (`cache-session-id.ts`) để lần xóa nào cũng mở một phiên MỚI - cùng cách
  // goclaw gọi `ResetCLISession` và Hermes xoay `session_id` khi /reset. Không
  // xoay thì router vẫn coi đây là phiên cũ và giữ tiền tố đã cache của cuộc
  // trò chuyện vừa bị xóa. Mặc định 0 để mọi thread cũ giữ nguyên khóa đang có.
  addColumnIfMissing("threads", "context_epoch", "INTEGER NOT NULL DEFAULT 0");
  // Mốc đầu cửa sổ lịch sử gửi model (id tin): lượt chỉ NỐI THÊM vào sau mốc để router trúng cache
  // tiền tố cả phần ảnh; dời mốc theo bậc - xem `cua-so-lich-su-neo.ts`. 0 = chưa đặt
  addColumnIfMissing("threads", "history_anchor_id", "INTEGER NOT NULL DEFAULT 0");

  // Bỏ model phụ mô tả ảnh (model chính đọc pixel thẳng): dọn bảng cache mô tả và cấu hình của nó.
  // Xóa CẢ dòng API key - không để secret mồ côi trong DB. Idempotent: chạy lại không làm gì.
  db.exec("DROP TABLE IF EXISTS image_descriptions");
  db.exec("DELETE FROM runtime_settings WHERE key IN ('vision_sidecar_base_url', 'vision_sidecar_model', 'vision_sidecar_api_key')");

  // Phản hồi tức thì: thả reaction + báo "đang nhập" khi bot bắt đầu xử lý
  addColumnIfMissing("accounts", "auto_react_enabled", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing("accounts", "auto_react_icon", "TEXT NOT NULL DEFAULT 'heart'");
  addColumnIfMissing("accounts", "typing_indicator_enabled", "INTEGER NOT NULL DEFAULT 1");
  // Trang Tools: JSON array key tool bị tắt per account (rỗng = bật hết).
  // Lưu danh sách TẮT thay vì BẬT để tool mới thêm vào code tự bật cho account cũ.
  addColumnIfMissing("accounts", "disabled_tools", "TEXT NOT NULL DEFAULT '[]'");

  // Tab Bạn bè: tự động chấp nhận yêu cầu kết bạn. Mặc định TẮT (0) - manual là
  // lõi. Khi bật, vòng quét accept request đã chờ quá `delay_minutes` phút (mặc
  // định 1). Chỉ có ý nghĩa với kênh cá nhân.
  addColumnIfMissing("accounts", "auto_accept_friends", "INTEGER NOT NULL DEFAULT 0");
  addColumnIfMissing("accounts", "auto_accept_friend_delay_minutes", "INTEGER NOT NULL DEFAULT 1");

  // Loại KÊNH của tài khoản: "ca_nhan" (zca-js, giao thức đảo ngược) hoặc
  // "bot" (Zalo Bot API chính thức). Mặc định "ca_nhan" để mọi dòng đã có từ
  // trước giữ nguyên hành vi - đây là loại duy nhất tồn tại trước cột này.
  addColumnIfMissing("accounts", "loai", "TEXT NOT NULL DEFAULT 'ca_nhan'");
  // Token bot, MÃ HÓA bằng cùng khóa với cookie Zalo (credential-encryption).
  // Rỗng với tài khoản cá nhân.
  addColumnIfMissing("accounts", "bot_token_enc", "TEXT NOT NULL DEFAULT ''");

  // Lớp tool THỨ HAI, theo agent - GIAO với lớp account ở trên, không thay thế.
  // Agent khai NĂNG LỰC (agent này biết làm gì), account áp CHÍNH SÁCH (nick này
  // được phép gì); tool dùng được là phần không bên nào tắt. Nhờ vậy thêm một
  // agent mới không bao giờ nới rộng được quyền của một nick.
  //
  // Cũng lưu danh sách TẮT vì đúng lý do của dòng trên: làm danh sách BẬT thì
  // tool mới thêm vào code sẽ không tự có cho agent cũ.
  addColumnIfMissing("agents", "disabled_tools", "TEXT NOT NULL DEFAULT '[]'");
  // Tool đã xóa cùng model phụ đọc ảnh còn nằm trong danh sách tắt cũ thì trang sửa agent/account bị 400
  goToolDaBoKhoiDanhSachTat(db);

  // Trần token riêng cho agent này (NULL = theo LLM_CONTEXT_WINDOW ở Cấu hình).
  // Phải nằm ở agent chứ không chỉ ở cấu hình chung: trần phụ thuộc CỬA SỔ của
  // model, mà model đặt được theo từng agent.
  addColumnIfMissing("agents", "context_window", "INTEGER");

  // Lượt do lịch hẹn tự bắn (source='schedule') khác lượt trả lời tin nhắn
  // (source='message') - Overview và trang Trace cần phân biệt được "có người
  // đang chat" với "job tự chạy lúc 3 giờ sáng". Mặc định 'message' để mọi
  // lượt ghi TRƯỚC khi có scheduler vẫn đúng nghĩa, không cần backfill.
  addColumnIfMissing("agent_turns", "source", "TEXT NOT NULL DEFAULT 'message'");

  // Đếm số lần THỬ GỬI THẤT BẠI LIÊN TIẾP (delivery-attempt-store.ts) - job
  // gửi hỏng chỉ bị tiêu suất chạy sau khi chạm MAX_DELIVERY_ATTEMPTS, không
  // phải ngay lần đầu (bất biến "chưa từng gửi được thì không coi là đã
  // chạy"). Mặc định 0 để mọi job cũ coi như chưa từng thử hỏng lần nào.
  addColumnIfMissing("scheduled_jobs", "delivery_attempts", "INTEGER NOT NULL DEFAULT 0");
}

function addColumnIfMissing(table: string, column: string, definition: string): void {
  const cols = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function closeDatabase(): void {
  db.close();
}
