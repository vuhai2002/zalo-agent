import { BoDoc, cacHopCon, docVersionFlags, timHop, type HopMp4 } from "./hop-mp4.js";

/**
 * Duyệt mẫu (vị trí, cỡ, thời lượng) của MỘT track MP4 theo hai kiểu đóng gói:
 *  - thường: bảng `stsz/stco/co64/stsc/stts` trong `stbl` (ghi âm điện thoại,
 *    video TikTok);
 *  - phân mảnh: `moof/traf/trun` (luồng tiếng DASH của Facebook/IG).
 *
 * ĐỌC THẲNG từ buffer theo chỉ số, KHÔNG dựng mảng cho bảng nào: bảng khai số
 * phần tử bao nhiêu cũng chỉ tốn đúng số vòng lặp tới khi `them` bảo dừng (bản
 * đầu dựng `number[][]` cho từng bảng - một tệp vài MB là cả trăm MB RAM).
 * `them` trả `false` = dừng (chạm trần); `thoiLuong` theo đơn vị timescale.
 * Mẫu trỏ ra ngoài tệp (tệp cụt) hoặc vị trí âm thì dừng, giữ phần trước.
 */

export type ThemMau = (viTri: number, co: number, thoiLuong: number) => boolean;

type Bang = { tu: number; so: number };

/** Bảng `[đếm][phần tử cỡ moiPhanTu]` sau version/flags (+ `boQua` byte) - chỉ nhận khi đủ byte */
function bang(buf: Buffer, h: HopMp4 | undefined, moiPhanTu: number, boQua = 0): Bang | null {
  if (!h) return null;
  const d = new BoDoc(buf, h.noiDung + 4 + boQua, h.ket);
  const so = d.u32();
  if (so === null || so * moiPhanTu > d.conLai()) return null;
  return { tu: d.p, so };
}

export function duyetMauStbl(buf: Buffer, stbl: HopMp4, them: ThemMau): boolean {
  const stszHop = timHop(buf, stbl, "stsz");
  if (!stszHop || stszHop.noiDung + 12 > stszHop.ket) return false;
  const coChung = buf.readUInt32BE(stszHop.noiDung + 4);
  const soMau = buf.readUInt32BE(stszHop.noiDung + 8);
  if (coChung === 0 && 12 + soMau * 4 > stszHop.ket - stszHop.noiDung) return false;
  const coMau = (i: number) => coChung || buf.readUInt32BE(stszHop.noiDung + 12 + i * 4);

  const stco = bang(buf, timHop(buf, stbl, "stco"), 4);
  const co64 = stco ? null : bang(buf, timHop(buf, stbl, "co64"), 8);
  const chunk = stco ?? co64;
  const stsc = bang(buf, timHop(buf, stbl, "stsc"), 12);
  const stts = bang(buf, timHop(buf, stbl, "stts"), 8);
  if (!chunk || !stsc || !stts || stsc.so === 0) return false;
  const offset = (c: number) =>
    stco ? buf.readUInt32BE(stco.tu + c * 4) : Number(buf.readBigUInt64BE(co64!.tu + c * 8));

  // Con trỏ stts: đếm còn lại trong mục hiện tại; hết bảng thì mượn delta cuối
  let muc = -1;
  let conLai = 0;
  let delta = 0;
  const deltaKe = (): number => {
    while (conLai === 0 && muc + 1 < stts.so) {
      muc++;
      conLai = buf.readUInt32BE(stts.tu + muc * 8);
      delta = buf.readUInt32BE(stts.tu + muc * 8 + 4);
    }
    if (conLai > 0) conLai--;
    return delta;
  };

  let mau = 0;
  let run = 0;
  for (let c = 0; c < chunk.so && mau < soMau; c++) {
    while (run + 1 < stsc.so && buf.readUInt32BE(stsc.tu + (run + 1) * 12) <= c + 1) run++;
    const moiChunk = buf.readUInt32BE(stsc.tu + run * 12 + 4);
    let viTri = offset(c);
    for (let s = 0; s < moiChunk && mau < soMau; s++) {
      const co = coMau(mau);
      if (!Number.isSafeInteger(viTri) || viTri + co > buf.length) return true;
      if (!them(viTri, co, deltaKe())) return true;
      viTri += co;
      mau++;
    }
  }
  return true;
}

