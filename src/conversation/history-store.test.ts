import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// history-store mở SQLite ngay lúc import theo DATA_DIR trong env, nên phải
// setupTestEnv() (trỏ vào thư mục tạm) rồi mới import động.
const MAX_PER_THREAD = 25;

let dataDir: string;
let store: typeof import("./history-store.js");
let database: typeof import("./database.js");

before(async () => {
  dataDir = setupTestEnv({
    HISTORY_MAX_MESSAGES_PER_THREAD: String(MAX_PER_THREAD),
    HISTORY_CONTEXT_LIMIT: "20",
  });
  store = await import("./history-store.js");
  database = await import("./database.js");
});

/**
 * Đánh dấu bản tóm tắt đã phủ TỚI HẾT tin hiện có - prune chỉ được xóa phần đã
 * phủ, nên các ca đo "giữ đúng cap" phải tóm tắt xong trước đã.
 */
function daTomTatHet(accountId: string, threadId: string): void {
  database.db
    .prepare(
      `INSERT INTO threads (account_id, thread_id, thread_type, summary_covers_to_message_id)
       VALUES (?, ?, 0, (SELECT COALESCE(MAX(id), 0) FROM messages WHERE account_id = ? AND thread_id = ?))
       ON CONFLICT(account_id, thread_id) DO UPDATE SET summary_covers_to_message_id = excluded.summary_covers_to_message_id`,
    )
    .run(accountId, threadId, accountId, threadId);
}

after(() => {
  store.closeHistoryStore();
  cleanupTestEnv(dataDir);
});

/** Đọc toàn bộ tin còn lại của thread - limit lớn hơn cap để thấy cả phần thừa */
function readAll(accountId: string, threadId: string) {
  return store.getRecentMessages(accountId, threadId, MAX_PER_THREAD * 10);
}

