/**
 * Chữ của tin LINK Zalo (`chat.recommended` + `action = "recommened.link"` - Zalo viết sai
 * chính tả "recommened", giữ nguyên).
 *
 * Vì sao cần: parser đọc mọi `content` dạng object bằng `title ?? description`. Tin link chỉ
 * dán URL thường có `title` RỖNG - `??` không rơi sang `description` với chuỗi rỗng - nên chữ
 * thành rỗng, tin bị lọc "không có nội dung", URL nằm ở `href` không ai đọc. Kho lưu trữ đếm
 * 210/1260 tin link từ 11/2026 dính. `title = "undefined"` (chuỗi) thì bot nhận nguyên chữ đó.
 *
 * Luật (đối chiếu kho lưu trữ tin thật của chủ bot): `title` là TOÀN BỘ chữ người gửi gõ, có
 * thể nhiều dòng và chứa link; rỗng/"undefined" thì chữ của tin là URL. Chỉ nhận link
 * http(s) - giá trị lạ (vd `javascript:`) không bao giờ thành chữ link. Tên trang/mô tả của
 * thẻ xem trước KHÔNG đưa vào: đó là chữ do trang web bên thứ ba đặt, bot muốn biết thì tự
 * gọi web_fetch (đi qua lớp bọc nonce).
 *
 * Module THUẦN.
 */

const ACTION_LINK = "recommened.link";

function chu(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t !== "undefined" ? t : null;
}

function urlHttp(v: string | null): string | null {
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Chữ của tin link; `null` khi không phải tin link hoặc không có gì đọc được */
export function chuTinLink(msgType: string, content: unknown): string | null {
  if (msgType !== "chat.recommended" || !content || typeof content !== "object" || Array.isArray(content)) {
    return null;
  }
  const c = content as Record<string, unknown>;
  if (c.action !== ACTION_LINK) return null;
  const goTay = chu(c.title);
  const url = urlHttp(chu(c.href)) ?? urlHttp(goTay);
  if (!goTay) return url;
  // Chữ gõ KHÔNG có link nào thì nối link xuống dòng dưới để bot thấy. Có link rồi thì thôi,
  // KHÔNG so với `href`: `href` là đích CUỐI sau chuyển hướng (vt.tiktok.com -> www.tiktok.com,
  // drive.google.com -> trang đăng nhập Google), so chuỗi trượt ở 2166 tin trong kho lưu trữ và
  // nối thêm link người gửi chưa từng gõ.
  if (url && !/https?:\/\//i.test(goTay)) return `${goTay}\n${url}`;
  return goTay;
}
