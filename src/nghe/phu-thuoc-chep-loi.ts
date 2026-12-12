import { taoGioiHanLuotTai } from "../attachments/gioi-han-luot-tai-tep.js";
import { taiTepZalo } from "../attachments/tai-tep-zalo.js";
import { getAgentForAccount } from "../config/agent-store.js";
import { env } from "../config/env.js";
import { laGoiThangHang } from "../config/llm-provider-kind.js";
import { getEffectiveLlmSettings } from "../config/runtime-llm-settings.js";
import { getTuning } from "../config/runtime-tuning-settings.js";
import { capNhatNoiDungTin } from "../conversation/history-store.js";
import { createHourlyRateLimit } from "../shared/hourly-rate-limit.js";
import { createLogger } from "../shared/logger.js";
import { layVideoQuaChuoi } from "../video/chuoi-nguon-video.js";
import { xepHangTaiVideo } from "../video/hang-doi-tai-video.js";
import { kiemUrlVideoConSong } from "../video/kiem-url-video-truoc-khi-gui.js";
import { taiAmThanhBangYtDlpVaoRam, taiBangYtDlpVaoRam, taiTuUrlVaoRam } from "../video/tai-video-vao-ram.js";
import type { PhuThuocChepLoi } from "./chep-loi-am-thanh.js";
import type { PhuThuocChepThoaiTrongLuot } from "./chep-loi-tin-thoai-trong-luot.js";
import { goiRouterChepLoi, type CauHinhRouterChepLoi } from "./goi-router-chep-loi.js";
import type { PhuThuocLoiThoaiLink } from "./lay-loi-thoai-link.js";
import { layLoiThoaiTep, type PhuThuocLoiThoaiTep } from "./lay-loi-thoai-tep.js";

/**
 * Nối bộ chép lời với cấu hình THẬT. Đọc cấu hình mỗi lần gọi - đổi khóa/base
 * URL/trần trên dashboard là lời gọi kế tiếp ăn ngay. Chỉ log mã lỗi + chữ lỗi
 * của ROUTER (máy của người vận hành) - không log bản chép, không log href.
 */

const log = createLogger("nghe");

/**
 * Trần byte tin nhắn thoại: Zalo cho thu tối đa 5 phút, AAC 44,1 kHz mono đo
 * được ~64 kbps -> ~2,4 MB. 10 MB là rộng gấp 4 mà vẫn không cho một "tin
 * thoại" khai man thành tệp trăm MB nằm ngoài hàng đợi tải video.
 */
const TRAN_BYTE_TIN_THOAI = 10 * 1024 * 1024;

/**
 * Router cho 2 việc chép lời cùng lúc trên TOÀN máy (đo: 503 "Transcription
 * capacity reached"), nên phía bot cũng giữ đúng 2 - vượt là tự chuốc 503.
 * Mỗi việc tối đa 1 suất: tệp dài không chiếm cả hai.
 */
const luotRouter = taoGioiHanLuotTai({ toiDa: 2, toiDaMoiKey: 1 });

/** Tin thoại giữ byte (<= 10 MB) khi tải + cắt: 3 cả máy, 1 mỗi người gửi */
const luotTaiThoai = taoGioiHanLuotTai({ toiDa: 3, toiDaMoiKey: 1 });

const gioiHanPhut = createHourlyRateLimit({
  limit: () => getTuning("TRANSCRIBE_MAX_MINUTES_PER_HOUR"),
  buildReason: ({ used, limit, waitMinutes }) =>
    `Đã chép ${used}/${limit} phút âm thanh trong 1 giờ qua, thử lại sau ${waitMinutes} phút`,
});

/** Endpoint chép lời chỉ có ở router OpenAI-compatible - gọi thẳng hãng thì không có */
export function cauHinhRouterChepLoi(): CauHinhRouterChepLoi | null {
  const s = getEffectiveLlmSettings();
  if (laGoiThangHang(s.provider) || !s.baseUrl || !s.apiKey) return null;
  return { url: `${s.baseUrl.replace(/\/+$/, "")}/audio/transcriptions`, apiKey: s.apiKey, model: env.TRANSCRIBE_MODEL };
}

export const coRouterChepLoi = (): boolean => cauHinhRouterChepLoi() !== null;

/** Ngủ chờ thử lại, tỉnh ngay khi `signal` hủy */
function ngu(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((r) => {
    if (signal?.aborted) return r();
    const t = setTimeout(r, ms);
    signal?.addEventListener("abort", () => (clearTimeout(t), r()), { once: true });
  });
}

