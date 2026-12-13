import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { danhDauTacGiaTrichDan, docTrichDan, ganTinGocTuLichSu } from "./zalo-reply-quote-in.js";
import { trichDanSangJson, trichDanTuJson } from "../conversation/trich-dan-json.js";

/** Hình dạng `TQuote` của zca-js (`src/models/Message.ts`) - ownerId đã được zca-js đổi sang chuỗi */
const quote = (q: Record<string, unknown>) => ({ msgId: "m-moi", quote: q });

describe("docTrichDan: đọc khối trích dẫn của tin trả lời", () => {
  it("tin thường (không có quote) -> không có trích dẫn", () => {
    assert.equal(docTrichDan({ msgId: "m1", content: "chào" }, "self"), undefined);
    assert.equal(docTrichDan(null, "self"), undefined);
  });

  it("trả lời tin chữ: lấy mã tin gốc, người viết, tên, chữ, giờ", () => {
    const t = docTrichDan(
      quote({ ownerId: "u-lan", globalMsgId: 7_001, cliMsgId: 5, msg: "  Họp lớp chuyển sang thứ Bảy  ", fromD: "Lan", ts: 1_765_000_000_000, attach: "" }),
      "self",
    );
    assert.deepEqual(t, { msgIdGoc: "7001", nguoiId: "u-lan", ten: "Lan", chu: "Họp lớp chuyển sang thứ Bảy", ts: 1_765_000_000_000, laBot: false });
  });

  it("trả lời tin của chính tài khoản bot -> laBot", () => {
    assert.equal(docTrichDan(quote({ ownerId: "self", globalMsgId: "9", msg: "ok" }), "self")?.laBot, true);
    // selfId rỗng không được làm mọi ownerId rỗng thành "tin bot"
    assert.equal(docTrichDan(quote({ ownerId: "", globalMsgId: "9", msg: "ok" }), "")?.laBot, false);
  });

  it("tin gốc là link (cliMsgType 38): chữ nằm trong attach (title + href), msg trống", () => {
    const t = docTrichDan(
      quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: JSON.stringify({ title: "Bài báo hay", href: "https://vnexpress.net/a" }) }),
      "self",
    );
    assert.equal(t?.chu, "Bài báo hay https://vnexpress.net/a");
    // chỉ dán link: tiêu đề chính là link -> không ghép hai lần
    const chiLink = docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: { title: "https://x.vn/a", href: "https://x.vn/a" } }), "self");
    assert.equal(chiLink?.chu, "https://x.vn/a");
    const js = docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType: 38, msg: "", attach: { href: "javascript:alert(1)" } }), "self");
    assert.equal(js?.chu, "", "href không phải http(s) thì bỏ");
  });

  it("ảnh/video/tệp/thoại/sticker: nhãn loại (+ chú thích), KHÔNG lấy href là đường dẫn CDN của tệp", () => {
    const doc = (cliMsgType: number, attach: unknown) => docTrichDan(quote({ ownerId: "u1", globalMsgId: "1", cliMsgType, msg: "", attach }), "self")?.chu;
    const cdn = "https://f21-zpc.zdn.vn/jpg/abc.jpg";
    assert.equal(doc(32, JSON.stringify({ href: cdn, hdUrl: cdn, description: "" })), "[ảnh]");
    assert.equal(doc(32, { href: cdn, description: "Ảnh lớp 12A" }), "[ảnh] Ảnh lớp 12A");
    assert.equal(doc(44, { href: cdn, duration: 30000 }), "[video]");
    assert.equal(doc(31, { href: cdn }), "[tin nhắn thoại]");
    assert.equal(doc(36, { catId: 1, id: 2, type: 7 }), "[sticker]");
    assert.equal(doc(46, { title: "lich-hop.pdf", href: cdn }), '[tệp "lich-hop.pdf"]');
    assert.equal(doc(46, ""), "[tệp]");
    assert.equal(doc(32, "{hỏng"), "[ảnh]", "attach hỏng vẫn còn nhãn loại");
    assert.equal(doc(1, "{hỏng"), "", "tin chữ mà msg trống + attach hỏng -> rỗng");
  });

  it("dữ liệu hỏng: quote là mảng/chuỗi, thiếu cả người viết lẫn mã tin -> bỏ, không ném", () => {
    assert.equal(docTrichDan({ quote: [] }, "self"), undefined);
    assert.equal(docTrichDan({ quote: "x" }, "self"), undefined);
    assert.equal(docTrichDan(quote({ msg: "không rõ ai" }), "self"), undefined);
  });

  it("mã tin gốc '0' coi như không có; ts lạ -> null; chữ dài bị chặn 2000 ký tự", () => {
    const t = docTrichDan(quote({ ownerId: "u1", globalMsgId: "0", msg: "a".repeat(5000), ts: "abc" }), "self");
    assert.equal(t?.msgIdGoc, "");
    assert.equal(t?.ts, null);
    assert.equal(t?.chu.length, 2000);
  });
});

describe("ganTinGocTuLichSu + danhDauTacGiaTrichDan", () => {
  const t = { msgIdGoc: "g1", nguoiId: "u-lan", ten: "Lan Zalo", chu: "", ts: 1, laBot: false };

  it("tin gốc còn trong lịch sử: lấy nội dung + tên đã lưu (kể cả thẻ tệp mà quote.msg để trống)", () => {
    const g = ganTinGocTuLichSu(t, { role: "user", senderName: "Lan", content: '[tệp đính kèm "lich-hop.pdf"]' });
    assert.equal(g.chu, '[tệp đính kèm "lich-hop.pdf"]');
    assert.equal(g.ten, "Lan");
    assert.equal(ganTinGocTuLichSu(t, undefined), t, "không có tin gốc thì giữ nguyên");
  });

  it("người viết ngoài allowlist (chế độ danh sách) -> chuaXacMinh; trong danh sách / chế độ all / tin bot -> không", () => {
    assert.equal(danhDauTacGiaTrichDan(t, { mode: "list", userIds: ["chu"] }).chuaXacMinh, true);
    assert.equal(danhDauTacGiaTrichDan(t, { mode: "list", userIds: ["u-lan"] }).chuaXacMinh, undefined);
    assert.equal(danhDauTacGiaTrichDan(t, { mode: "all", userIds: [] }).chuaXacMinh, undefined);
    assert.equal(danhDauTacGiaTrichDan({ ...t, laBot: true }, { mode: "list", userIds: [] }).chuaXacMinh, undefined);
  });
});

describe("cột messages.trich_dan (JSON)", () => {
  it("ghi rồi đọc lại y nguyên, kể cả cờ chuaXacMinh", () => {
    const t = { msgIdGoc: "g1", nguoiId: "u1", ten: "Lan", chu: "Họp 9h", ts: 123, laBot: false, chuaXacMinh: true as const };
    assert.deepEqual(trichDanTuJson(trichDanSangJson(t)), t);
    assert.equal(trichDanSangJson(undefined), null);
  });

  it("dòng hỏng (sửa tay, hình dạng lạ) coi như không có trích dẫn, không ném", () => {
    for (const raw of [null, "", "{hỏng", "[]", '"x"', '{"chu":1,"laBot":false}', '{"chu":"a"}']) {
      assert.equal(trichDanTuJson(raw), undefined, String(raw));
    }
  });
});