type MacDinh = { thoiLuong: number; co: number };

function macDinhTrex(buf: Buffer, moov: HopMp4, trackId: number): MacDinh {
  const mvex = timHop(buf, moov, "mvex");
  for (const trex of mvex ? cacHopCon(buf, mvex.noiDung, mvex.ket).filter((h) => h.loai === "trex") : []) {
    const d = new BoDoc(buf, trex.noiDung + 4, trex.ket);
    if (d.u32() !== trackId) continue;
    d.u32();
    return { thoiLuong: d.u32() ?? 0, co: d.u32() ?? 0 };
  }
  return { thoiLuong: 0, co: 0 };
}

/** `false` = đã dừng (chạm trần hoặc dữ liệu hỏng) - không duyệt tiếp traf/moof sau */
function duyetTraf(buf: Buffer, moof: HopMp4, traf: HopMp4, trackId: number, md: MacDinh, them: ThemMau): boolean {
  const tfhd = timHop(buf, traf, "tfhd");
  const vf = tfhd && docVersionFlags(buf, tfhd);
  if (!tfhd || !vf) return true;
  const d = new BoDoc(buf, tfhd.noiDung + 4, tfhd.ket);
  if (d.u32() !== trackId) return true;
  let goc = moof.batDau;
  if (vf.flags & 0x1) goc = d.u64() ?? moof.batDau;
  if (vf.flags & 0x2) d.u32();
  const thoiLuongMd = vf.flags & 0x8 ? (d.u32() ?? md.thoiLuong) : md.thoiLuong;
  const coMd = vf.flags & 0x10 ? (d.u32() ?? md.co) : md.co;

  let viTri = goc;
  for (const trun of cacHopCon(buf, traf.noiDung, traf.ket).filter((h) => h.loai === "trun")) {
    const tv = docVersionFlags(buf, trun);
    if (!tv) return false;
    const r = new BoDoc(buf, trun.noiDung + 4, trun.ket);
    const n = r.u32();
    if (n === null) return false;
    if (tv.flags & 0x1) viTri = goc + (r.i32() ?? 0);
    if (tv.flags & 0x4) r.u32();
    const moiMau = [0x100, 0x200, 0x400, 0x800].filter((f) => tv.flags & f).length * 4;
    if (n * moiMau > r.conLai()) return false;
    for (let i = 0; i < n; i++) {
      const thoiLuong = tv.flags & 0x100 ? r.u32()! : thoiLuongMd;
      const co = tv.flags & 0x200 ? r.u32()! : coMd;
      if (tv.flags & 0x400) r.u32();
      if (tv.flags & 0x800) r.u32();
      if (co === 0 || viTri < 0 || viTri + co > buf.length) return false;
      if (!them(viTri, co, thoiLuong)) return false;
      viTri += co;
    }
  }
  return true;
}

/** Mẫu của track trong mọi `moof` cấp đầu, theo thứ tự xuất hiện */
export function duyetMauFragment(buf: Buffer, moov: HopMp4, trackId: number, them: ThemMau): void {
  const md = macDinhTrex(buf, moov, trackId);
  for (const moof of cacHopCon(buf, 0, buf.length).filter((h) => h.loai === "moof")) {
    for (const traf of cacHopCon(buf, moof.noiDung, moof.ket).filter((h) => h.loai === "traf")) {
      if (!duyetTraf(buf, moof, traf, trackId, md, them)) return;
    }
  }
}

/** Có hộp `moof` cấp đầu nào không */
export function laMp4PhanManh(buf: Buffer): boolean {
  return cacHopCon(buf, 0, buf.length).some((h) => h.loai === "moof");
}
