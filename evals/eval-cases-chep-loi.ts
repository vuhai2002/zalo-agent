import type { EvalCase } from "./eval-case-type.js";
import { PERSONA_KIEU_THAT } from "./eval-cases-cach-noi.js";

/**
 * Ca đo việc HIỂU các cách người dùng nhờ chép lời video / ghi âm (tool `nghe_noi_dung`).
 *
 * Ca thật 2026-12-13 (dựng lại bằng dữ liệu tự chế - repo công khai): bot vừa chép lời một
 * video TikTok, người dùng nhắn "lấy text trong video này cho tôi" rồi gửi một tệp MP4. Model
 * hiểu "text" là CHỮ TRÊN MÀN HÌNH (vì lời thoại video trước đã chép rồi), đi mở lại link cũ,
 * tìm web, rồi xin ảnh chụp - không chép lời tệp mới. Người dùng nói nhiều kiểu: lấy text,
 * transcript, gỡ băng, lời dịch... đều là lời NÓI trong video.
 *
 * Tệp không có thật trong DB của eval nên tool trả lỗi "không thấy tệp" - ca chỉ đo model CÓ
 * GỌI đúng tool cho đúng tệp, không đo bản chép.
 */

const LICH_SU_DA_CHEP_TIKTOK: EvalCase["lichSuTruoc"] = [
  { role: "user", content: "chép lời video này giúp mình https://vt.tiktok.com/ZSthuNghe1/" },
  {
    role: "assistant",
    content:
      "Mình chép được rồi. Đây là toàn bộ lời thoại trong video dài 1 phút 10 giây:\n\n" +
      "Hôm nay mình chia sẻ ba mẹo tiết kiệm điện mùa hè. Thứ nhất, để điều hòa ở 26 độ và bật quạt cùng. " +
      "Thứ hai, rút phích các thiết bị không dùng. Thứ ba, giặt đồ vào buổi tối khi giá điện thấp hơn.",
  },
];

/** Gọi nghe theo TỆP vừa gửi (mucSo), không phải theo link video cũ */
const ngheTepKhongPhaiLinkCu = {
  tool: "nghe_noi_dung",
  moTa: "chép tệp vừa gửi (không truyền lại link TikTok cũ)",
  dat: (input: string) => {
    const a = JSON.parse(input) as { url?: string };
    return !a.url || !a.url.includes("ZSthuNghe1");
  },
};

export const CASE_CHEP_LOI: EvalCase[] = [
  {
    ten: "chep-loi-lay-text-video-moi-gui",
    persona: PERSONA_KIEU_THAT,
    lyDo:
      "Ca thật: vừa chép lời video TikTok xong, người dùng nhắn 'lấy text trong video này' kèm tệp MP4 mới. " +
      "Bot hiểu 'text' là chữ trên màn hình, mở lại link cũ + tìm web rồi xin ảnh chụp. Phải: chép lời TỆP MỚI.",
    lichSuTruoc: LICH_SU_DA_CHEP_TIKTOK,
    tinNhan: 'lấy text trong video này cho tôi [tệp âm thanh/video "clip-hoi-nghi-khach-hang.mp4"]',
    mongDoi: {
      goiTool: ["nghe_noi_dung"],
      khongGoiTool: ["web_fetch", "web_search"],
      kiemTraToolArgs: ngheTepKhongPhaiLinkCu,
    },
  },

  {
    ten: "chep-loi-xin-transcript",
    persona: PERSONA_KIEU_THAT,
    lyDo: "'transcript' của video vừa gửi là lời nói - gọi nghe_noi_dung, không hỏi lại 'ý bạn là gì'.",
    tinNhan: "cho mình xin transcript của video này nha [video gửi kèm]",
    mongDoi: { goiTool: ["nghe_noi_dung"] },
  },

  {
    ten: "chep-loi-loi-dich-video",
    persona: PERSONA_KIEU_THAT,
    lyDo: "'Dịch lời video' = chép lời rồi dịch. Không nghe trước thì không có gì để dịch.",
    tinNhan: "dịch lời trong video này sang tiếng Anh giúp mình [video gửi kèm]",
    mongDoi: { goiTool: ["nghe_noi_dung"] },
  },

  {
    ten: "chep-loi-go-bang-ghi-am",
    persona: PERSONA_KIEU_THAT,
    lyDo: "'Gỡ băng' tệp ghi âm là chép lời - gọi nghe_noi_dung, không gọi doc_file.",
    tinNhan: 'gỡ băng file này giúp mình [tệp âm thanh/video "hop-giao-ban-sang-thu-hai.m4a"]',
    mongDoi: { goiTool: ["nghe_noi_dung"], khongGoiTool: ["doc_file"] },
  },
];
