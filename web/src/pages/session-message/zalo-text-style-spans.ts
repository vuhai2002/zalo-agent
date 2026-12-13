/**
 * Định dạng chữ Zalo (`{start,len,st}` - lưu ở `messages.dinh_dang`) đổi sang khoảng có kiểu để vẽ.
 *
 * Mã kiểu: `b` đậm, `i` nghiêng, `u` gạch chân, `s` gạch ngang, `c_<hex6>` màu chữ, `f_13`/`f_18`/`f_20`
 * cỡ chữ, `lst_1` gạch đầu dòng, `lst_2` đánh số, `ind_10`..`ind_50` thụt lề. Chuyển từ repo kho lưu trữ
 * tin Zalo của chủ bot (`message-text-styles.ts`, MIT). Dữ liệu có thể do người khác gửi: chỉ nhận đúng
 * các mã trên, màu đúng 6 số hex, vị trí nằm trong chữ - mã lạ bị bỏ, không bao giờ thành CSS tùy ý.
 *
 * Module THUẦN.
 */
export type TextStyleSpan = {
  start: number;
  end: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  /** "#rrggbb" hoặc null */
  color: string | null;
  size: "small" | "big" | "xbig" | null;
  /** Dòng bắt đầu ở `start` là một mục danh sách */
  list?: "bullet" | "number";
  /** Dòng bắt đầu ở `start` thụt lề mấy bậc (1-5) */
  indent?: number;
};

const MAX_SPANS = 500;
const MAX_INDENT = 5;

export function spanTuKieuChu(kieu: unknown, doDai: number): TextStyleSpan[] {
  if (!Array.isArray(kieu)) return [];
  const spans: TextStyleSpan[] = [];
  for (const raw of kieu.slice(0, MAX_SPANS)) {
    const s = raw as { start?: unknown; len?: unknown; st?: unknown } | null;
    const start = Number(s?.start);
    const len = Number(s?.len);
    if (!Number.isInteger(start) || !Number.isInteger(len) || start < 0 || len <= 0 || typeof s?.st !== "string") continue;
    const end = Math.min(start + len, doDai);
    if (start >= end) continue;
    const span: TextStyleSpan = { start, end, bold: false, italic: false, underline: false, strike: false, color: null, size: null };
    for (const code of s.st.split(",").map((c) => c.trim().toLowerCase())) {
      if (code === "b") span.bold = true;
      else if (code === "i") span.italic = true;
      else if (code === "u") span.underline = true;
      else if (code === "s") span.strike = true;
      else if (/^c_[0-9a-f]{6}$/.test(code)) span.color = `#${code.slice(2)}`;
      else if (code === "f_13") span.size = "small";
      else if (code === "f_18") span.size = "big";
      else if (code === "f_20") span.size = "xbig";
      else if (code === "lst_1") span.list = "bullet";
      else if (code === "lst_2") span.list = "number";
      else if (/^ind_[1-9]0$/.test(code)) span.indent = Math.min(MAX_INDENT, Number(code.slice(4, -1)));
    }
    if (span.bold || span.italic || span.underline || span.strike || span.color || span.size || span.list || span.indent) spans.push(span);
  }
  return spans;
}
