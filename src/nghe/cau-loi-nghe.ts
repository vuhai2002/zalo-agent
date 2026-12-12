import type { MaLoiNghe } from "./lay-loi-thoai-tep.js";

/**
 * Câu nói lỗi của tính năng nghe, theo MÃ (không theo chữ lỗi của router -
 * chữ đó vào log, không vào model). Hai cỡ: câu NGẮN gắn vào thẻ tin thoại
 * trong dòng tin, câu ĐẦY ĐỦ cho kết quả tool. Mọi chữ ở đây do máy chủ dựng.
 */

export function lyDoNgan(ma: MaLoiNghe): string {
  switch (ma) {
    case "het-han":
      return "link tin thoại đã hết hạn";
    case "host-la":
      return "link không phải máy chủ Zalo";
    case "qua-lon":
    case "qua-dai-tep":
      return "tin quá dài";
    case "het-suat":
      return "hết suất nghe trong giờ này";
    case "cau-hinh":
      return "máy chủ chưa cấu hình chép lời";
    case "khong-ho-tro":
    case "hong":
    case "khong-co-am-thanh":
      return "không đọc được âm thanh";
    case "router-loi":
    case "mang":
      return "máy chép lời đang lỗi";
    case "lay-video":
      return "không lấy được video";
    case "het-gio":
      return "máy chép lời đang chậm, chưa kịp nghe";
  }
}

export function cauLoiDayDu(ma: MaLoiNghe, chiTiet: string, tranPhut: number): string {
  switch (ma) {
    case "het-han":
      return "Link tải của Zalo đã hết hạn hoặc tệp đã quá hạn giữ. Nhờ người dùng gửi lại.";
    case "host-la":
      return "Link tải không phải máy chủ Zalo nên không tải. Nhờ người dùng gửi lại trực tiếp trên Zalo.";
    case "qua-lon":
      return "Tệp vượt dung lượng bot được phép giữ trong bộ nhớ. Nhờ người dùng gửi bản nhẹ hơn hoặc chỉ phần cần nghe.";
    case "qua-dai-tep":
      return `Tệp dài quá trần ${tranPhut} phút mỗi tệp (${chiTiet}). Nói thật với người dùng; họ có thể cắt ngắn rồi gửi lại.`;
    case "het-suat":
      return `${chiTiet}. Nói thật với người dùng là đang hết suất nghe, đừng đoán nội dung.`;
    case "cau-hinh":
      return "Máy chủ chưa cấu hình được model chép lời (người vận hành cần sửa). Nói thật là tính năng nghe đang trục trặc, đừng đoán nội dung.";
    case "khong-ho-tro":
      return "Định dạng âm thanh này bot chưa nghe được (nghe được: tin nhắn thoại Zalo, mp3, m4a, aac, mp4, mov, 3gp; wav/ogg/webm chỉ dưới 2 phút). Nhờ người dùng gửi dạng khác.";
    case "hong":
      return "Tệp âm thanh bị hỏng, không đọc được. Nhờ người dùng gửi lại.";
    case "khong-co-am-thanh":
      return "Video này không có tiếng. Nói thật với người dùng.";
    case "router-loi":
    case "mang":
      return "Máy chép lời đang lỗi tạm thời. Thử lại sau ít phút; đừng đoán nội dung.";
    case "lay-video":
      return chiTiet;
    case "het-gio":
      return "Chép lời chưa xong trong thời gian cho phép (máy chép lời đang chậm hoặc lượt đã hết giờ). Nói thật với người dùng là chưa nghe kịp, đừng đoán nội dung.";
  }
}
