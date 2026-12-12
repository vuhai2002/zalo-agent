/**
 * Bộ nhớ tạm NGẮN trong RAM cho bản chép lời THIẾU đoạn (router lỗi một phần).
 *
 * Bản thiếu không vào cache bền - hỏi lại sau ít phút còn cơ hội chép đủ. Nhưng
 * đọc tiếp bằng `tuKyTu` ngay sau đó thì phải ra ĐÚNG bản cũ: chép lại là tải +
 * trừ suất lần nữa, và chữ mới khác làm lệch vị trí ký tự đang phân trang.
 * Trần số mục để không phình theo số tệp/link từng nghe.
 */

const HAN_MS = 10 * 60_000;
const TOI_DA = 20;

export class BoNhoTamBanThieu<K, V> {
  private readonly muc = new Map<K, { het: number; v: V }>();

  lay(k: K, now: number): V | undefined {
    const m = this.muc.get(k);
    if (!m) return undefined;
    if (m.het <= now) {
      this.muc.delete(k);
      return undefined;
    }
    return m.v;
  }

  dat(k: K, v: V, now: number): void {
    this.muc.delete(k);
    if (this.muc.size >= TOI_DA) this.muc.delete(this.muc.keys().next().value!);
    this.muc.set(k, { het: now + HAN_MS, v });
  }

  xoa(): void {
    this.muc.clear();
  }
}
