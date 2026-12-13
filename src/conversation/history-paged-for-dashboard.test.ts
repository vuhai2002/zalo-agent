import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

/** Đường đọc của trang Sessions: đủ dữ liệu để dựng tin như Zalo, tin cũ vẫn đọc được */

let dataDir: string;
let store: typeof import("./history-store.js");
let paged: typeof import("./history-paged-for-dashboard.js");
let ghiTinDen: typeof import("../zalo/record-incoming-message.js");
let parser: typeof import("../zalo/zalo-message-parser.js");

before(async () => {
  dataDir = setupTestEnv();
  store = await import("./history-store.js");
  paged = await import("./history-paged-for-dashboard.js");
  ghiTinDen = await import("../zalo/record-incoming-message.js");
  parser = await import("../zalo/zalo-message-parser.js");
});

after(() => {
  store.closeHistoryStore();
  cleanupTestEnv(dataDir);
});

const ACC = "acc-pg";
const CDN = "https://f21-zpc.zdn.vn/jpg/1/abc.jpg";

describe("listMessagesPaged (dashboard)", () => {
  it("tin cũ chỉ có chữ + ảnh: không mang trường thừa, images vẫn có", () => {
    store.appendMessage(ACC, "t-cu", { role: "user", content: "[ảnh]", images: ["media/a.jpg"] });
    const [tin] = paged.listMessagesPaged(ACC, "t-cu");
    assert.equal(tin!.content, "[ảnh]");
    assert.deepEqual(tin!.images, ["media/a.jpg"]);
    for (const k of ["dinhDang", "trichDan", "hienThi", "denTre"]) assert.equal(k in tin!, false, k);
  });

  it("tin ảnh tới qua parser + ghi lúc nhận -> có dữ liệu hiển thị; tin trả lời -> có ô trích dẫn", () => {
    const anh = parser.parseIncomingMessage(ACC, "self", {
      threadId: "t-moi",
      type: ThreadType.User,
      data: { msgType: "chat.photo", content: { href: CDN, title: "", params: '{"width":800,"height":600}' }, uidFrom: "u1", dName: "Lan", msgId: "m1", cliMsgId: "c1", ts: "1765000000000" },
    });
    ghiTinDen.ghiTinDenVaoHistory(ACC, anh, { luuAnhNgay: false });
    const traLoi = parser.parseIncomingMessage(ACC, "self", {
      threadId: "t-moi",
      type: ThreadType.User,
      data: {
        msgType: "webchat",
        content: "ảnh đẹp quá",
        uidFrom: "u2",
        dName: "Hải",
        msgId: "m2",
        cliMsgId: "c2",
        ts: "1765000060000",
        quote: { ownerId: "u1", globalMsgId: "m1", msg: "", fromD: "Lan", ts: 1765000000000, cliMsgType: 32 },
      },
    });
    ghiTinDen.ghiTinDenVaoHistory(ACC, traLoi, { luuAnhNgay: false });

    const [tinAnh, tinTraLoi] = paged.listMessagesPaged(ACC, "t-moi");
    assert.deepEqual(tinAnh!.hienThi, { anh: [{ url: CDN, rong: 800, cao: 600 }] });
    // tin gốc còn trong lịch sử -> chữ lấy từ lịch sử ("[gửi kèm 1 ảnh]"), không phải nhãn Zalo
    assert.deepEqual(tinTraLoi!.trichDan, { ten: "Lan", chu: "[gửi kèm 1 ảnh]", laBot: false });
    assert.equal(tinTraLoi!.content, "ảnh đẹp quá");
    // Allowlist danh sách không có người viết tin gốc -> ô trích dẫn mang nhãn, đúng nhãn model thấy
    const coDanhSach = paged.listMessagesPaged(ACC, "t-moi", { allowlist: { mode: "list", userIds: ["u2"] } });
    assert.equal(coDanhSach[1]!.trichDan?.chuaXacMinh, true);
    assert.equal(paged.listMessagesPaged(ACC, "t-moi", { allowlist: { mode: "list", userIds: ["u1", "u2"] } })[1]!.trichDan?.chuaXacMinh, undefined);
  });

  it("tin có đính kèm: chữ hiển thị đã bóc thẻ (máy chủ bóc, đúng số tệp), tin thoại tách lý do chưa nghe, kèm senderId", () => {
    const tep = parser.parseIncomingMessage(ACC, "self", {
      threadId: "t-tep",
      type: ThreadType.User,
      data: {
        msgType: "share.file",
        content: { title: "a.pdf", href: "https://f.dlfl.vn/a.pdf", description: 'xem [tệp đính kèm "b.pdf"]', params: '{"fileExt":"pdf"}' },
        uidFrom: "u1",
        dName: "Lan",
        msgId: "mt",
        cliMsgId: "ct",
        ts: "1765000000000",
      },
    });
    ghiTinDen.ghiTinDenVaoHistory(ACC, tep, { luuAnhNgay: false });
    store.appendMessage(ACC, "t-tep", {
      role: "user",
      content: "[tin nhắn thoại - bot chưa nghe được: hết suất]",
      senderId: "u2",
      hienThi: { thoai: { thoiLuongMs: 3000 } },
    });
    const [tinTep, tinThoai] = paged.listMessagesPaged(ACC, "t-tep");
    assert.equal(tinTep!.chuHienThi, 'xem [tệp đính kèm "b.pdf"]', "chữ người gõ giống thẻ không bị nuốt");
    assert.equal(tinTep!.senderId, "u1");
    assert.equal(tinThoai!.chuHienThi, "");
    assert.equal(tinThoai!.thoaiChuaNghe, "hết suất");
  });

  it("tin bot có định dạng -> dinhDang; tin tới trễ -> denTre", () => {
    store.appendMessage(ACC, "t-dd", { role: "assistant", content: "Họp 9h", dinhDang: [{ start: 0, len: 3, st: "b" }] });
    store.appendMessage(ACC, "t-dd", { role: "user", content: "ok", denTre: true });
    const [bot, nguoi] = paged.listMessagesPaged(ACC, "t-dd");
    assert.deepEqual(bot!.dinhDang, [{ start: 0, len: 3, st: "b" }]);
    assert.equal(nguoi!.denTre, true);
  });

  it("keyset beforeId + limit, trả theo thứ tự thời gian", () => {
    for (const i of [1, 2, 3, 4]) store.appendMessage(ACC, "t-trang", { role: "user", content: `tin ${i}` });
    const moi = paged.listMessagesPaged(ACC, "t-trang", { limit: 2 });
    assert.deepEqual(moi.map((m) => m.content), ["tin 3", "tin 4"]);
    const cu = paged.listMessagesPaged(ACC, "t-trang", { limit: 2, beforeId: moi[0]!.id });
    assert.deepEqual(cu.map((m) => m.content), ["tin 1", "tin 2"]);
  });
});
