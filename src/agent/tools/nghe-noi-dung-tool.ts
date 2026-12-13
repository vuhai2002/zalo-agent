import { tool } from "ai";
import { z } from "zod";
import { layTepCuaTin as layTepCuaTinThat, layTepGanDay as layTepGanDayThat, type TepDinhKem } from "../../attachments/attachment-store.js";
import { getTuning } from "../../config/runtime-tuning-settings.js";
import { createLogger } from "../../shared/logger.js";
import { cauLoiDayDu } from "../../nghe/cau-loi-nghe.js";
import { layLoiThoaiLink as layLoiThoaiLinkThat } from "../../nghe/lay-loi-thoai-link.js";
import { layLoiThoaiTep as layLoiThoaiTepThat, type KetQuaLoiThoai } from "../../nghe/lay-loi-thoai-tep.js";
import { taoPhuThuocLoiThoaiLink, taoPhuThuocLoiThoaiTep } from "../../nghe/phu-thuoc-chep-loi.js";
import { dungKetQuaNghe } from "./dung-ket-qua-nghe.js";
import type { ToolContext } from "./index.js";
import { MO_TA_NGHE_NOI_DUNG } from "./nghe-noi-dung-tool-description.js";
import { ketQuaLoi } from "./tool-failure-result.js";
import { chonMucCuaTinDuocTraLoi, chonTheoTinDuocTraLoi, THE_NGHE, tinGocDuocTraLoi } from "./tin-goc-duoc-tra-loi.js";

/**
 * Tool `nghe_noi_dung`: chép lời tin thoại / video / ghi âm trong thread, hoặc
 * một link video. Bản chép luôn bọc nonce; mọi nhánh hỏng là `ketQuaLoi`.
 *
 * Nghe một mục trong CHAT (tệp, video, tin thoại của người khác) bật
 * `daDocTep` như `doc_file`: nội dung bên ngoài nằm trong lượt thì các tool ghi
 * bền / tác động ngoài tạm tắt. Hai ngoại lệ có lý do: tin thoại của CHÍNH
 * người đang hỏi (lời của họ, cùng mức tin cậy với chữ họ gõ) và LINK (cùng
 * nếp `web_fetch`, nội dung web không tắt tool).
 *
 * Suất phút tính theo người HỎI - người khiến bot tốn công.
 */

const log = createLogger("nghe-noi-dung");
const SO_MUC_GAN_DAY = 10;

export type PhuThuocNghe = {
  layTepGanDay: (accountId: string, threadId: string, now: Date) => TepDinhKem[];
  layLoiTep: (tepId: number, nguoiGuiKey: string, now: Date, signal?: AbortSignal) => Promise<KetQuaLoiThoai>;
  layLoiLink: (url: string, nguoiGuiKey: string, now: Date, signal?: AbortSignal) => Promise<KetQuaLoiThoai>;
  /** Mục nghe gắn với một dòng tin - chọn đúng mục của tin người dùng đang bấm Trả lời. Bỏ trống = không tra */
  layTepCuaTin?: (accountId: string, threadId: string, historyRowId: number, now: Date) => TepDinhKem[];
};

const phuThuocThat: PhuThuocNghe = {
  layTepGanDay: (a, t, now) => layTepGanDayThat(a, t, now, SO_MUC_GAN_DAY, "nghe"),
  layLoiTep: (id, key, now, signal) => layLoiThoaiTepThat(id, { nguoiGuiKey: key, now, signal }, taoPhuThuocLoiThoaiTep()),
  layLoiLink: (url, key, now, signal) => layLoiThoaiLinkThat(url, { nguoiGuiKey: key, now: now.getTime(), signal }, taoPhuThuocLoiThoaiLink()),
  layTepCuaTin: (a, t, id, now) => layTepCuaTinThat(a, t, id, now, "nghe"),
};

const TEN_LOAI: Record<NonNullable<TepDinhKem["loai"]>, string> = {
  thoai: "Tin nhắn thoại",
  video: "Video gửi trong chat",
  "tep-nghe": "Tệp âm thanh/video",
};

