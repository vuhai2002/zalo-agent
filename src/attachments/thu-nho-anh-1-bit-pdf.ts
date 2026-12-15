/**
 * Thu nhỏ ảnh 1 BIT (scan đen trắng: CCITT, JBIG2, Flate 1 bit) về cạnh dài `canhDai`, ra RGBA xám.
 * Module thuần, chạy trong tiến trình con render.
 *
 * Đầu vào là dữ liệu pdf.js ĐÃ giải mã (`getOperatorList` -> `kind: 1`, GRAYSCALE_1BPP: mỗi hàng
 * ceil(rộng/8) byte, bit 1 = trắng, 0 = đen) - pdf.js lo mọi kiểu nén 1 bit, chỉ bước VẼ của nó mới nổ RAM:
 * đổi cả ảnh sang canvas RGBA cỡ gốc. Đo trên image prod, trang 600 dpi 1 bit: pdf.js vẽ lên 425 MB, còn
 * dữ liệu 1 bit chỉ 4,35 MB. Ở đây cộng dồn số điểm trắng theo ô rồi ra độ xám - không bao giờ dựng ảnh cỡ gốc.
 */

export function thuNho1Bit(data: Uint8Array, rong: number, cao: number, dich: { rong: number; cao: number }): Uint8ClampedArray {
  const dongByte = Math.ceil(rong / 8);
  const cot = new Uint32Array(rong);
  const demCot = new Uint32Array(dich.rong);
  for (let x = 0; x < rong; x++) {
    const tx = Math.min(dich.rong - 1, Math.floor((x * dich.rong) / rong));
    cot[x] = tx;
    demCot[tx]!++;
  }
  const trang = new Uint32Array(dich.rong);
  const rgba = new Uint8ClampedArray(dich.rong * dich.cao * 4).fill(255);
  let tyDangGom = 0;
  let soHang = 0;
  const xa = () => {
    if (soHang === 0) return;
    const goc = tyDangGom * dich.rong * 4;
    for (let tx = 0; tx < dich.rong; tx++) {
      const v = (255 * trang[tx]!) / (demCot[tx]! * soHang);
      rgba[goc + tx * 4] = v;
      rgba[goc + tx * 4 + 1] = v;
      rgba[goc + tx * 4 + 2] = v;
    }
    trang.fill(0);
    soHang = 0;
  };
  for (let y = 0; y < cao; y++) {
    const ty = Math.min(dich.cao - 1, Math.floor((y * dich.cao) / cao));
    if (ty !== tyDangGom) {
      xa();
      tyDangGom = ty;
    }
    const goc = y * dongByte;
    if (goc + dongByte > data.length) break;
    for (let x = 0; x < rong; x++) {
      if (data[goc + (x >> 3)]! & (0x80 >> (x & 7))) trang[cot[x]!]!++;
    }
    soHang++;
  }
  xa();
  return rgba;
}
