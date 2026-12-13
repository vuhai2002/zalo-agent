import { useState } from "react";
import type { HienThiTin } from "../../dashboard-api-client";
import { IconFileText, IconMic, IconUsers } from "../../shared/dashboard-icons";
import { coTep, mauTep, thoiLuong } from "./dinh-dang-thoi-luong-co-tep";

/**
 * Thẻ tệp, tin thoại, thẻ link, danh thiếp - như Zalo. Bot không lưu byte tệp (chỉ đọc trong RAM khi
 * cần) nên thẻ tệp chỉ có tên + cỡ, không có nút tải. Mọi chuỗi ở đây do người gửi khai: React tự thoát
 * chữ; link trang chỉ http(s) (máy chủ đã lọc) và mở tab mới không gửi Referer.
 */

const THE = "flex items-center gap-2.5 rounded-md border border-black/10 bg-surface/80 text-chat-ink dark:border-white/10";

export function MessageFileCard({ tep }: { tep: NonNullable<HienThiTin["tep"]>[number] }) {
  const mau = mauTep(tep.duoi);
  return (
    <div className={`${THE} w-[260px] max-w-full px-3 py-2`} title={tep.ten}>
      <span className="relative shrink-0" style={{ color: mau }}>
        <IconFileText size={30} />
        {tep.duoi && (
          <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 rounded px-0.5 text-[8px] font-bold uppercase text-white" style={{ background: mau }}>
            {tep.duoi.slice(0, 4)}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{tep.ten}</span>
        <span className="block text-[11px] text-chat-time">{coTep(tep.coByte) ?? "Tệp"}</span>
      </span>
    </div>
  );
}

export function MessageVoiceCard({
  thoai,
  loiChep,
  chuaNghe,
}: {
  thoai: NonNullable<HienThiTin["thoai"]>;
  loiChep: string | null;
  /** Lý do bot chưa nghe được - người vận hành phải thấy, không thì tưởng bot đã nghe */
  chuaNghe: string | null;
}) {
  return (
    <div className="space-y-1">
      <div className={`${THE} w-[220px] px-3 py-2`}>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zalo-500 text-white">
          <IconMic size={16} />
        </span>
        <span className="text-[13px] font-medium">Tin nhắn thoại</span>
        {thoiLuong(thoai.thoiLuongMs) && <span className="ml-auto text-[12px] tabular-nums text-chat-time">{thoiLuong(thoai.thoiLuongMs)}</span>}
      </div>
      {loiChep && (
        <p className="whitespace-pre-wrap text-[13px] italic text-chat-time [overflow-wrap:anywhere]">
          <span className="not-italic font-medium">Lời chép: </span>
          {loiChep}
        </p>
      )}
      {chuaNghe && (
        <p className="text-[12px] text-amber-700 dark:text-amber-300 [overflow-wrap:anywhere]">Bot chưa nghe được: {chuaNghe}</p>
      )}
    </div>
  );
}

export function MessageLinkCard({ link }: { link: NonNullable<HienThiTin["link"]> }) {
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      title={link.url}
      className={`${THE} mt-1.5 w-[300px] max-w-full flex-col items-stretch gap-0 overflow-hidden hover:bg-surface`}
    >
      {link.anh && (
        <img src={link.anh} alt="" loading="lazy" referrerPolicy="no-referrer" className="max-h-40 w-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
      )}
      <span className="block px-3 py-2">
        {link.tieuDe && <span className="line-clamp-2 block text-[13px] font-semibold">{link.tieuDe}</span>}
        {link.moTa && <span className="line-clamp-2 block text-[12px] text-chat-time">{link.moTa}</span>}
        <span className="mt-0.5 block truncate text-[11px] text-[#0068ff] dark:text-zalo-600">{link.tenMien}</span>
      </span>
    </a>
  );
}

export function MessageContactCard({ the }: { the: NonNullable<HienThiTin["danhThiep"]> }) {
  // Link avatar Zalo có hạn: hỏng thì về biểu tượng, không để ảnh vỡ
  const [anhHong, setAnhHong] = useState(false);
  return (
    <div className={`${THE} w-[240px] px-3 py-2.5`}>
      {the.anh && !anhHong ? (
        <img src={the.anh} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setAnhHong(true)} className="h-10 w-10 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tile text-chat-time">
          <IconUsers size={18} />
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-semibold">{the.ten}</span>
        <span className="block text-[11px] text-chat-time">{the.sdt ?? "Danh thiếp Zalo"}</span>
      </span>
    </div>
  );
}
