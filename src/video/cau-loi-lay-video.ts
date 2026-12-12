/**
 * Câu lỗi khi KHÔNG LẤY ĐƯỢC video từ link - dùng chung cho `tai_video` (gửi
 * video) và `nghe_noi_dung` (nghe lời trong video). Chọn câu theo CỜ CÓ KIỂU
 * của chuỗi nguồn (`loiCauHinh`, `canDangNhap`, `tamThoi`), không theo chữ
 * lỗi: chữ đó chở stderr của yt-dlp / thân lỗi của TikWM, là chữ bên thứ ba.
 *
 * Thứ tự chọn câu: thiếu công cụ -> cần đăng nhập -> tạm thời -> vĩnh viễn
 * (lỗi cấu hình/đăng nhập THẮNG tạm thời: máy thiếu yt-dlp mà kèm nguồn
 * rate-limit thì người vận hành cần "cài yt-dlp" chứ không phải "thử lại").
 */

export const LOI_CAN_DANG_NHAP_CHO_MODEL =
  "Link này bắt đăng nhập mới xem được (story Facebook, bài trong nhóm/tài khoản kín, hoặc nội dung " +
  "Instagram hạn chế) nên bot không tải được - bot không có tài khoản mạng xã hội để xem. Nói rõ là " +
  "loại link này không tải được và gợi ý người dùng gửi link bài đăng hoặc reel công khai thay thế. " +
  "ĐỪNG bảo họ thử lại.";

export const LOI_THIEU_CONG_CU =
  "Máy chủ chưa cài đủ công cụ để tải video (thiếu yt-dlp). Đây là lỗi cấu hình phía máy chủ, " +
  "KHÔNG phải do video. Báo người dùng là bot đang thiếu công cụ và cần người quản trị cài đặt, " +
  "đừng đổ cho video.";

/**
 * Ca TẠM THỜI: có nguồn hỏng kiểu thử-lại-được (TikTok trả trang chống bot, nguồn
 * 5xx). Đợi vài phút rồi thử lại thường ĐƯỢC. Câu này CỐ Ý dặn model đừng bảo
 * người dùng đổi dạng link: ca thật là short link app và full link desktop cùng
 * trỏ một video, đổi qua lại vô ích - chuỗi nguồn đã tự resolve short link.
 */
export const LOI_TAM_THOI =
  "Nguồn tải video đang chặn tạm thời (hay gặp: trang chặn máy tự động, hoặc lỗi mạng nhất thời). " +
  "Bảo người dùng CỨ THỬ LẠI sau vài phút, thường là được. Nói rõ đây là do NGUỒN chặn tạm thời chứ " +
  "KHÔNG phải link sai; ĐỪNG bảo họ gửi lại link hay đổi dạng link (link ngắn hay link đầy đủ đều như nhau).";

/**
 * Ca VĨNH VIỄN: không nguồn nào còn cửa thử lại - nhiều khả năng riêng tư/đã xóa.
 * Đừng hứa thử lại (vô ích), và vẫn đừng bảo đổi dạng link (không phải nguyên nhân).
 */
export const LOI_VINH_VIEN =
  "Không tải được video này - nhiều khả năng video ở chế độ riêng tư hoặc đã bị xóa. Nói thật với " +
  "người dùng, ĐỪNG hứa thử lại sau và ĐỪNG bảo họ đổi dạng link (link ngắn hay đầy đủ đều như nhau).";

/** Chọn câu theo cờ của chuỗi nguồn - đúng thứ tự ưu tiên ở đầu file */
export function cauLoiLayVideo(ket: { loiCauHinh?: boolean; canDangNhap?: boolean; tamThoi?: boolean }): string {
  if (ket.loiCauHinh) return LOI_THIEU_CONG_CU;
  if (ket.canDangNhap) return LOI_CAN_DANG_NHAP_CHO_MODEL;
  return ket.tamThoi ? LOI_TAM_THOI : LOI_VINH_VIEN;
}
