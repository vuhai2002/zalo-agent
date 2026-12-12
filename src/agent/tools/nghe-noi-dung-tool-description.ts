/** Mô tả tool `nghe_noi_dung` cho model - tách riêng để chỉnh câu chữ không đụng logic */
export const MO_TA_NGHE_NOI_DUNG =
  "Nghe và chép lời (speech-to-text) phần NÓI trong: tin nhắn thoại, video, tệp ghi âm gửi trong cuộc trò chuyện " +
  "(mucSo=1 là mục mới nhất, đếm riêng tin thoại/video/tệp âm thanh), hoặc link video TikTok/Facebook/Instagram (truyền url). " +
  "Gọi khi người dùng hỏi video/ghi âm nói gì, xin chép lời, tóm tắt, viết caption theo lời video, bắt lỗi bài nói - " +
  "đừng bảo họ gõ lại hay tự xem. Tin nhắn thoại mới của người đang chat đã tự có lời trong tin " +
  "([tin nhắn thoại ..., máy chép lời]) - không cần gọi lại. Kết quả dài thì đọc tiếp bằng tuKyTu.";
