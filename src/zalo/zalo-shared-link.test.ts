import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chuTinLink } from "./zalo-shared-link.js";

const link = (c: Record<string, unknown>) => chuTinLink("chat.recommended", { action: "recommened.link", ...c });

describe("chuTinLink", () => {
  it("chỉ dán link, title RỖNG: chữ của tin là URL (trước đây tin bị bỏ vì chữ rỗng)", () => {
    assert.equal(link({ title: "", href: "https://vt.tiktok.com/ZS/", description: "" }), "https://vt.tiktok.com/ZS/");
  });

  it('title là chuỗi "undefined": không đưa chữ đó cho bot, lấy URL', () => {
    assert.equal(link({ title: "undefined", href: "https://zoom.us/j/123" }), "https://zoom.us/j/123");
  });

  it("gõ chữ kèm link: giữ NGUYÊN chữ gõ (nhiều dòng), không nối link lần hai", () => {
    const go = "Gửi cả nhà biên bản\nhttps://docs.google.com/document/d/1Ab/edit\nHết.";
    assert.equal(link({ title: go, href: "https://docs.google.com/document/d/1Ab/edit" }), go);
  });

  it("chữ gõ ĐÃ có link mà href là đích sau chuyển hướng: KHÔNG nối thêm link người gửi không gõ", () => {
    // Kho lưu trữ: href là đích cuối (vt.tiktok.com -> www.tiktok.com, drive -> trang đăng nhập)
    const go = "tài liệu https://drive.google.com/file/d/1Ab/view";
    assert.equal(link({ title: go, href: "https://accounts.google.com/ServiceLogin?continue=x" }), go);
    assert.equal(link({ title: "https://vt.tiktok.com/ZSabc/", href: "https://www.tiktok.com/@u/video/1" }), "https://vt.tiktok.com/ZSabc/");
    assert.equal(link({ title: "https://Example.com", href: "https://example.com" }), "https://Example.com", "khác hoa thường cũng không nối");
  });

  it("chữ gõ không chứa link mà link nằm riêng ở href: nối link xuống dòng dưới", () => {
    assert.equal(link({ title: "xem cái này nè", href: "https://example.com/a" }), "xem cái này nè\nhttps://example.com/a");
  });

  it("href không phải http(s): không thành chữ link; chỉ còn chữ gõ hoặc null", () => {
    assert.equal(link({ title: "", href: "javascript:alert(1)" }), null);
    assert.equal(link({ title: "bấm đi", href: "javascript:alert(1)" }), "bấm đi");
  });

  it("chỉ có title là URL (không href): chữ của tin là URL đó", () => {
    assert.equal(link({ title: "https://example.com/x" }), "https://example.com/x");
  });

  it("không phải tin link: null (danh thiếp, cuộc gọi, msgType khác)", () => {
    assert.equal(chuTinLink("chat.recommended", { action: "recommened.user", title: "Lan" }), null);
    assert.equal(chuTinLink("chat.recommended", { action: "recommened.misscall" }), null);
    assert.equal(chuTinLink("chat.photo", { action: "recommened.link", href: "https://x.vn" }), null);
    assert.equal(chuTinLink("chat.recommended", null), null);
    assert.equal(chuTinLink("chat.recommended", "chuỗi"), null);
  });
});