export function createNgheNoiDungTool(ctx: ToolContext, deps: PhuThuocNghe = phuThuocThat) {
  return tool({
    description: MO_TA_NGHE_NOI_DUNG,
    inputSchema: z.object({
      url: z.string().optional().describe("Link video TikTok/Facebook/Instagram cần nghe. Bỏ trống nếu nghe tin thoại/video/tệp trong chat."),
      mucSo: z.coerce
        .number()
        .int()
        .min(0)
        .max(SO_MUC_GAN_DAY)
        .optional()
        .describe("0 = tin thoại/video/tệp âm thanh của tin người dùng đang bấm Trả lời (máy chủ tự lấy, kể cả mục cũ không còn số); 1 = mục mới nhất, 2 = mục trước đó..."),
      tuKyTu: z.coerce.number().int().min(0).default(0).describe("Đọc tiếp từ ký tự thứ mấy (kết quả trước sẽ chỉ số này)"),
    }),
    // `abortSignal` của lượt: lượt hết giờ thì dừng tải + chép, hoàn suất - không
    // để chạy nền tiêu suất phút cho một câu trả lời không còn ai đợi
    execute: async ({ url, mucSo: mucSoTruyen, tuKyTu }, { abortSignal }) => {
      try {
        const now = new Date();
        const nguoiHoiKey = `${ctx.account.id}:${ctx.message.senderId}`;
        const tranPhut = getTuning("TRANSCRIBE_MAX_MINUTES_PER_FILE");
        const tranKyTu = getTuning("ATTACHMENT_READ_MAX_CHARS");

        if (url && url.trim()) {
          const kq = await deps.layLoiLink(url, nguoiHoiKey, now, abortSignal);
          if (!kq.ok) return ketQuaLoi(cauLoiDayDu(kq.ma, kq.chiTiet, tranPhut));
          return dungKetQuaNghe({ nguon: "Link video", nhan: kq.nhan, chu: kq.chu, doanHong: kq.doanHong, tuKyTu, tranKyTu });
        }

        const ds = deps.layTepGanDay(ctx.account.id, ctx.message.threadId, now);
        // Bỏ trống mucSo: mục của tin người dùng đang bấm Trả lời (tra thẳng, kể cả ngoài danh sách gần đây)
        const goc = chonTheoTinDuocTraLoi(mucSoTruyen) ? tinGocDuocTraLoi(ctx.batch) : undefined;
        const chon = chonMucCuaTinDuocTraLoi(goc, goc && deps.layTepCuaTin ? deps.layTepCuaTin(ctx.account.id, ctx.message.threadId, goc.idTinGoc, now) : [], THE_NGHE);
        if (chon.loai === "het-han") {
          return ketQuaLoi(`Tin thoại / video / tệp ghi âm của tin người dùng đang trả lời đã quá hạn lưu (${getTuning("ATTACHMENT_RETENTION_DAYS")} ngày) nên không nghe lại được. Nhờ người dùng gửi lại - đừng nghe mục khác thay vào.`);
        }
        if (chon.loai !== "muc" && ds.length === 0) {
          return ketQuaLoi(
            `Không có tin nhắn thoại, video hay tệp ghi âm nào trong cuộc trò chuyện gần đây (giữ ${getTuning("ATTACHMENT_RETENTION_DAYS")} ngày). Nếu người dùng gửi link video thì truyền url.`,
          );
        }
        const tep = chon.loai === "muc" ? chon.muc : ds[(mucSoTruyen || 1) - 1];
        if (!tep) return ketQuaLoi(`Cuộc trò chuyện chỉ có ${ds.length} mục nghe được gần đây - mucSo ${mucSoTruyen} vượt quá.`);
        const viTri = ds.findIndex((t) => t.id === tep.id);

        const kq = await deps.layLoiTep(tep.id, nguoiHoiKey, now, abortSignal);
        if (!kq.ok) return ketQuaLoi(cauLoiDayDu(kq.ma, kq.chiTiet, tranPhut));

        const cuaNguoiHoi = tep.senderId === ctx.message.senderId;
        if (ctx.trangThaiLuot && !(tep.loai === "thoai" && cuaNguoiHoi)) ctx.trangThaiLuot.daDocTep = true;
        return dungKetQuaNghe({
          nguon: `${TEN_LOAI[tep.loai ?? "tep-nghe"]} (${viTri >= 0 ? `mục ${viTri + 1}` : "của tin người dùng đang trả lời"})`,
          nhan: kq.nhan,
          chu: kq.chu,
          doanHong: kq.doanHong,
          ...(tep.loai === "tep-nghe" ? { tenTep: tep.ten } : {}),
          ...(ctx.message.isGroup ? { nguoiGui: cuaNguoiHoi ? "nguoi-hoi" : "nguoi-khac" } as const : {}),
          tuKyTu,
          tranKyTu,
        });
      } catch (err) {
        // Tool không ném ra agent loop - luật repo. Câu CỐ ĐỊNH: chữ lỗi có thể
        // mang chuỗi của bên thứ ba, mà kết quả lỗi nằm ngoài khối nonce
        log.error({ err }, "nghe_noi_dung lỗi bất ngờ");
        return ketQuaLoi("Nghe nội dung gặp lỗi bất ngờ. Nói thật với người dùng là chưa nghe được, đừng đoán nội dung.");
      }
    },
  });
}
