import { LoiTienTrinhConBiNgat } from "../shared/chay-tien-trinh-con-co-tran.js";
import type { HourlyRateLimit } from "../shared/hourly-rate-limit.js";
import type { KetQuaChepTrang } from "../agent/vision-ocr-page.js";
import type { AnhTrang } from "./render-trang-pdf.js";

/**
 * Điều phối OCR nhiều trang PDF quét: trừ suất theo người gửi -> render JPEG trong tiến trình con ->
 * model chính chép chữ từng ảnh trang.
 *
 * ĐƯỜNG ỐNG: render cụm sau trong lúc đọc cụm trước, `songSong` trang đọc cùng lúc. Đo 5 trang A4 dày
 * chữ: tuần tự 118s, gộp một lời gọi 112s (thời gian nằm ở phần sinh chữ), song song 24s; 10 cùng lúc
 * 26s, 10/10 thành công. Bản cũ render 5 trang xong mới đọc, đọc xong mới render tiếp.
 *
 * THỬ LẠI TỪNG TRANG: lỗi tạm thử lại tối đa 2 lần (chờ ~1s rồi ~3s, có lệch ngẫu nhiên để các luồng
 * không cùng đập lại một lúc), mỗi lần giữ một suất song song; bị siết nhịp thì GIẢM song song cho cả
 * loạt còn lại. Lỗi vĩnh viễn không thử lại. Bản chép bị cắt (chạm trần token ra) đọc lại MỘT lần với
 * trần gấp đôi. Hết lượt thử: trang vào `boQua` (KHÔNG vào cache - lần hỏi sau đọc lại đúng trang đó).
 *
 * Module THUẦN: mọi phụ thuộc truyền vào. Suất tính theo trang THẬT chép xong - trang hỏng hoàn suất.
 * Không bao giờ ném.
 */

export type TrangOcr = { so: number; chu: string; cut: boolean };
export type LyDoBoQuaOcr = "model-khong-doc-anh" | "loi" | "het-tran-gio";
export type KetQuaOcr = { trang: TrangOcr[]; boQua: { so: number; lyDo: LyDoBoQuaOcr }[] };

/** Trần số trang render trong MỘT lần chạy tiến trình con (~1-2 MB JPEG mỗi trang qua IPC) */
export const TRAN_TRANG_MOI_CUM_RENDER = 8;
/** Cụm render ít nhất chừng này trang (bản trước cố định 5), kể cả khi chỉ đọc 1 trang mỗi lúc */
const TRAN_TRANG_TOI_THIEU_MOI_CUM = 5;
/** Chờ trước lần thử lại thứ 1, thứ 2 (nhân hệ số lệch 0,75-1,25) */
export const CHO_THU_LAI_MS = [1_000, 3_000] as const;

export type PhuThuocOcr = {
  docDuocAnh: () => Promise<boolean>;
  render: (buf: Buffer, soTrang: number[]) => Promise<AnhTrang[]>;
  chep: (anh: { base64: string; mediaType: string }, tuyChon: { tranGapDoi: boolean }) => Promise<KetQuaChepTrang>;
  gioiHan: HourlyRateLimit;
  songSong: number;
  /** Tiêm được để test không phải chờ thật */
  ngu?: (ms: number) => Promise<void>;
  random?: () => number;
};

