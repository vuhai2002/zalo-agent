import { coKhaiCua, docParams } from "./zalo-content-params.js";
import { urlCdnZalo } from "./zalo-cdn-hosts.js";
import type { IncomingFile, IncomingImage } from "./zalo-message-parser.js";

/**
 * Dữ liệu HIỂN THỊ của một tin đến - để trang Sessions trên dashboard dựng tin như Zalo (ảnh, thẻ tệp,
 * ô video, tin thoại, thẻ link, danh thiếp). Lưu cột `messages.hien_thi` lúc nhận tin vì dữ liệu gốc
 * của Zalo (`rawData`) không được lưu; chữ cho model vẫn ở `content`, không đọc cột này.
 *
 * Mọi chuỗi ở đây do NGƯỜI GỬI khai: link ảnh chỉ giữ khi trỏ CDN Zalo (`urlCdnZalo`), link trang chỉ
 * http(s), chuỗi có trần độ dài. Hình dạng payload đối chiếu repo kho lưu trữ tin Zalo của chủ bot
 * (`zalo-link-preview.ts`, `zalo-video-info.ts`, `zalo-contact-card.ts`, `zalo-photo-album.ts`).
 *
 * Module THUẦN.
 */
export type HienThiTin = {
  /** Ảnh của tin (link CDN Zalo) kèm cỡ để giữ đúng tỉ lệ khung trước khi ảnh tải xong */
  anh?: { url: string; rong: number | null; cao: number | null }[];
  /** Ảnh thuộc một album (nhiều ảnh gửi cùng lúc, mỗi ảnh một tin): cùng `id` thì gộp một lưới */
  album?: { id: string; viTri: number; tong: number };
  /** Tệp gửi kèm (không phải ảnh, thoại, video) */
  tep?: { ten: string; duoi: string; coByte: number | null }[];
  video?: { thoiLuongMs: number | null; rong: number | null; cao: number | null; anhBia: string | null };
  thoai?: { thoiLuongMs: number | null };
  link?: { url: string; tieuDe: string | null; moTa: string | null; tenMien: string; anh: string | null };
  danhThiep?: { ten: string; anh: string | null; sdt: string | null };
};

const TRAN_CHU = 300;

function chu(v: unknown, tran = TRAN_CHU): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t && t !== "undefined" ? Array.from(t).slice(0, tran).join("") : null;
}

const soDuong = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

function urlHttp(v: unknown): URL | null {
  const s = chu(v, 2000);
  if (!s) return null;
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

function docJson(v: unknown): Record<string, unknown> {
  if (typeof v !== "string") return {};
  try {
    const j = JSON.parse(v) as unknown;
    return j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Cỡ khung theo params; video xoay 90/270 độ thì đổi chiều để ô đứng đúng */
function khung(p: Record<string, unknown>): { rong: number | null; cao: number | null } {
  const xoay = Number(p.video_rotation) === 90 || Number(p.video_rotation) === 270;
  const w = soDuong(p.width ?? p.video_width);
  const h = soDuong(p.height ?? p.video_height);
  return xoay ? { rong: h, cao: w } : { rong: w, cao: h };
}

function album(p: Record<string, unknown>): HienThiTin["album"] {
  const id = p.group_layout_id;
  if (Number(p.is_group_layout) !== 1 || (typeof id !== "number" && typeof id !== "string") || String(id) === "") return undefined;
  const viTri = Number(p.id_in_group);
  const tong = Number(p.total_item_in_group);
  return { id: String(id), viTri: Number.isFinite(viTri) ? viTri : 0, tong: Number.isFinite(tong) ? tong : 0 };
}

function theLink(c: Record<string, unknown>): HienThiTin["link"] {
  if (c.action !== "recommened.link") return undefined;
  const u = urlHttp(c.href) ?? urlHttp(c.title);
  if (!u) return undefined;
  const p = docParams(c.params);
  const url = u.toString();
  const goTay = chu(c.title);
  const khac = (s: string | null) => (s && s !== url && s !== goTay ? s : null);
  const tieuDe = khac(chu(p.mediaTitle));
  const moTa = khac(chu(c.description));
  return { url, tieuDe, moTa: moTa === tieuDe ? null : moTa, tenMien: chu(p.src, 100) ?? u.hostname, anh: urlCdnZalo(c.thumb) };
}

function danhThiep(c: Record<string, unknown>): HienThiTin["danhThiep"] {
  if (c.action !== "recommened.user" || !/^\d+$/.test(String(c.params ?? ""))) return undefined;
  const ten = chu(c.title, 100);
  if (!ten) return undefined;
  const sdt = chu(docJson(c.description).phone, 30);
  return { ten, anh: urlCdnZalo(c.thumb), sdt: sdt && /^[+\d][\d .-]{5,}$/.test(sdt) ? sdt : null };
}

export function hienThiTinDen(msg: { images: IncomingImage[]; files?: IncomingFile[]; rawData: Record<string, unknown> }): HienThiTin | undefined {
  const msgType = String(msg.rawData.msgType ?? "");
  const content = msg.rawData.content;
  const c = content && typeof content === "object" && !Array.isArray(content) ? (content as Record<string, unknown>) : {};
  const p = docParams(c.params);
  const ht: HienThiTin = {};

  const anh = msg.images.flatMap((a) => {
    const url = urlCdnZalo(a.url);
    return url ? [{ url, ...(msgType.includes("photo") ? khung(p) : { rong: null, cao: null }) }] : [];
  });
  if (anh.length > 0) {
    ht.anh = anh;
    const ab = album(p);
    if (ab) ht.album = ab;
  }

  for (const f of msg.files ?? []) {
    if (f.loai === "video") {
      ht.video = { thoiLuongMs: f.thoiLuongKhaiMs ?? null, ...khung(p), anhBia: urlCdnZalo(c.thumb) };
    } else if (f.loai === "thoai") {
      ht.thoai = { thoiLuongMs: f.thoiLuongKhaiMs ?? null };
    } else {
      (ht.tep ??= []).push({ ten: chu(f.ten, 200) ?? "tệp", duoi: chu(f.duoiKhai, 10) ?? "", coByte: f.coKhai ?? coKhaiCua(p.fileSize) });
    }
  }

  const link = msgType === "chat.recommended" ? theLink(c) : undefined;
  if (link) ht.link = link;
  const the = msgType === "chat.recommended" ? danhThiep(c) : undefined;
  if (the) ht.danhThiep = the;

  return Object.keys(ht).length > 0 ? ht : undefined;
}
