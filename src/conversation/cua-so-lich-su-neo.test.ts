import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Cửa sổ lịch sử neo: lượt chỉ NỐI THÊM sau mốc (router trúng cache tiền tố), mốc dời theo bậc.
let dataDir: string;
let neo: typeof import("./cua-so-lich-su-neo.js");
let store: typeof import("./history-store.js");
let threads: typeof import("./thread-store.js");
let tomTat: typeof import("./thread-summarizer.js");
const N = 4;

before(async () => {
  dataDir = setupTestEnv({ HISTORY_CONTEXT_LIMIT: String(N), SUMMARY_TRIGGER_MESSAGES: "5" });
  neo = await import("./cua-so-lich-su-neo.js");
  store = await import("./history-store.js");
  threads = await import("./thread-store.js");
  tomTat = await import("./thread-summarizer.js");
});
after(async () => {
  (await import("./database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

function taoThread(t: string): void {
  threads.recordThreadActivity({ accountId: "acc", threadId: t, threadType: 0, displayName: "", lastSenderName: "Hải" });
}
const ghi = (t: string, chu: string, role: "user" | "assistant" = "user") => store.appendMessage("acc", t, { role, content: chu, senderName: "Hải" });
const ids = (ds: { id?: number }[]) => ds.map((m) => m.id!);

/** Một lượt chat: tin người dùng (đã ghi lúc nhận) -> đọc lịch sử -> bot trả lời -> bước sau lượt */
function motLuot(t: string, i: number): number[] {
  ghi(t, `hỏi ${i}`);
  const lichSu = ids(neo.layLichSuTheoMoc("acc", t, N, 1));
  ghi(t, `đáp ${i}`, "assistant");
  neo.doiMocSauLuot("acc", t, N);
  return lichSu;
}

describe("cửa sổ lịch sử neo", () => {
  const tamChum = (t: string, nguoi: string, chum: string, viTri: number, tong: number) =>
    store.appendMessage("acc", t, { role: "user", content: "", senderName: nguoi, senderId: nguoi, chumAnh: { id: chum, viTri, tong } });

  it("dời mốc KHÔNG cắt đôi chùm ảnh: chùm lớn hơn N còn đủ mọi tấm ở lượt hỏi tiếp", () => {
    const t = "t-chum-lon";
    taoThread(t);
    ghi(t, "chào");
    ghi(t, "chào bạn", "assistant");
    // 14 tấm: lớn hơn cả trần đọc cũ 3N + dư = 13, không chỉ lớn hơn N
    const cacTam = Array.from({ length: 14 }, (_, i) => tamChum(t, "u1", "C14", i, 14));
    ghi(t, "đây là 14 ảnh");
    ghi(t, "Mình đã xem 14 ảnh.", "assistant");
    neo.doiMocSauLuot("acc", t, N); // 18 tin > 2N=8: dời mốc, tin thứ N mới nhất là một tấm chùm
    assert.equal(neo.docMocLichSu("acc", t), cacTam[0], "mốc lùi về tấm ĐẦU của chùm");
    ghi(t, "ảnh số 1 ghi gì?");
    const lichSu = ids(neo.layLichSuTheoMoc("acc", t, N, 1));
    for (const id of cacTam) assert.ok(lichSu.includes(id), "đủ mọi tấm của chùm");
  });

  it("người khác khai TRÙNG mã chùm không kéo được mốc lùi về tin của họ", () => {
    const t = "t-chum-gia";
    taoThread(t);
    const gia = tamChum(t, "la", "C5", 0, 5);
    for (let i = 0; i < 5; i++) ghi(t, `tin ${i}`);
    const that = Array.from({ length: 5 }, (_, i) => tamChum(t, "u1", "C5", i, 5));
    ghi(t, "đáp", "assistant");
    neo.doiMocSauLuot("acc", t, N);
    const moc = neo.docMocLichSu("acc", t);
    assert.equal(moc, that[0], "chỉ lùi trong chùm của CÙNG người gửi");
    assert.ok(moc > gia);
  });

  it("các lượt liên tiếp chỉ NỐI THÊM; quá 2N thì dời mốc về N sau lượt, rồi lại nối thêm", () => {
    const t = "t-noi-them";
    taoThread(t);
    const cacLuot = Array.from({ length: 12 }, (_, i) => motLuot(t, i));
    let soLanTruot = 0;
    for (let i = 1; i < cacLuot.length; i++) {
      const truoc = cacLuot[i - 1]!;
      const sau = cacLuot[i]!;
      if (sau.slice(0, truoc.length).join() !== truoc.join()) soLanTruot++;
    }
    // 12 lượt x 2 tin = 24 tin, N=4: cửa sổ đi 4 -> 8 rồi dời; mỗi lần dời là MỘT cú trượt
    // N=4, mỗi lượt +2 tin: cửa sổ 1,3,5,7,9 (9 tin = quá 2N -> sau lượt dời về N) rồi lặp 5,7,9
    assert.deepEqual(cacLuot.map((l) => l.length), [1, 3, 5, 7, 9, 5, 7, 9, 5, 7, 9, 5]);
    assert.equal(soLanTruot, 3, "chỉ trượt ở lượt ngay sau mỗi lần dời mốc (cửa sổ N tin mới nhất thì trượt cả 11)");
  });

  it("thread cũ chưa có mốc (cả trăm tin): lượt đầu dời ngay về N tin + tin của lượt", () => {
    const t = "t-cu";
    taoThread(t);
    for (let i = 0; i < 100; i++) ghi(t, `cũ ${i}`);
    const lichSu = neo.layLichSuTheoMoc("acc", t, N, 1);
    assert.equal(lichSu.length, N + 1);
    assert.equal(lichSu.at(-1)!.content, "cũ 99");
    assert.equal(neo.docMocLichSu("acc", t), lichSu[0]!.id);
  });

  it("trong lượt chỉ dời khi dồn quá 3N (nghe thụ động), dưới mức đó giữ mốc", () => {
    const t = "t-don";
    taoThread(t);
    for (let i = 0; i < N; i++) ghi(t, `a ${i}`);
    const dau = neo.layLichSuTheoMoc("acc", t, N, 0);
    const moc = neo.docMocLichSu("acc", t);
    for (let i = 0; i < 2 * N; i++) ghi(t, `b ${i}`);
    const sau = neo.layLichSuTheoMoc("acc", t, N, 0);
    assert.equal(neo.docMocLichSu("acc", t), moc);
    assert.deepEqual(ids(sau).slice(0, dau.length), ids(dau), "3N tin: vẫn nối thêm");
    for (let i = 0; i < N; i++) ghi(t, `c ${i}`);
    assert.equal(neo.layLichSuTheoMoc("acc", t, N, 0).length, N, "quá 3N: dời về N");
  });

  it("mốc trỏ tin đã bị xóa: vẫn lấy đúng phần còn lại sau mốc", async () => {
    const t = "t-mo-coi";
    taoThread(t);
    for (let i = 0; i < 3 * N; i++) ghi(t, `x ${i}`);
    neo.doiMocSauLuot("acc", t, N);
    const moc = neo.docMocLichSu("acc", t);
    (await import("./database.js")).db.prepare("DELETE FROM messages WHERE id = ?").run(moc);
    const lichSu = neo.layLichSuTheoMoc("acc", t, N, 0);
    assert.equal(lichSu.length, N - 1);
    assert.ok(lichSu.every((m) => m.id! > moc));
  });

  it("tóm tắt phủ ĐÚNG phần trước mốc, và dời mốc cùng lúc với tóm tắt", async () => {
    const t = "t-tom-tat";
    taoThread(t);
    for (let i = 0; i < 3 * N; i++) ghi(t, `y ${i}`);
    let backlogDaTomTat = "";
    const ok = await tomTat.maybeSummarizeThread("acc", t, async (prompt) => {
      backlogDaTomTat = prompt;
      return { text: "tóm tắt", truncated: false };
    });
    assert.equal(ok, true);
    const moc = neo.docMocLichSu("acc", t);
    const conLai = store.getRecentMessages("acc", t, 100, moc);
    assert.equal(conLai.length, N, "mốc dời về N tin");
    assert.equal(threads.getThreadSummary("acc", t).coversTo, moc - 1, "tóm tắt phủ tới ngay trước mốc");
    assert.match(backlogDaTomTat, /y 7/);
    assert.doesNotMatch(backlogDaTomTat, /y 8/, "tin trong cửa sổ không bị tóm tắt");
  });

  it("mốc cũ hơn tin thứ N mới nhất: bộ tóm tắt dừng ở MỐC, không gom tin còn nằm trong cửa sổ", () => {
    const t = "t-tom-tat-moc";
    taoThread(t);
    for (let i = 0; i < 3 * N; i++) ghi(t, `w ${i}`);
    neo.doiMocSauLuot("acc", t, N);
    const moc = neo.docMocLichSu("acc", t);
    for (let i = 0; i < N; i++) ghi(t, `v ${i}`); // cửa sổ 2N tin, chưa quá 2N nên mốc giữ nguyên
    assert.equal(neo.doiMocSauLuot("acc", t, N), moc);
    const { backlog } = tomTat.collectSummaryBacklog("acc", t);
    assert.ok(backlog.length > 0 && backlog.every((r) => r.id < moc), "chỉ gom tin TRƯỚC mốc");
  });

  it("xóa ngữ cảnh thread thì đặt lại mốc", async () => {
    const t = "t-xoa";
    taoThread(t);
    for (let i = 0; i < 3 * N; i++) ghi(t, `z ${i}`);
    neo.doiMocSauLuot("acc", t, N);
    assert.ok(neo.docMocLichSu("acc", t) > 0);
    (await import("./wipe-thread-context.js")).xoaNguCanhThread("acc", t);
    assert.equal(neo.docMocLichSu("acc", t), 0);
  });
});
