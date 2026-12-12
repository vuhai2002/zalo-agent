/**
 * Dãy khung nén GỌN: vị trí / cỡ / thời lượng nằm trong typed array, KHÔNG một
 * object hay một Buffer view cho mỗi khung.
 *
 * Vì sao bắt buộc - đo bằng chính bộ cắt bản đầu: một MP4 dựng ác ý 1,91 MB
 * (bảng cỡ-mẫu-chung khai 2 triệu mẫu 1 byte) đẩy RSS từ 73 lên 946 MB, một
 * luồng ADTS 10 MB toàn khung 7 byte lên 473 MB - container chỉ có 768 MB và
 * tệp đó tới được qua một tin thoại tự chép. Mỗi khung một object + Buffer view
 * tốn vài trăm byte; ở đây là 20 byte.
 *
 * Hai trần chặn NGAY LÚC THÊM, người tách thấy `false` là dừng đọc tiếp:
 *  - tổng thời lượng vượt `tranGiay` (trần phút mỗi tệp) - tệp quá dài bị từ
 *    chối trước khi dựng đoạn nào, không phải sau khi đã chép hết byte;
 *  - số khung vượt `tranSo` - chặn tệp khai thời lượng mẫu bằng 0 (MP4 cho
 *    phép) để lách trần thời lượng.
 */

/** Khung/giây tối đa của định dạng thật: MP3 Layer I 48 kHz = 125, AAC 96 kHz = 93,75 */
export const KHUNG_MOI_GIAY_TOI_DA = 130;

export type LyDoVuot = "qua-dai" | "qua-nhieu";

export class DayKhung {
  so = 0;
  tongGiay = 0;
  vuot: LyDoVuot | null = null;
  viTri = new Float64Array(1024);
  co = new Uint32Array(1024);
  giay = new Float64Array(1024);

  constructor(
    readonly tranGiay = Number.POSITIVE_INFINITY,
    readonly tranSo = Number.POSITIVE_INFINITY,
  ) {}

  /** Trần số khung suy từ trần thời lượng */
  static theoTranGiay(tranGiay: number): DayKhung {
    return new DayKhung(tranGiay, Number.isFinite(tranGiay) ? Math.ceil(tranGiay * KHUNG_MOI_GIAY_TOI_DA) + 100 : Number.POSITIVE_INFINITY);
  }

  /** `false` = vượt trần (đã ghi `vuot`), người tách phải dừng */
  them(viTri: number, co: number, giay: number): boolean {
    if (this.tongGiay + giay > this.tranGiay) {
      this.vuot = "qua-dai";
      return false;
    }
    if (this.so >= this.tranSo) {
      this.vuot = "qua-nhieu";
      return false;
    }
    if (this.so === this.co.length) this.noRong();
    this.viTri[this.so] = viTri;
    this.co[this.so] = co;
    this.giay[this.so] = giay;
    this.so++;
    this.tongGiay += giay;
    return true;
  }

  private noRong(): void {
    const n = this.co.length * 2;
    const viTri = new Float64Array(n);
    const co = new Uint32Array(n);
    const giay = new Float64Array(n);
    viTri.set(this.viTri);
    co.set(this.co);
    giay.set(this.giay);
    this.viTri = viTri;
    this.co = co;
    this.giay = giay;
  }
}
