/**
 * Mô tả tool `nghe_noi_dung` cho model - tách riêng để chỉnh câu chữ không đụng logic.
 *
 * Câu "cách nói" + "video vừa gửi" thêm 2026-12-13 sau ca thật: bot vừa chép lời một video
 * TikTok, người dùng nhắn "lấy text trong video này" rồi gửi tệp MP4 (tệp tới sau 9 giây,
 * vào giữa lượt). Model hiểu "text" là chữ trên màn hình, mở lại link cũ + tìm web rồi xin
 * ảnh chụp. Dựng lại bằng bộ đo có tin chen: luật cũ 3/3 lần quay lại video đã chép (chép lại
 * hoặc mở lại link) và 3/3 lần vẫn nói về "chữ hiện trên màn hình".
 */
export const MO_TA_NGHE_NOI_DUNG =
  "Nghe và chép lời (speech-to-text) phần NÓI trong: tin nhắn thoại, video, tệp ghi âm gửi trong cuộc trò chuyện " +
  "(mucSo=1 là mục mới nhất, đếm riêng tin thoại/video/tệp âm thanh), hoặc link video TikTok/Facebook/Instagram (truyền url). " +
  "Gọi khi người dùng hỏi video/ghi âm nói gì, xin chép lời, tóm tắt, viết caption theo lời video, bắt lỗi bài nói - " +
  "đừng bảo họ gõ lại hay tự xem. " +
  "Mọi cách nói lấy text / lấy chữ / lấy nội dung, transcript, script, sub, phụ đề, gỡ băng, lời thoại, dịch lời của video hay ghi âm " +
  "đều là xin LỜI NÓI: gọi tool này (xin dịch thì chép xong rồi dịch). Bạn không xem được hình nên đừng hiểu 'text trong video' là chữ trên màn hình, " +
  "trừ khi họ nói rõ chữ trên màn hình / trên hình - khi đó nói ngắn là chưa đọc được hình và vẫn đưa lời thoại. " +
  "Video/tệp VỪA gửi thì chép đúng tệp đó (mucSo=1), kể cả khi vừa chép một video khác. Người dùng bấm Trả lời một tin thoại/video/ghi âm (thẻ [trả lời tin ...]) thì mucSo=0: máy chủ lấy đúng mục của tin đó, kể cả mục cũ - đừng tự đếm số. Video đã chép rồi thì đừng chép lại hay mở lại link của nó; " +
  "người dùng nhắc 'video này' mà chưa thấy video mới thì video đang được tải lên - nói ngắn là sẽ chép khi video tới, đừng tra web. " +
  "Tin nhắn thoại mới của người đang chat đã tự có lời trong tin " +
  "([tin nhắn thoại ..., máy chép lời]) - không cần gọi lại. Kết quả dài thì đọc tiếp bằng tuKyTu.";
