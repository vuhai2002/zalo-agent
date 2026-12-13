/**
 * So hai bản chép chữ từ CÙNG một ảnh do hai model đọc độc lập, đánh dấu chỗ lệch.
 *
 * Vì sao: đo trên ảnh thật (bảng danh sách có tên hiếm), KHÔNG model nào chép đúng hết - model hay "sửa"
 * chữ hiếm sang chữ quen theo ngữ cảnh ("Tĩnh" -> "Tịnh", "Nhu" -> "Như") và mỗi model mù một chỗ khác
 * nhau; dặn model chính "đối chiếu rồi đánh dấu" thì nó vẫn chép trơn tru chữ sai (5/5). Máy so từng chữ
 * thì chỗ hai bản lệch hiện ra chắc chắn, người dùng được báo kiểm đúng chữ đó thay vì nhận một chữ sai.
 *
 * Cách so: tách chữ theo khoảng trắng, BỎ QUA dấu phân cách đứng riêng ("|", "-", ":"...) và chỗ xuống
 * dòng khi so (hai model hay trình bày bảng khác nhau), dãy con chung dài nhất (LCS) trên phần còn lại.
 * Kết quả giữ nguyên cách trình bày của bản A, chỗ lệch ghi `chữA/chữB(?)`.
 *
 * Module THUẦN.
 */

export type KetQuaSoKhop = {
  /** Bản A, chỗ lệch đã đánh dấu */
  chu: string;
  /** Số chỗ lệch */
  soChoLech: number;
  /** Hai bản lệch quá nhiều (hoặc quá dài để so) - đánh dấu từng chữ không còn ý nghĩa */
  lechNhieu: boolean;
};

/** Trần số chữ mỗi bản: bảng LCS là n*m ô */
const TRAN_CHU = 2500;
/** Tỉ lệ chữ của A không khớp quá mức này thì coi là lệch nhiều */
const NGUONG_LECH = 0.3;

const laPhanCach = (t: string) => /^[|\-–—:.,;/\\]+$/.test(t);

type Chu = { t: string; xuongDong: boolean };

function tach(van: string): Chu[] {
  const ds: Chu[] = [];
  for (const dong of van.normalize("NFC").split("\n")) {
    const tu = dong.split(/\s+/).filter(Boolean);
    tu.forEach((t, i) => ds.push({ t, xuongDong: i === tu.length - 1 }));
    if (tu.length === 0 && ds.length > 0) ds[ds.length - 1]!.xuongDong = true;
  }
  return ds;
}

/** Chỉ số (trong dãy so được) của B khớp với từng chữ so được của A, -1 nếu không khớp */
function lcs(a: string[], b: string[]): number[] {
  const n = a.length;
  const m = b.length;
  const bang = new Uint16Array((n + 1) * (m + 1));
  const o = (i: number, j: number) => i * (m + 1) + j;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      bang[o(i, j)] = a[i] === b[j] ? bang[o(i + 1, j + 1)]! + 1 : Math.max(bang[o(i + 1, j)]!, bang[o(i, j + 1)]!);
    }
  }
  const khop = new Array<number>(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      khop[i] = j;
      i++;
      j++;
    } else if (bang[o(i + 1, j)]! >= bang[o(i, j + 1)]!) i++;
    else j++;
  }
  return khop;
}

export function soKhopHaiBanDoc(banA: string, banB: string): KetQuaSoKhop {
  const A = tach(banA);
  const B = tach(banB).filter((c) => !laPhanCach(c.t));
  const viTriSo = A.map((c, i) => (laPhanCach(c.t) ? -1 : i)).filter((i) => i >= 0);
  if (viTriSo.length > TRAN_CHU || B.length > TRAN_CHU) return { chu: banA, soChoLech: 0, lechNhieu: true };

  const khop = lcs(viTriSo.map((i) => A[i]!.t), B.map((c) => c.t));
  const khopTheoA = new Map<number, number>();
  viTriSo.forEach((iA, k) => khopTheoA.set(iA, khop[k]!));

  let ra = "";
  let soChoLech = 0;
  let khongKhop = 0;
  let jTruoc = -1;
  let i = 0;
  const viet = (s: string, xuongDong: boolean) => (ra += s + (xuongDong ? "\n" : " "));
  while (i < A.length) {
    const c = A[i]!;
    const j = khopTheoA.get(i);
    if (j === undefined || j >= 0) {
      // Dấu phân cách hoặc chữ khớp. Chữ khớp mà B có chữ thừa ngay trước nó -> bản kia đọc thêm chữ
      if (j !== undefined && j > jTruoc + 1) {
        ra += `[bản kia có thêm: ${B.slice(jTruoc + 1, j).map((x) => x.t).join(" ")}](?) `;
        soChoLech++;
      }
      if (j !== undefined) jTruoc = j;
      viet(c.t, c.xuongDong);
      i++;
      continue;
    }
    // Một cụm chữ của A không khớp (bỏ qua dấu phân cách xen giữa): ghép với cụm B nằm giữa hai mốc khớp
    const cum: Chu[] = [];
    while (i < A.length && (khopTheoA.get(i) === -1 || (khopTheoA.get(i) === undefined && cum.length > 0 && A[i + 1] && khopTheoA.get(i + 1) === -1))) {
      if (khopTheoA.get(i) === -1) khongKhop++;
      cum.push(A[i]!);
      i++;
    }
    let jSau = B.length;
    for (let k = i; k < A.length; k++) {
      const jj = khopTheoA.get(k);
      if (jj !== undefined && jj >= 0) {
        jSau = jj;
        break;
      }
    }
    const banKia = B.slice(jTruoc + 1, jSau).map((x) => x.t).join(" ");
    jTruoc = jSau - 1;
    soChoLech++;
    const chuA = cum.map((x) => x.t).join(" ");
    viet(banKia ? `${chuA}/${banKia}(?)` : `${chuA}(?)`, cum[cum.length - 1]!.xuongDong);
  }
  const lechNhieu = viTriSo.length > 0 && khongKhop / viTriSo.length > NGUONG_LECH;
  return { chu: ra.replace(/ +\n/g, "\n").trimEnd(), soChoLech, lechNhieu };
}