describe("history-store", () => {
  it("trả tin theo thứ tự thời gian cũ -> mới", () => {
    store.appendMessage("acc-1", "t-thutu", { role: "user", content: "một", senderName: "Hải" });
    store.appendMessage("acc-1", "t-thutu", { role: "assistant", content: "hai" });
    store.appendMessage("acc-1", "t-thutu", { role: "user", content: "ba", senderName: "Hải" });

    const rows = readAll("acc-1", "t-thutu");
    assert.deepEqual(rows.map((r) => r.content), ["một", "hai", "ba"]);
    assert.deepEqual(rows.map((r) => r.role), ["user", "assistant", "user"]);
  });

  it("giữ senderName của user, để trống với assistant", () => {
    store.appendMessage("acc-1", "t-ten", { role: "user", content: "hỏi", senderName: "Minh Triết" });
    store.appendMessage("acc-1", "t-ten", { role: "assistant", content: "đáp" });

    const rows = readAll("acc-1", "t-ten");
    assert.equal(rows[0]!.senderName, "Minh Triết");
    assert.equal(rows[1]!.senderName, undefined);
  });

  it("limit lấy đúng N tin mới nhất chứ không phải N tin đầu", () => {
    for (let i = 1; i <= 10; i++) {
      store.appendMessage("acc-1", "t-limit", { role: "user", content: `tin-${i}` });
    }

    const rows = store.getRecentMessages("acc-1", "t-limit", 3);
    assert.deepEqual(rows.map((r) => r.content), ["tin-8", "tin-9", "tin-10"]);
  });

  it("prune giữ đúng cap tin mới nhất khi thread vượt giới hạn (phần cũ đã được tóm tắt)", () => {
    const total = MAX_PER_THREAD + 15;
    for (let i = 1; i < total; i++) {
      store.appendMessage("acc-1", "t-prune", { role: "user", content: `tin-${i}` });
    }
    daTomTatHet("acc-1", "t-prune");
    store.appendMessage("acc-1", "t-prune", { role: "user", content: `tin-${total}` });

    const rows = readAll("acc-1", "t-prune");
    assert.equal(rows.length, MAX_PER_THREAD);
    // Phần bị xóa phải là phần cũ nhất
    assert.equal(rows[0]!.content, `tin-${total - MAX_PER_THREAD + 1}`);
    assert.equal(rows[rows.length - 1]!.content, `tin-${total}`);
  });

  it("tin bản tóm tắt CHƯA phủ thì không bị xóa dù vượt cap - nhóm nói nhiều giữa hai lần bot trả lời", () => {
    // Phủ tới tin thứ 5, rồi nhóm nói thêm 30 tin (> cap 25) khi bot im
    for (let i = 1; i <= 5; i++) store.appendMessage("acc-1", "t-chua-phu", { role: "user", content: `tin-${i}` });
    daTomTatHet("acc-1", "t-chua-phu");
    for (let i = 6; i <= 35; i++) store.appendMessage("acc-1", "t-chua-phu", { role: "user", content: `tin-${i}` });

    const rows = readAll("acc-1", "t-chua-phu");
    assert.equal(rows[0]!.content, "tin-6", "chỉ phần đã phủ (tin 1-5) được xóa, tin chưa phủ còn đủ để tóm tắt");
    assert.equal(rows.length, 30);
  });

  it("vẫn có trần cứng 2x cap - thread bot không bao giờ trả lời không phình vô hạn", () => {
    for (let i = 1; i <= MAX_PER_THREAD * 3; i++) {
      store.appendMessage("acc-1", "t-tran-cung", { role: "user", content: `tin-${i}` });
    }
    const rows = readAll("acc-1", "t-tran-cung");
    assert.equal(rows.length, MAX_PER_THREAD * 2);
    assert.equal(rows.at(-1)!.content, `tin-${MAX_PER_THREAD * 3}`);
  });

  it("thread chưa đủ cap thì không bị xóa gì", () => {
    for (let i = 1; i <= 5; i++) {
      store.appendMessage("acc-1", "t-it", { role: "user", content: `tin-${i}` });
    }

    assert.equal(readAll("acc-1", "t-it").length, 5);
  });

  it("prune chỉ đụng thread vừa ghi, không đụng thread khác", () => {
    store.appendMessage("acc-1", "t-yen", { role: "user", content: "để yên" });

    for (let i = 1; i < MAX_PER_THREAD + 10; i++) {
      store.appendMessage("acc-1", "t-on", { role: "user", content: `tin-${i}` });
    }
    daTomTatHet("acc-1", "t-on");
    store.appendMessage("acc-1", "t-on", { role: "user", content: "tin cuối" });

    assert.equal(readAll("acc-1", "t-yen").length, 1);
    assert.equal(readAll("acc-1", "t-on").length, MAX_PER_THREAD);
  });

  it("thread trùng id ở account khác được tính riêng", () => {
    store.appendMessage("acc-1", "t-chung", { role: "user", content: "của acc-1" });
    store.appendMessage("acc-2", "t-chung", { role: "user", content: "của acc-2" });

    const acc1 = readAll("acc-1", "t-chung");
    const acc2 = readAll("acc-2", "t-chung");
    assert.deepEqual(acc1.map((r) => r.content), ["của acc-1"]);
    assert.deepEqual(acc2.map((r) => r.content), ["của acc-2"]);
  });

  it("images ghi kèm tin thì đọc lại nguyên vẹn, tin không ảnh trả undefined", () => {
    store.appendMessage("acc-1", "t-anh", {
      role: "user",
      content: "xem ảnh [gửi kèm 2 ảnh]",
      images: ["media/acc-1/t-anh/m1-0.jpg", "media/acc-1/t-anh/m1-1.png"],
    });
    store.appendMessage("acc-1", "t-anh", { role: "assistant", content: "ảnh đẹp" });

    const rows = readAll("acc-1", "t-anh");
    assert.deepEqual(rows[0]!.images, [
      "media/acc-1/t-anh/m1-0.jpg",
      "media/acc-1/t-anh/m1-1.png",
    ]);
    assert.equal(rows[1]!.images, undefined);
  });

  it("setMessageImages gắn ảnh vào tin đã ghi qua id (passive listen tải ảnh xong muộn)", () => {
    const rowId = store.appendMessage("acc-1", "t-muon", {
      role: "user",
      content: "[ảnh]",
    });
    store.setMessageImages(rowId, ["media/acc-1/t-muon/m9-0.webp"]);

    const rows = readAll("acc-1", "t-muon");
    assert.deepEqual(rows[0]!.images, ["media/acc-1/t-muon/m9-0.webp"]);
  });

});

