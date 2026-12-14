/**
 * Thu nhỏ một mảng điểm ảnh RGBA bằng TRUNG BÌNH VÙNG (mỗi điểm đích = trung bình các điểm nguồn nó
 * phủ, tính cả phần lẻ ở mép). Dùng cho nhánh HEIC: `heic-decode` trả sẵn RGBA toàn cỡ, mà dựng canvas
 * toàn cỡ để `drawImage` thu nhỏ là thêm hai bản sao (ImageData + bề mặt canvas) - đo: ảnh 12 MP cộng
 * thêm ~96 MB, đủ đẩy tiến trình con qua trần RAM. Thuần, không phụ thuộc canvas.
 *
 * Kênh alpha bị đặt 255: JPEG không có alpha, và putImageData không trộn nền nên phần trong suốt sẽ
 * thành đen. Ảnh HEIC có alpha rất hiếm.
 */
export function thuNhoRgba(src: Uint8ClampedArray, w: number, h: number, w2: number, h2: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w2 * h2 * 4);
  const sx = w / w2;
  const sy = h / h2;
  for (let y = 0; y < h2; y++) {
    const y0 = y * sy;
    const y1 = Math.min(h, y0 + sy);
    for (let x = 0; x < w2; x++) {
      const x0 = x * sx;
      const x1 = Math.min(w, x0 + sx);
      let r = 0;
      let g = 0;
      let b = 0;
      let tong = 0;
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const phuY = Math.min(y1, yy + 1) - Math.max(y0, yy);
        if (phuY <= 0) continue;
        let i = (yy * w + Math.floor(x0)) * 4;
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++, i += 4) {
          const phu = phuY * (Math.min(x1, xx + 1) - Math.max(x0, xx));
          if (phu <= 0) continue;
          r += src[i]! * phu;
          g += src[i + 1]! * phu;
          b += src[i + 2]! * phu;
          tong += phu;
        }
      }
      const o = (y * w2 + x) * 4;
      out[o] = r / tong;
      out[o + 1] = g / tong;
      out[o + 2] = b / tong;
      out[o + 3] = 255;
    }
  }
  return out;
}
