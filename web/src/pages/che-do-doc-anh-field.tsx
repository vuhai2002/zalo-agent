import { useEffect, useState } from "react";
import type { VisionSettings } from "../dashboard-api-client";
import { api, ApiError } from "../dashboard-api-client";
import { SelectMenu } from "../shared/select-menu";
import { Badge } from "../shared/ui-bits";

/**
 * Ô "Model chính đọc ảnh" trên trang Providers. Nó là thuộc tính của MODEL CHÍNH nên nằm cạnh model,
 * không còn ở dòng tool "Nhìn kỹ ảnh" (tool đó và model phụ mô tả ảnh đã bỏ - model chính đọc pixel
 * thẳng trong lượt). Tự lưu khi đổi: độc lập với bộ bốn giá trị LLM của form bên trên.
 */

const MODE: Record<VisionSettings["mode"], { label: string; hint: string }> = {
  auto: { label: "Tự dò", hint: "Hỏi router model có đọc được ảnh không" },
  on: { label: "Bật", hint: "Luôn gửi ảnh cho model" },
  off: { label: "Tắt", hint: "Không gửi ảnh, bot nói thật là không xem được" },
};

const BADGE: Record<VisionSettings["imageMode"], { tone: "green" | "amber"; text: string }> = {
  native: { tone: "green", text: "Đọc ảnh trực tiếp" },
  blind: { tone: "amber", text: "Không đọc được ảnh" },
};

/**
 * `lamMoiKhi`: cấu hình LLM vừa lưu (đổi object = vừa lưu / đặt lại) - tải lại để huy hiệu nói đúng model
 * MỚI có đọc được ảnh không, không bắt người dùng tải lại trang.
 */
export function CheDoDocAnhField({ lamMoiKhi }: { lamMoiKhi?: unknown }) {
  const [vision, setVision] = useState<VisionSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [loi, setLoi] = useState<string | null>(null);

  useEffect(() => {
    let conHieuLuc = true;
    api
      .vision()
      .then((v) => conHieuLuc && setVision(v))
      .catch(() => conHieuLuc && setLoi("Không tải được chế độ đọc ảnh"));
    return () => {
      conHieuLuc = false;
    };
  }, [lamMoiKhi]);

  async function doi(mode: VisionSettings["mode"]) {
    setBusy(true);
    setLoi(null);
    try {
      setVision(await api.updateVision({ mode }));
    } catch (err) {
      setLoi(err instanceof ApiError ? err.message : "Lưu thất bại");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 border-t border-line pt-5">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <label className="text-[13px] font-medium text-ink" htmlFor="pv-vision-mode">
          Model chính đọc ảnh
        </label>
        {vision && <Badge tone={BADGE[vision.imageMode].tone}>{BADGE[vision.imageMode].text}</Badge>}
      </div>
      {vision ? (
        <SelectMenu
          id="pv-vision-mode"
          size="md"
          value={vision.mode}
          disabled={busy}
          options={(Object.keys(MODE) as VisionSettings["mode"][]).map((m) => ({ value: m, ...MODE[m] }))}
          onChange={(m) => m && void doi(m as VisionSettings["mode"])}
        />
      ) : (
        !loi && <p className="text-[13px] text-ink-soft">Đang tải...</p>
      )}
      <p className="mt-1.5 text-[12px] leading-[1.6] text-ink-soft">
        Ảnh người dùng gửi (cả chùm ảnh, ảnh dạng tệp) và trang PDF quét đều do model chính đọc. Model không đọc
        được ảnh thì bot nói thật là không xem được.
      </p>
      {loi && <p className="mt-1.5 text-[13px] text-red-600 dark:text-red-400">{loi}</p>}
    </div>
  );
}
