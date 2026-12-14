import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AnhEval } from "./eval-case-type.js";

/**
 * Ảnh của ca eval: tệp tự chế trong repo, hoặc ẢNH GIẢ vẽ lúc chạy từ đặc tả `"gia:dòng 1|dòng 2"`. Vẽ lúc
 * chạy để ca chùm 50 ảnh không phải đưa 50 tệp nhị phân vào repo, và mỗi tấm mang một mã riêng đọc được -
 * khẳng định "đọc đúng tấm 37" có cái để đo. Repo công khai: chỉ dữ liệu tự chế, không ảnh thật.
 *
 * Vẽ bằng `@napi-rs/canvas` (đã là dependency của bot) - import động để module case vẫn thuần.
 */

const ANH_THAY = process.env.EVAL_ANH_THAY;

/** Đường dẫn tuyệt đối của ảnh (vẽ vào `thuMuc` nếu là ảnh giả; tệp vẽ rồi thì dùng lại) */
export async function duongDanAnhEval(thuMuc: string, spec: AnhEval): Promise<string> {
  // `EVAL_ANH_THAY`: đo ẢNH THẬT trên máy mà không đưa nó vào repo - thay mọi ảnh của ca bằng tệp này
  if (ANH_THAY) return path.resolve(ANH_THAY);
  if (!spec.startsWith("gia:") && !spec.startsWith("gia-lon:")) return path.resolve(spec);
  const lon = spec.startsWith("gia-lon:");
  const dong = spec.slice(spec.indexOf(":") + 1).split("|");
  const dich = path.join(thuMuc, "anh-gia", `${crypto.createHash("sha1").update(spec).digest("hex").slice(0, 16)}.png`);
  if (fs.existsSync(dich)) return dich;
  const { createCanvas } = await import("@napi-rs/canvas");
  const [rong, cao] = lon ? [3000, 2400] : [900, 260 + 90 * dong.length];
  const c = createCanvas(rong, cao);
  const g = c.getContext("2d");
  if (lon) {
    // Nền NHIỄU: PNG không nén được nhiễu nên tệp ra ~20 MB như ảnh chụp gửi dạng tệp gốc
    const nen = g.createImageData(rong, cao);
    let x = 2463534242; // xorshift32 tất định: cùng đặc tả ra cùng tệp
    for (let i = 0; i < nen.data.length; i += 4) {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      nen.data[i] = 190 + ((x >>> 0) % 60);
      nen.data[i + 1] = 190 + ((x >>> 8) % 60);
      nen.data[i + 2] = 190 + ((x >>> 16) % 60);
      nen.data[i + 3] = 255;
    }
    g.putImageData(nen, 0, 0);
  } else {
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, rong, cao);
  }
  g.fillStyle = "#111111";
  const co = lon ? 150 : 64;
  g.font = `bold ${co}px sans-serif`;
  dong.forEach((d, i) => g.fillText(d, lon ? 160 : 50, (lon ? 700 : 140) + i * co * 1.4));
  fs.mkdirSync(path.dirname(dich), { recursive: true });
  fs.writeFileSync(dich, c.toBuffer("image/png"));
  return dich;
}

/**
 * Bộ "tải ảnh" của eval: thay CDN Zalo bằng đọc tệp cục bộ theo bảng url -> đặc tả. Mọi bước sau đó
 * (hàng đợi lưu ảnh, chuẩn hóa trong tiến trình con, ghi data/media) là đường THẬT của production.
 */
export function taoBoTaiAnhEval(thuMuc: string, bang: Map<string, AnhEval>) {
  return async (url: string, maxBytes: number) => {
    const spec = bang.get(url);
    if (!spec) return null;
    const data = fs.readFileSync(await duongDanAnhEval(thuMuc, spec));
    if (data.length > maxBytes) return "qua-nang" as const;
    return { data, mediaType: "image/png" };
  };
}