/**
 * Tin đến từ Zalo được ghi ở CUỐI lượt, nên để DB tự sinh `created_at` là lấy
 * giờ KẾT THÚC lượt - lượt 249 giây làm mốc lệch 4 phút so với lúc người ta bấm
 * gửi. Mà chính mốc này là nhãn `[dd/mm hh:mm]` model đọc.
 */
describe("history-store - chùm ảnh", () => {
  it("lưu và đọc lại vị trí trong chùm; tin không thuộc chùm thì không có trường", () => {
    store.appendMessage("acc-1", "t-chum", { role: "user", content: "[gửi kèm 1 ảnh]", chumAnh: { id: "C7", viTri: 4, tong: 12 } });
    store.appendMessage("acc-1", "t-chum", { role: "user", content: "chép giúp" });
    const [a, b] = store.getRecentMessages("acc-1", "t-chum", 10);
    assert.deepEqual(a!.chumAnh, { id: "C7", viTri: 4, tong: 12 });
    assert.equal("chumAnh" in b!, false);
  });
});

describe("history-store - created_at tường minh", () => {
  it("truyền createdAt thì lưu ĐÚNG giá trị đó, không phải giờ ghi", () => {
    const guiLuc = "2026-08-07T16:30:00.000Z";
    store.appendMessage("acc-1", "t-createdat", {
      role: "user",
      content: "tin gửi lúc 16:30 UTC",
      senderName: "Hải",
      createdAt: guiLuc,
    });

    assert.equal(readAll("acc-1", "t-createdat")[0]!.createdAt, guiLuc);
  });

  it("bỏ trống createdAt thì DB tự sinh giờ hiện tại - đường cũ không đổi", () => {
    const truoc = Date.now();
    store.appendMessage("acc-1", "t-createdat-mac-dinh", { role: "user", content: "x" });
    const sau = Date.now();

    const ghiLuc = Date.parse(readAll("acc-1", "t-createdat-mac-dinh")[0]!.createdAt!);
    assert.ok(Number.isFinite(ghiLuc), "phải là mốc thời gian đọc được");
    // Nới 1 giây mỗi đầu: SQLite `strftime('now')` và Date.now() không cùng
    // một đồng hồ tới từng milli
    assert.ok(ghiLuc >= truoc - 1000 && ghiLuc <= sau + 1000, "phải nằm quanh lúc gọi");
  });

  it("thứ tự đọc ra theo id, KHÔNG theo created_at - tin cũ ghi sau vẫn nằm sau", () => {
    // Ca thật: listener nối lại sau khi mất mạng, nhận một loạt tin cũ. Sắp xếp
    // theo created_at sẽ trộn chúng vào giữa cuộc trò chuyện đang diễn ra.
    store.appendMessage("acc-1", "t-thutu-id", { role: "user", content: "mới", createdAt: "2026-08-07T16:00:00.000Z" });
    store.appendMessage("acc-1", "t-thutu-id", { role: "user", content: "cũ hơn", createdAt: "2026-08-07T10:00:00.000Z" });

    assert.deepEqual(
      readAll("acc-1", "t-thutu-id").map((m) => m.content),
      ["mới", "cũ hơn"],
    );
  });
});
