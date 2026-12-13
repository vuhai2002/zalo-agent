import { useState } from "react";
import type { HienThiTin } from "../../dashboard-api-client";
import { IconImage } from "../../shared/dashboard-icons";
import { thoiLuong } from "./dinh-dang-thoi-luong-co-tep";

/**
 * Ảnh và ô video trong tin, như Zalo. Ảnh nạp thẳng từ CDN Zalo (máy chủ chỉ lưu link trỏ CDN Zalo -
 * xem `hien-thi-tin-den.ts`), không gửi Referer. Link ảnh Zalo có hạn: tải hỏng thì hiện ô "Ảnh đã hết
 * hạn" như Zalo thay vì ảnh vỡ. Bot không lưu byte video nên ô video chỉ có ảnh bìa + thời lượng.
 */

type Anh = NonNullable<HienThiTin["anh"]>[number];

const TRAN_RONG = 280;
const TRAN_CAO = 360;

function khungAnh(a: Pick<Anh, "rong" | "cao">): { width: number; height: number } {
  if (!a.rong || !a.cao) return { width: 220, height: 220 };
  const tile = Math.min(TRAN_RONG / a.rong, TRAN_CAO / a.cao, 1);
  return { width: Math.max(80, Math.round(a.rong * tile)), height: Math.max(80, Math.round(a.cao * tile)) };
}

function AnhHetHan({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return (
    <div style={style} className={`flex flex-col items-center justify-center gap-1 rounded-md bg-black/[0.05] text-[12px] text-chat-time dark:bg-white/5 ${className ?? ""}`}>
      <IconImage size={22} />
      Ảnh đã hết hạn
    </div>
  );
}

function AnhZalo({ a, className, style }: { a: Anh; className?: string; style?: React.CSSProperties }) {
  const [hong, setHong] = useState(false);
  if (hong) return <AnhHetHan className={className} style={style} />;
  return (
    <a href={a.url} target="_blank" rel="noopener noreferrer" title="Mở ảnh trong tab mới" className="block">
      <img
        src={a.url}
        alt="Ảnh trong tin nhắn"
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setHong(true)}
        style={style}
        className={`rounded-md bg-black/[0.04] object-cover ${className ?? ""}`}
      />
    </a>
  );
}

/** Một hoặc vài ảnh của MỘT tin (hoặc cả album đã gộp): 1 ảnh giữ tỉ lệ, nhiều ảnh xếp lưới ô vuông */
export function MessagePhotos({ anh }: { anh: Anh[] }) {
  if (anh.length === 1) {
    const k = khungAnh(anh[0]!);
    return <AnhZalo a={anh[0]!} style={{ width: k.width, height: k.height }} />;
  }
  const cot = anh.length === 2 || anh.length === 4 ? 2 : 3;
  return (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cot}, minmax(0, 1fr))`, width: cot === 2 ? 240 : 300 }}>
      {anh.map((a, i) => (
        <AnhZalo key={i} a={a} className="aspect-square w-full" />
      ))}
    </div>
  );
}

export function MessageVideoTile({ video }: { video: NonNullable<HienThiTin["video"]> }) {
  const [hong, setHong] = useState(false);
  const k = khungAnh(video);
  const dai = thoiLuong(video.thoiLuongMs);
  return (
    <div
      title="Video - bot không lưu bản xem lại"
      style={{ width: k.width, height: k.height }}
      className="relative overflow-hidden rounded-md bg-black/80"
    >
      {video.anhBia && !hong && (
        <img
          src={video.anhBia}
          alt="Ảnh bìa video"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setHong(true)}
          className="h-full w-full object-cover opacity-90"
        />
      )}
      <span className="absolute inset-0 m-auto flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M8 5.5v13l11-6.5z" />
        </svg>
      </span>
      {dai && <span className="absolute bottom-1.5 left-1.5 rounded bg-black/55 px-1.5 text-[11px] tabular-nums text-white">{dai}</span>}
    </div>
  );
}
