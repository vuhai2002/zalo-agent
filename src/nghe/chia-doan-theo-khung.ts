/**
 * Chọn chỗ cắt một dãy khung thành các đoạn không dài quá `toiDaGiay`.
 *
 * Router chỉ nhận <= 120 giây mỗi lần, nên đoạn mặc định 110 giây (chừa biên
 * cho khung lẻ). Cắt ngang một từ là mất từ đó ở cả hai đoạn - nên trong cửa
 * sổ `[toiDa - cuaSo, toiDa]` giây cuối, chọn chỗ có CỠ KHUNG trung bình nhỏ
 * nhất: AAC/MP3 nén khung im lặng rất nhỏ, nên cỡ khung là thước đo im lặng
 * không cần giải mã. Luồng bitrate cố định (cỡ khung gần như đều) thì mọi
 * điểm như nhau và chỗ cắt rơi về đầu cửa sổ - vẫn đúng trần, chỉ không né được
 * giữa từ.
 *
 * Hàm thuần: trả CHỈ SỐ khung, không đụng byte. Nhận mảng thời lượng + cỡ khung
 * (typed array của `DayKhung`) và số khung dùng thật `n`.
 */

export type KhoangDoan = { tuKhung: number; denKhung: number; batDauGiay: number; ketThucGiay: number };

/** Nửa bề rộng cửa sổ đo độ ồn quanh mỗi điểm cắt, giây */
const NUA_CUA_SO_DO = 0.25;

export function chiaDoanTheoKhung(
  giay: ArrayLike<number>,
  coKhung: ArrayLike<number>,
  n: number,
  o: { toiDaGiay: number; cuaSoTimGiay: number },
): KhoangDoan[] {
  if (n === 0) return [];
  // Tổng tiền tố: mốc bắt đầu và cộng dồn cỡ - truy vấn "cỡ trung bình quanh
  // một mốc" thành O(1), cả tệp 45 phút chỉ một lượt quét.
  const moc = new Float64Array(n + 1);
  const coDon = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    moc[i + 1] = moc[i]! + giay[i]!;
    coDon[i + 1] = coDon[i]! + coKhung[i]!;
  }

  /** Chỉ số khung đầu tiên có mốc >= t (tìm nhị phân trên `moc`) */
  const khungTai = (t: number): number => {
    let lo = 0;
    let hi = n;
    while (lo < hi) {
      const giua = (lo + hi) >> 1;
      if (moc[giua]! < t) lo = giua + 1;
      else hi = giua;
    }
    return lo;
  };
  /** Chỉ số lớn nhất có mốc <= t */
  const khungCuoiKhongVuot = (t: number): number => {
    let lo = 0;
    let hi = n + 1;
    while (lo < hi) {
      const giua = (lo + hi) >> 1;
      if (moc[giua]! <= t) lo = giua + 1;
      else hi = giua;
    }
    return lo - 1;
  };
  const doOn = (i: number): number => {
    const a = khungTai(moc[i]! - NUA_CUA_SO_DO);
    const b = Math.max(a + 1, Math.min(n, khungTai(moc[i]! + NUA_CUA_SO_DO)));
    return (coDon[b]! - coDon[a]!) / (b - a);
  };

  const doan: KhoangDoan[] = [];
  let dau = 0;
  while (dau < n) {
    if (moc[n]! - moc[dau]! <= o.toiDaGiay) {
      doan.push({ tuKhung: dau, denKhung: n, batDauGiay: moc[dau]!, ketThucGiay: moc[n]! });
      break;
    }
    // Điểm cắt i nghĩa là đoạn gồm khung [dau, i). i không được vượt trần.
    // Một khung dài hơn cả trần (không xảy ra với AAC/MP3 thật) vẫn phải tiến
    // ít nhất một khung, không thì vòng lặp đứng yên.
    const cuoi = Math.max(dau + 1, khungCuoiKhongVuot(moc[dau]! + o.toiDaGiay));
    const dauCuaSo = Math.min(cuoi, Math.max(dau + 1, khungTai(moc[dau]! + o.toiDaGiay - o.cuaSoTimGiay)));
    let tot = cuoi;
    let onNhat = Number.POSITIVE_INFINITY;
    for (let i = dauCuaSo; i <= cuoi; i++) {
      const on = doOn(i);
      if (on < onNhat) {
        onNhat = on;
        tot = i;
      }
    }
    doan.push({ tuKhung: dau, denKhung: tot, batDauGiay: moc[dau]!, ketThucGiay: moc[tot]! });
    dau = tot;
  }
  return doan;
}
