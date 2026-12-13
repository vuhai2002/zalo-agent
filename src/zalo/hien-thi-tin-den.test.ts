import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ThreadType } from "zca-js";
import { hienThiTinDen } from "./hien-thi-tin-den.js";
import { parseIncomingMessage } from "./zalo-message-parser.js";

/** Dựng tin qua PARSER THẬT rồi lấy dữ liệu hiển thị - hình dạng payload theo kho lưu trữ tin Zalo thật */
function ht(msgType: string, content: unknown) {
  const msg = parseIncomingMessage("acc", "self", {
    threadId: "t",
    type: ThreadType.User,
    data: { msgType, content, uidFrom: "u1", dName: "Lan", msgId: "m1", cliMsgId: "c1", ts: "1765000000000" },
  });
  return hienThiTinDen(msg);
}

const CDN = "https://f21-zpc.zdn.vn/jpg/1/abc.jpg";

describe("hienThiTinDen", () => {
  it("tin chữ thường -> không có gì để lưu", () => {
    assert.equal(ht("webchat", "chào bạn"), undefined);
  });

  it("ảnh: link CDN Zalo + cỡ khung; thuộc album thì có id/vị trí/tổng", () => {
    const h = ht("chat.photo", {
      href: CDN,
      thumb: CDN,
      title: "",
      params: JSON.stringify({ width: 1080, height: 1920, is_group_layout: 1, group_layout_id: 99, id_in_group: 1, total_item_in_group: 3 }),
    });
    assert.deepEqual(h, { anh: [{ url: CDN, rong: 1080, cao: 1920 }], album: { id: "99", viTri: 1, tong: 3 } });
  });

  it("ảnh gửi dạng tệp (CDN tệp dlfl.vn) vẫn là ảnh; link ảnh KHÔNG phải CDN Zalo thì bỏ", () => {
    const tep = ht("share.file", { title: "anh.jpg", href: "https://a.dlfl.vn/x/anh.jpg", params: '{"fileExt":"jpg","fileSize":"2048"}' });
    assert.deepEqual(tep?.anh, [{ url: "https://a.dlfl.vn/x/anh.jpg", rong: null, cao: null }]);
    assert.equal(ht("chat.photo", { href: "https://evil.example/track.jpg", params: "{}" }), undefined);
  });

  it("tệp: tên, đuôi, cỡ", () => {
    const h = ht("share.file", { title: "Lịch họp.pdf", href: "https://f.dlfl.vn/a.pdf", params: '{"fileExt":"pdf","fileSize":"123456"}' });
    assert.deepEqual(h, { tep: [{ ten: "Lịch họp.pdf", duoi: "pdf", coByte: 123456 }] });
  });

  it("video: thời lượng, khung (xoay 90 độ thì đổi chiều), ảnh bìa CDN Zalo", () => {
    const h = ht("chat.video.msg", {
      href: "https://v.dlfl.vn/a.mp4",
      thumb: CDN,
      params: JSON.stringify({ duration: 33000, video_width: 1920, video_height: 1080, video_rotation: 90, fileSize: 1000 }),
    });
    assert.deepEqual(h, { video: { thoiLuongMs: 33000, rong: 1080, cao: 1920, anhBia: CDN } });
  });

  it("tin thoại: thời lượng", () => {
    const h = ht("chat.voice", { href: "https://v.dlfl.vn/a.aac", params: '{"duration":7000}' });
    assert.deepEqual(h, { thoai: { thoiLuongMs: 7000 } });
  });

  it("link: url, tên trang, mô tả, tên miền, ảnh xem trước CDN Zalo", () => {
    const h = ht("chat.recommended", {
      action: "recommened.link",
      title: "đọc bài này",
      href: "https://vnexpress.net/bai-a",
      description: "Mô tả bài",
      thumb: CDN,
      params: JSON.stringify({ mediaTitle: "Tiêu đề bài", src: "vnexpress.net" }),
    });
    assert.deepEqual(h, {
      link: { url: "https://vnexpress.net/bai-a", tieuDe: "Tiêu đề bài", moTa: "Mô tả bài", tenMien: "vnexpress.net", anh: CDN },
    });
  });

  it("link: href javascript: bị từ chối; ảnh xem trước máy chủ lạ bị bỏ", () => {
    assert.equal(ht("chat.recommended", { action: "recommened.link", title: "x", href: "javascript:alert(1)", params: "{}" }), undefined);
    const h = ht("chat.recommended", { action: "recommened.link", href: "https://a.vn/", thumb: "https://evil.example/t.jpg", params: "{}" });
    assert.equal(h?.link?.anh, null);
  });

  it("danh thiếp: tên, avatar CDN Zalo, số điện thoại hợp lệ mới giữ", () => {
    const h = ht("chat.recommended", {
      action: "recommened.user",
      title: "Nguyễn Văn A",
      params: "123456789",
      thumb: CDN,
      description: JSON.stringify({ phone: "0901234567", qrCodeUrl: CDN }),
    });
    assert.deepEqual(h, { danhThiep: { ten: "Nguyễn Văn A", anh: CDN, sdt: "0901234567" } });
    const sdtLa = ht("chat.recommended", { action: "recommened.user", title: "B", params: "1", description: '{"phone":"<script>"}' });
    assert.equal(sdtLa?.danhThiep?.sdt, null);
  });

  it("tên miền thẻ link LUÔN là hostname thật - params.src người gửi khai không hiện thay (ca rà soát tái hiện)", () => {
    const h = ht("chat.recommended", { action: "recommened.link", href: "https://evil.example/login", params: JSON.stringify({ src: "vietcombank.com.vn" }) });
    assert.equal(h?.link?.tenMien, "evil.example");
  });

  it("video thuộc album (gửi cùng ảnh) cũng mang album", () => {
    const h = ht("chat.video.msg", {
      href: "https://v.dlfl.vn/a.mp4",
      params: JSON.stringify({ duration: 1000, is_group_layout: 1, group_layout_id: 9, id_in_group: 1, total_item_in_group: 3 }),
    });
    assert.deepEqual(h?.album, { id: "9", viTri: 1, tong: 3 });
  });

  it("payload soạn khéo (object có toString hỏng) không làm hàm NÉM - bỏ trường đó (ca rà soát tái hiện)", () => {
    const doc = { toString: 1 };
    const msg = parseIncomingMessage("acc", "self", {
      threadId: "t",
      type: ThreadType.User,
      data: { msgType: "chat.recommended", content: { action: "recommened.user", title: "A", params: doc }, uidFrom: "u1", dName: "L", msgId: "m", cliMsgId: "c", ts: "1765000000000" },
    });
    assert.doesNotThrow(() => hienThiTinDen(msg));
    // Cỡ khung khai hỏng: ảnh VẪN hiện (chỉ mất cỡ) - không vì một trường hỏng mà mất cả dữ liệu hiển thị
    const anh = hienThiTinDen({ images: [{ url: CDN }], rawData: { msgType: "chat.photo", content: { href: CDN, params: { width: doc, height: doc, is_group_layout: doc } } } });
    assert.deepEqual(anh?.anh, [{ url: CDN, rong: null, cao: null }]);
  });

  it("lỗi bất ngờ khi dựng (chỗ chưa lường trước) -> bỏ dữ liệu hiển thị, KHÔNG ném ra đường ghi tin", () => {
    const rawData = {
      get msgType(): string {
        throw new Error("payload lạ");
      },
    };
    assert.equal(hienThiTinDen({ images: [], rawData }), undefined);
  });

  it("chuỗi người gửi khai có trần độ dài", () => {
    const h = ht("chat.recommended", { action: "recommened.link", href: "https://a.vn/", description: "x".repeat(5000), params: "{}" });
    assert.equal(h?.link?.moTa?.length, 300);
  });
});
