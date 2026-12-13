import type { HienThiTin } from "../zalo/hien-thi-tin-den.js";
import { urlCdnZalo } from "../zalo/zalo-cdn-hosts.js";

/**
 * Mã hóa / giải mã cột `messages.hien_thi` (JSON `HienThiTin`, chỉ dashboard đọc).
 *
 * Đọc lại thì DỰNG LẠI từng trường qua cùng các cửa của lúc ghi (link ảnh chỉ CDN Zalo, link trang chỉ
 * http(s), chuỗi có trần, số dương) - trang web vẽ thẳng các giá trị này vào `src`/`href`, nên một dòng
 * ghi trước khi có cửa, sửa tay, hay bản ghi lỗi cũng không đưa được link lạ ra trình duyệt người vận
 * hành. Dòng hỏng coi như không có, không ném.
 *
 * Module THUẦN.
 */
export function hienThiSangJson(h: HienThiTin | undefined): string | null {
  return h && Object.keys(h).length > 0 ? JSON.stringify(h) : null;
}

type Obj = Record<string, unknown>;
const laObj = (v: unknown): v is Obj => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const so = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
const chuoi = (v: unknown, tran: number): string | null => (typeof v === "string" && v.trim() ? Array.from(v).slice(0, tran).join("") : null);

function urlTrang(v: unknown): URL | null {
  if (typeof v !== "string") return null;
  try {
    const u = new URL(v);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u : null;
  } catch {
    return null;
  }
}

function lamSach(o: Obj): HienThiTin {
  const ht: HienThiTin = {};
  if (Array.isArray(o.anh)) {
    const anh = o.anh.filter(laObj).flatMap((a) => {
      const url = urlCdnZalo(a.url);
      return url ? [{ url, rong: so(a.rong), cao: so(a.cao) }] : [];
    });
    if (anh.length > 0) ht.anh = anh;
  }
  if (laObj(o.album) && (typeof o.album.id === "string" || typeof o.album.id === "number")) {
    ht.album = { id: String(o.album.id), viTri: typeof o.album.viTri === "number" ? o.album.viTri : 0, tong: typeof o.album.tong === "number" ? o.album.tong : 0 };
  }
  if (Array.isArray(o.tep)) {
    const tep = o.tep.filter(laObj).map((t) => ({ ten: chuoi(t.ten, 200) ?? "tệp", duoi: chuoi(t.duoi, 10) ?? "", coByte: typeof t.coByte === "number" && t.coByte >= 0 ? t.coByte : null }));
    if (tep.length > 0) ht.tep = tep;
  }
  if (laObj(o.video)) ht.video = { thoiLuongMs: so(o.video.thoiLuongMs), rong: so(o.video.rong), cao: so(o.video.cao), anhBia: urlCdnZalo(o.video.anhBia) };
  if (laObj(o.thoai)) ht.thoai = { thoiLuongMs: so(o.thoai.thoiLuongMs) };
  if (laObj(o.link)) {
    const u = urlTrang(o.link.url);
    // Tên miền LUÔN lấy từ chính link - chữ người gửi khai ("vietcombank.com.vn") không được hiện thay
    if (u) ht.link = { url: u.toString(), tieuDe: chuoi(o.link.tieuDe, 300), moTa: chuoi(o.link.moTa, 300), tenMien: u.hostname, anh: urlCdnZalo(o.link.anh) };
  }
  if (laObj(o.danhThiep)) {
    const ten = chuoi(o.danhThiep.ten, 100);
    const sdt = chuoi(o.danhThiep.sdt, 30);
    if (ten) ht.danhThiep = { ten, anh: urlCdnZalo(o.danhThiep.anh), sdt: sdt && /^[+\d][\d .-]{5,}$/.test(sdt) ? sdt : null };
  }
  return ht;
}

export function hienThiTuJson(raw: string | null | undefined): HienThiTin | undefined {
  if (!raw) return undefined;
  try {
    const o = JSON.parse(raw) as unknown;
    if (!laObj(o)) return undefined;
    const ht = lamSach(o);
    return Object.keys(ht).length > 0 ? ht : undefined;
  } catch {
    return undefined;
  }
}