const nguThat = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function ocrCacTrang(buf: Buffer, soTrang: number[], nguoiGuiKey: string, d: PhuThuocOcr): Promise<KetQuaOcr> {
  const thuTu = [...new Set(soTrang)].sort((a, b) => a - b);
  const boQua: KetQuaOcr["boQua"] = [];
  if (!(await d.docDuocAnh().catch(() => false))) {
    return { trang: [], boQua: thuTu.map((so) => ({ so, lyDo: "model-khong-doc-anh" })) };
  }

  const duocLam: number[] = [];
  for (const so of thuTu) {
    if (d.gioiHan.check(nguoiGuiKey).ok) duocLam.push(so);
    else boQua.push({ so, lyDo: "het-tran-gio" });
  }
  const hong = (so: number) => {
    d.gioiHan.hoanSuat(nguoiGuiKey);
    boQua.push({ so, lyDo: "loi" });
  };
  if (duocLam.length === 0) return { trang: [], boQua };

  const ngu = d.ngu ?? nguThat;
  const random = d.random ?? Math.random;
  const trang: TrangOcr[] = [];
  const songSong = Math.max(1, d.songSong);
  // Cỡ cụm render KHÔNG buộc vào số trang đọc song song: hạ song song xuống 1 (router hay trả 429) mà cụm
  // cũng còn 1 trang thì mỗi trang là một lần sinh tiến trình con + nạp lại cả PDF + chiếm khe trích xuất chung
  const kichCum = Math.min(TRAN_TRANG_MOI_CUM_RENDER, Math.max(TRAN_TRANG_TOI_THIEU_MOI_CUM, songSong));

  // Hàng trang đã render chờ đọc + cơ chế đánh thức (đọc chờ render, render chờ bớt hàng)
  const cho: { so: number; jpeg: Uint8Array }[] = [];
  let renderXong = false;
  let nguoiCho: (() => void)[] = [];
  const doi = () => new Promise<void>((r) => nguoiCho.push(r));
  const baoHet = () => {
    const ds = nguoiCho;
    nguoiCho = [];
    ds.forEach((r) => r());
  };

  // Suất đọc có trần ĐỘNG: siết nhịp thì hạ trần cho phần còn lại của loạt
  let tranDoc = songSong;
  let dangDoc = 0;
  const giuSuat = async () => {
    while (dangDoc >= tranDoc) await doi();
    dangDoc++;
  };
  const traSuat = () => {
    dangDoc--;
    baoHet();
  };

  const docMotTrang = async (so: number, jpeg: Uint8Array) => {
    const anh = { base64: Buffer.from(jpeg).toString("base64"), mediaType: "image/jpeg" };
    let soLanThuLai = 0;
    let tranGapDoi = false;
    for (;;) {
      await giuSuat();
      let kq: KetQuaChepTrang;
      try {
        kq = await d.chep(anh, { tranGapDoi }).catch((): KetQuaChepTrang => ({ ok: false, tam: false, sietNhip: false }));
      } finally {
        traSuat();
      }
      if (kq.ok) {
        if (kq.truncated && !tranGapDoi) {
          tranGapDoi = true;
          continue;
        }
        // Bị cắt mà RỖNG (suy luận ăn hết trần, kể cả trần gấp đôi) KHÔNG phải trang trắng: lưu "[trang trống]"
        // là lần hỏi sau không đọc lại trang đó nữa - coi như hỏng (không lưu, hoàn suất)
        if (kq.truncated && !kq.text.trim()) {
          hong(so);
          return;
        }
        // Rỗng mà không lỗi = trang trắng thật: coi như đã chép, không hoàn suất
        trang.push({ so, chu: kq.text.trim() ? kq.text : "[trang trống]", cut: kq.truncated });
        return;
      }
      if (kq.sietNhip) tranDoc = Math.max(1, Math.ceil(tranDoc / 2));
      if (!kq.tam || soLanThuLai >= CHO_THU_LAI_MS.length) {
        hong(so);
        return;
      }
      await ngu(CHO_THU_LAI_MS[soLanThuLai]! * (0.75 + 0.5 * random()));
      soLanThuLai++;
    }
  };

  const render = async () => {
    try {
      for (let i = 0; i < duocLam.length; i += kichCum) {
        // Giữ hàng chờ đọc tối đa ~2 cụm ảnh trong RAM
        while (cho.length >= 2 * kichCum) await doi();
        const cum = duocLam.slice(i, i + kichCum);
        let anh: AnhTrang[];
        try {
          anh = await d.render(buf, cum);
        } catch (err) {
          // HẾT GIỜ thì dừng hẳn: tệp render chậm cỡ này thì cụm sau cũng chậm, mỗi cụm lại chiếm trọn
          // chỗ DUY NHẤT của hàng đợi trích xuất dùng chung. Lỗi khác (vượt RAM ở một trang độc) thì chỉ
          // mất cụm đó - các cụm sau vẫn đáng thử.
          if (err instanceof LoiTienTrinhConBiNgat && err.lyDo === "het-gio") {
            duocLam.slice(i).forEach(hong);
            return;
          }
          cum.forEach(hong);
          continue;
        }
        const coAnh = new Map(anh.map((a) => [a.so, a]));
        for (const so of cum) {
          const a = coAnh.get(so);
          if (a) cho.push({ so, jpeg: a.jpeg });
          else hong(so);
        }
        baoHet();
      }
    } finally {
      renderXong = true;
      baoHet();
    }
  };

  const tho = async () => {
    for (;;) {
      const viec = cho.shift();
      if (!viec) {
        if (renderXong) return;
        await doi();
        continue;
      }
      baoHet(); // hàng vừa bớt - đánh thức bên render đang chờ
      await docMotTrang(viec.so, viec.jpeg);
    }
  };

  await Promise.all([render(), ...Array.from({ length: songSong }, tho)]);
  return { trang: trang.sort((a, b) => a.so - b.so), boQua: boQua.sort((a, b) => a.so - b.so) };
}
