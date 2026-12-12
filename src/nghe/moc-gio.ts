/** Giây -> "mm:ss" (dưới 1 giờ) hoặc "h:mm:ss". Module thuần, dùng chung cho nhãn đoạn và thẻ tin thoại/video. */
export function mocGio(giay: number): string {
  const s = Math.max(0, Math.round(giay));
  const hai = (n: number) => String(n).padStart(2, "0");
  const gio = Math.floor(s / 3600);
  const phut = Math.floor((s % 3600) / 60);
  return gio > 0 ? `${gio}:${hai(phut)}:${hai(s % 60)}` : `${hai(phut)}:${hai(s % 60)}`;
}
