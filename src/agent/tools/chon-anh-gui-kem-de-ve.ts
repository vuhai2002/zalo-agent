import { loadStoredImage } from "../../conversation/media-store.js";
import { anhBotVuaVe, collectRecentImagePaths } from "./chon-anh-cua-luot.js";
import type { ToolContext } from "./index.js";

/**
 * Chọn các ảnh `create_image` gửi kèm cho model vẽ (sửa, ghép, theo mẫu, chỉnh lại ảnh vừa vẽ).
 *
 * Bot chỉ là trung gian: model chính đọc yêu cầu, chọn ảnh nào gửi và viết prompt nói vai trò từng ảnh;
 * ở đây chỉ dịch số thứ tự thành ảnh thật, ĐÚNG thứ tự đã chọn (ảnh 1, ảnh 2... trong prompt).
 */

type AnhKem = { base64: string; mediaType: string };
export type KetQuaChonAnh = { ok: true; anh: AnhKem[] } | { ok: false; loi: string };

export function chonAnhGuiKem(
  ctx: ToolContext,
  p: { anhGoc?: number[]; kemAnhVuaVe?: boolean },
  doc: (relPath: string) => AnhKem | null = loadStoredImage,
): KetQuaChonAnh {
  const anhNguoiDung = collectRecentImagePaths(ctx);
  const anhBot = p.kemAnhVuaVe ? anhBotVuaVe(ctx) : null;

  // Hội thoại CHƯA TỪNG có ảnh nào -> model chọn nhầm mode, vẽ mới là việc duy nhất hợp lý. Từ chối
  // thì model loay hoay viết lại prompt rồi bỏ cuộc - đã dính thật: 5 lần gọi, 68k token, người dùng
  // không nhận được gì. Có ảnh mà chọn sai thì khác: người dùng đang nhắc tới một tấm cụ thể, vẽ mới
  // là làm sai ý họ, phải nói thật (các nhánh dưới).
  if (anhNguoiDung.length === 0 && !anhBot && !p.kemAnhVuaVe) return { ok: true, anh: [] };

  const duongDan: string[] = [];
  if (p.kemAnhVuaVe) {
    if (!anhBot) {
      return {
        ok: false,
        loi:
          "Không còn ảnh bạn vẽ trước đó trong bộ nhớ (đã quá hạn lưu, hoặc vẽ trước khi bot biết lưu ảnh tự vẽ). " +
          "Nhờ người dùng gửi lại tấm ảnh đó rồi chọn nó trong anhGoc.",
      };
    }
    duongDan.push(anhBot);
  }

  // Bỏ trống = ảnh mới nhất người dùng gửi, như cách gọi cũ - trừ khi đã kèm ảnh bot vẽ (chỉnh lại ảnh
  // vừa vẽ thì tự kèm ảnh người dùng là đoán bừa)
  const soThuTu = p.anhGoc?.length ? [...new Set(p.anhGoc)] : anhBot ? [] : [1];
  for (const so of soThuTu) {
    const relPath = anhNguoiDung[so - 1];
    if (!relPath) {
      return {
        ok: false,
        loi:
          anhNguoiDung.length === 0
            ? "Hội thoại không còn ảnh nào người dùng gửi. Nhờ người dùng gửi ảnh, hoặc đổi mode sang \"ve_moi\"."
            : `Hội thoại chỉ còn ${anhNguoiDung.length} ảnh gần đây - ảnh số ${so} vượt quá. Dùng số từ 1 đến ${anhNguoiDung.length}.`,
      };
    }
    duongDan.push(relPath);
  }

  const anh: AnhKem[] = [];
  for (const [i, relPath] of duongDan.entries()) {
    const da = doc(relPath);
    if (!da) {
      return {
        ok: false,
        loi: `Ảnh ${i + 1} đã bị dọn khỏi bộ nhớ (quá hạn lưu trữ) nên không gửi kèm được. Nhờ người dùng gửi lại ảnh đó.`,
      };
    }
    anh.push(da);
  }
  return { ok: true, anh };
}
