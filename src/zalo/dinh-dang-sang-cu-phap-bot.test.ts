import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chuCoDinhDang } from "./dinh-dang-sang-cu-phap-bot.js";
import { chuanHoaKieuChu, type KieuChu, type MaKieu } from "./kieu-chu-zalo.js";
import { markdownSangStyleZalo } from "./markdown-to-zalo-styles.js";

const k = (start: number, len: number, ...ma: MaKieu[]): KieuChu[] => ma.map((st) => ({ start, len, st }));

/** Tập kiểu từng ký tự - để so "đổi ngược ra đúng định dạng" mà không phụ thuộc cách chia span */
function kieuTungKyTu(text: string, styles: readonly { start: number; len: number; st: string }[]): string[] {
  const ra = Array.from({ length: text.length }, () => new Set<string>());
  for (const s of styles) for (let i = s.start; i < s.start + s.len; i++) ra[i]?.add(s.st);
  return ra.map((x) => [...x].sort().join(","));
}

describe("chuCoDinhDang - dựng cú pháp của bot", () => {
  it("không có định dạng -> chữ y nguyên", () => {
    assert.equal(chuCoDinhDang("chào", undefined), "chào");
    assert.equal(chuCoDinhDang("chào", []), "chào");
  });

  it("nhãn cam + đậm ở đầu dòng (kiểu thư mời)", () => {
    assert.equal(chuCoDinhDang("Thời gian: 9h", k(0, 10, "c_f27806", "b")), "<cam>**Thời gian:**</cam> 9h");
  });

  it("dòng to cả dòng thành tiêu đề `# `, màu giữ lại", () => {
    const text = "THƯ MỜI\nNội dung";
    assert.equal(chuCoDinhDang(text, k(0, 7, "f_18", "b", "c_db342e")), "# <do>THƯ MỜI</do>\nNội dung");
  });

  it("gạch chân nằm NGOÀI màu (thẻ màu cấm `<` bên trong)", () => {
    assert.equal(chuCoDinhDang("ab", k(0, 2, "u", "c_15a85f")), "<gach><xanh>ab</xanh></gach>");
  });

  it("emoji (cặp surrogate) đứng trước span: offset UTF-16 không lệch", () => {
    assert.equal(chuCoDinhDang("🕐 Giờ: 9h", k(3, 4, "b")), "🕐 **Giờ:** 9h");
  });

  it("danh sách của Zalo (lst_1 / lst_2, chữ không kèm dấu) thành tiền tố", () => {
    const text = "Mục một\nMục hai\nKết";
    const kieu = [...k(0, 7, "lst_2"), ...k(8, 7, "lst_2")];
    assert.equal(chuCoDinhDang(text, kieu), "1. Mục một\n2. Mục hai\nKết");
    assert.equal(chuCoDinhDang("a\nb", [...k(0, 1, "lst_1"), ...k(2, 1, "lst_1")]), "- a\n- b");
  });

  it("đậm + nghiêng cùng ký tự: giữ đậm (bot không chồng được)", () => {
    assert.equal(chuCoDinhDang("xin chào", k(0, 3, "b", "i")), "**xin** chào");
  });

  it("dòng có sẵn dấu `**` -> dòng đó về chữ trơn, dòng khác vẫn giữ định dạng", () => {
    const text = "Giá **rẻ** nhất\nHạn chót";
    const kieu = [...k(0, 3, "b"), ...k(16, 8, "c_db342e")];
    assert.equal(chuCoDinhDang(text, kieu), "Giá **rẻ** nhất\n<do>Hạn chót</do>");
  });

  it("nghiêng giữa từ (đổi ngược không khớp) -> chữ trơn chứ không sai định dạng", () => {
    assert.equal(chuCoDinhDang("abcdef", k(2, 2, "i")), "abcdef");
  });

  it("cỡ chữ một phần dòng, chữ nhỏ, thụt lề: bỏ (bot không có cú pháp)", () => {
    assert.equal(chuCoDinhDang("To nhỏ", [...k(0, 2, "f_18"), ...chuanHoaKieuChu([{ start: 3, len: 3, st: "f_13,ind_10" }], 6)]), "To nhỏ");
  });

  it("span chẻ đôi emoji (tin rtf soạn tay) -> chữ trơn, KHÔNG sinh nửa cặp surrogate lẻ", () => {
    // Bỏ thẻ ra hai nửa lại liền nhau nên bước đổi ngược vẫn khớp - phải chặn riêng
    const ra = chuCoDinhDang("a😀b", k(2, 2, "c_db342e"));
    assert.equal(ra, "a😀b");
    assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(ra), false);
    // Span phủ trọn cặp vẫn tô được bình thường
    assert.equal(chuCoDinhDang("a😀b", k(1, 2, "b")), "a**😀**b");
  });

  it("BẤT BIẾN: câu trả lời bot tự dựng -> lưu -> dựng lại -> dịch lại ra đúng chữ và đúng định dạng", () => {
    // Đúng đường đi của tin bot: markdown -> (chữ trơn + style) -> lưu -> lượt sau dựng lại
    const markdown = [
      "## Thư mời họp lớp",
      "<cam>**Thời gian:**</cam> 9h sáng thứ Bảy",
      "<cam>**Địa điểm:**</cam> Nhà văn hóa",
      "- <xanh>*Câu thơ mở đầu*</xanh>",
      "<gach><do>Hạn đăng ký: 20/12</do></gach>",
      "Chữ ~~cũ~~ và **mới** 🎉",
    ].join("\n");
    const goc = markdownSangStyleZalo(markdown);
    const dungLai = chuCoDinhDang(goc.text, chuanHoaKieuChu(goc.styles, goc.text.length));
    const lai = markdownSangStyleZalo(dungLai);
    assert.equal(lai.text, goc.text);
    assert.deepEqual(kieuTungKyTu(lai.text, lai.styles), kieuTungKyTu(goc.text, goc.styles));
  });
});