export function taoPhuThuocChepLoi(): PhuThuocChepLoi {
  return {
    goiRouter: async (doan, signal) => {
      const kq = await goiRouterChepLoi(doan, { fetch: (...a) => fetch(...a), ngu, cauHinh: cauHinhRouterChepLoi, hanMsMoiLan: 90_000 }, signal);
      if (!kq.ok && kq.ma !== "het-gio") log.warn({ ma: kq.ma, chiTiet: kq.chiTiet, giay: Math.round(doan.ketThucGiay - doan.batDauGiay) }, "Router chép lời trả lỗi");
      return kq;
    },
    coRouter: coRouterChepLoi,
    giuLuotRouter: (viecKey) => luotRouter.giu(viecKey),
    gioiHanPhut,
    tranPhutMoiTep: () => getTuning("TRANSCRIBE_MAX_MINUTES_PER_FILE"),
  };
}

async function trongLuot<T>(giu: Promise<() => void>, viec: () => Promise<T>): Promise<T> {
  const nha = await giu;
  try {
    return await viec();
  } finally {
    nha();
  }
}

export function taoPhuThuocLoiThoaiTep(): PhuThuocLoiThoaiTep {
  return {
    ...taoPhuThuocChepLoi(),
    taiTep: (href, maxBytes, duoiKhai, hanTongMs, signal) => taiTepZalo(href, maxBytes, undefined, duoiKhai, hanTongMs, signal),
    xepHangTai: (viec) => xepHangTaiVideo(viec, getTuning("VIDEO_MAX_CONCURRENT")),
    xepHangTaiThoai: (key, viec) => trongLuot(luotTaiThoai.giu(key), viec),
    tranByte: (t) => (t.loai === "thoai" ? TRAN_BYTE_TIN_THOAI : getTuning("VIDEO_MAX_SIZE_MB") * 1024 * 1024),
  };
}

/**
 * Phụ thuộc thật cho việc chép tin thoại trong lượt. Công tắc là tool
 * `nghe_noi_dung` (tắt ở agent HOẶC account) - cùng phép giao với
 * `listAvailableTools`, đọc thẳng `disabledTools` như `nen-nap-san-tep.ts` để
 * khỏi kéo cả catalog tool vào đường xử lý lượt.
 */
export function taoPhuThuocChepThoaiTrongLuot(account: { agentId: string; disabledTools: string[] }): PhuThuocChepThoaiTrongLuot {
  const deps = taoPhuThuocLoiThoaiTep();
  return {
    duocNghe: () =>
      !account.disabledTools.includes("nghe_noi_dung") && !getAgentForAccount(account.agentId).disabledTools.includes("nghe_noi_dung"),
    layLoi: async (tepId, nguoiGuiKey, signal) => {
      const kq = await layLoiThoaiTep(tepId, { nguoiGuiKey, now: new Date(), signal }, deps);
      if (!kq.ok) log.warn({ tepId, ma: kq.ma, chiTiet: kq.chiTiet }, "Không chép được tin thoại trong lượt");
      return kq;
    },
    hanMs: () => getTuning("TRANSCRIBE_VOICE_TURN_TIMEOUT_SECONDS") * 1000,
    capNhatLichSu: capNhatNoiDungTin,
  };
}

/** Đường link video: dùng chung chuỗi nguồn, bộ dò, bộ tải và hàng đợi với `tai_video` */
export function taoPhuThuocLoiThoaiLink(): PhuThuocLoiThoaiLink {
  return {
    ...taoPhuThuocChepLoi(),
    layVideo: layVideoQuaChuoi,
    kiemUrl: kiemUrlVideoConSong,
    taiUrl: taiTuUrlVaoRam,
    taiVideoYtDlp: taiBangYtDlpVaoRam,
    taiTiengYtDlp: taiAmThanhBangYtDlpVaoRam,
    xepHangTai: (viec) => xepHangTaiVideo(viec, getTuning("VIDEO_MAX_CONCURRENT")),
    tranByte: () => getTuning("VIDEO_MAX_SIZE_MB") * 1024 * 1024,
    cauHinhNguon: () => ({ soLanThu: getTuning("VIDEO_SOURCE_RETRIES"), nghiMs: getTuning("VIDEO_RETRY_DELAY_MS") }),
  };
}
