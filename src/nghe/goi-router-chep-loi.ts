import type { DoanAmThanh } from "./kieu-am-thanh.js";

/**
 * Gửi MỘT đoạn âm thanh (<= 120 giây) tới endpoint chép lời OpenAI-compatible
 * của router: `POST <baseUrl>/audio/transcriptions`, multipart `file` + `model`
 * + `response_format=json`, trả `{text}`.
 *
 * Hợp đồng đo trên router thật (9Router 0.5.131, model `cx/transcribe`):
 *  - CHỈ nhận tên `provider/model`; tên combo trả 400 "Invalid model format".
 *  - Router tự giải mã bằng ffmpeg; trần 25 MiB (413) và 120 giây (400
 *    "Audio duration exceeds 120 seconds") mỗi lần gọi.
 *  - 2 việc cùng lúc trên CẢ router (503 "Transcription capacity reached") -
 *    app khác của người dùng cũng có thể đang giữ suất, nên phải chờ rồi thử lại.
 *  - Khóa không được phép dùng model -> 403.
 *
 * Không ném: mọi nhánh trả kết quả có mã để tầng trên chọn câu nói. Không log
 * gì ở đây - nội dung chép ra là lời người dùng.
 */

export type MaLoiRouter =
  /** Chưa cấu hình / khóa không được dùng model / sai tên model - người vận hành phải sửa */
  | "cau-hinh"
  /** Đoạn dài hơn trần router (bộ cắt lẽ ra đã chặn) hoặc quá 25 MiB */
  | "qua-dai"
  /** Router không giải mã được âm thanh */
  | "khong-giai-ma"
  /** Router hết suất chép lời sau khi đã chờ thử lại */
  | "qua-tai"
  /** Mạng / 5xx / hết giờ sau khi đã thử lại */
  | "tam-thoi"
  /** `signal` của caller đã hủy (hết hạn lượt) - KHÔNG phải lỗi router, không thử lại */
  | "het-gio";

export type KetQuaGoiRouter = { ok: true; chu: string } | { ok: false; ma: MaLoiRouter; chiTiet: string };

export type CauHinhRouterChepLoi = { url: string; apiKey: string; model: string };

export type PhuThuocGoiRouter = {
  fetch: typeof fetch;
  /** Ngủ chờ thử lại; `signal` hủy thì phải tỉnh NGAY (resolve, không ném) */
  ngu: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** `null` = chưa có router dùng được (provider gọi thẳng hãng, thiếu base URL) */
  cauHinh: () => CauHinhRouterChepLoi | null;
  /** Trần mỗi lần gọi. Router tự cắt ở 60 giây; để rộng hơn chút cho mạng chậm. */
  hanMsMoiLan: number;
};

/** Số lần chờ khi router báo hết suất - mỗi đoạn mất 4-8 giây nên chờ vài lượt là có chỗ */
export const SO_LAN_CHO_QUA_TAI = 6;
/** Số lần thử với lỗi mạng / 5xx: thêm đúng một lần */
export const SO_LAN_THU_TAM_THOI = 2;

const nghiQuaTai = (lan: number, retryAfterGiay: number | null): number =>
  Math.min(30_000, retryAfterGiay !== null ? retryAfterGiay * 1000 : 2000 * 2 ** lan);

async function docLoi(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: unknown } | string } | null;
  const loi = body?.error;
  const msg = typeof loi === "string" ? loi : typeof loi?.message === "string" ? loi.message : "";
  return msg.slice(0, 300);
}

type PhanLoai = { ketThuc: KetQuaGoiRouter } | { thuLai: "qua-tai" | "tam-thoi"; chiTiet: string; retryAfter: number | null };

async function phanLoai(res: Response): Promise<PhanLoai> {
  if (res.ok) {
    const body = (await res.json().catch(() => null)) as { text?: unknown } | null;
    if (typeof body?.text === "string") return { ketThuc: { ok: true, chu: body.text } };
    return { thuLai: "tam-thoi", chiTiet: "router trả phản hồi không có text", retryAfter: null };
  }
  const msg = await docLoi(res);
  const chiTiet = `HTTP ${res.status}${msg ? `: ${msg}` : ""}`;
  if (res.status === 413) return { ketThuc: { ok: false, ma: "qua-dai", chiTiet } };
  if (res.status === 400) {
    if (/duration exceeds/i.test(msg)) return { ketThuc: { ok: false, ma: "qua-dai", chiTiet } };
    if (/model|form field|response format/i.test(msg)) return { ketThuc: { ok: false, ma: "cau-hinh", chiTiet } };
    return { ketThuc: { ok: false, ma: "khong-giai-ma", chiTiet } };
  }
  const ra = Number(res.headers.get("retry-after"));
  const retryAfter = Number.isFinite(ra) && ra > 0 ? ra : null;
  if (res.status === 429 || (res.status === 503 && /capacity/i.test(msg))) return { thuLai: "qua-tai", chiTiet, retryAfter };
  if (res.status >= 500) return { thuLai: "tam-thoi", chiTiet, retryAfter: null };
  // 401/403 (khóa không được dùng model), 404 (router cũ chưa có endpoint)...
  return { ketThuc: { ok: false, ma: "cau-hinh", chiTiet } };
}

const HUY: KetQuaGoiRouter = { ok: false, ma: "het-gio", chiTiet: "caller đã hủy" };

export async function goiRouterChepLoi(doan: DoanAmThanh, deps: PhuThuocGoiRouter, signal?: AbortSignal): Promise<KetQuaGoiRouter> {
  const cfg = deps.cauHinh();
  if (!cfg) return { ok: false, ma: "cau-hinh", chiTiet: "chưa cấu hình router OpenAI-compatible (base URL + API key)" };

  let lanQuaTai = 0;
  let lanTamThoi = 0;
  for (;;) {
    if (signal?.aborted) return HUY;
    const form = new FormData();
    form.append("file", new Blob([doan.byte], { type: doan.mime }), doan.tenTep);
    form.append("model", cfg.model);
    form.append("response_format", "json");

    let pl: PhanLoai;
    try {
      const res = await deps.fetch(cfg.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfg.apiKey}` },
        body: form,
        signal: signal ? AbortSignal.any([AbortSignal.timeout(deps.hanMsMoiLan), signal]) : AbortSignal.timeout(deps.hanMsMoiLan),
      });
      pl = await phanLoai(res);
    } catch (err) {
      if (signal?.aborted) return HUY;
      const hetGio = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
      pl = { thuLai: "tam-thoi", chiTiet: hetGio ? "hết giờ chờ router" : "lỗi mạng khi gọi router", retryAfter: null };
    }
    if ("ketThuc" in pl) return pl.ketThuc;

    if (pl.thuLai === "qua-tai") {
      if (++lanQuaTai > SO_LAN_CHO_QUA_TAI) return { ok: false, ma: "qua-tai", chiTiet: pl.chiTiet };
      await deps.ngu(nghiQuaTai(lanQuaTai - 1, pl.retryAfter), signal);
    } else {
      if (++lanTamThoi >= SO_LAN_THU_TAM_THOI) return { ok: false, ma: "tam-thoi", chiTiet: pl.chiTiet };
      await deps.ngu(1500, signal);
    }
  }
}
