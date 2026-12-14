import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Chạy TIẾN TRÌNH CON thật (giải mã + thu nhỏ bằng @napi-rs/canvas / heic-decode). HEIC không có
// tệp mẫu trong repo (máy dev không có bộ mã hóa HEIC): đặt ANH_HEIC_THU=<đường dẫn> để đo cục bộ.
let dataDir: string;
let den: typeof import("./chuan-hoa-anh-den.js");

before(async () => {
  dataDir = setupTestEnv({ IMAGE_MAX_EDGE_PX: "1536", IMAGE_MAX_MEGAPIXELS: "30" });
  den = await import("./chuan-hoa-anh-den.js");
});
after(async () => {
  (await import("../conversation/database.js")).closeDatabase();
  cleanupTestEnv(dataDir);
});

// GIF 1x1 hợp lệ (canvas không ghi được GIF)
const GIF_1X1 = Buffer.from("R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==", "base64");

describe("chuẩn hóa ảnh - tiến trình con thật", () => {
  it("PNG 3000x2000 -> JPEG 1536x1024; AVIF và GIF -> JPEG; PNG trong suốt -> nền trắng", async () => {
    const c = createCanvas(3000, 2000);
    const g = c.getContext("2d");
    g.fillStyle = "#123456";
    g.fillRect(0, 0, 3000, 2000);
    const trongSuot = createCanvas(400, 300).toBuffer("image/png"); // toàn điểm ảnh alpha = 0
    const avif = await createCanvas(1800, 900).encode("avif");

    const kq = await den.chuanHoaCacAnh([c.toBuffer("image/png"), avif, GIF_1X1, trongSuot]);
    assert.ok(kq.every((k) => k.ok), JSON.stringify(kq.map((k) => (k.ok ? "ok" : k.lyDo))));
    const [to, av, gif] = kq as Extract<(typeof kq)[number], { ok: true }>[];
    assert.deepEqual([to!.rong, to!.cao, to!.mediaType], [1536, 1024, "image/jpeg"]);
    assert.deepEqual([av!.rong, av!.cao, av!.mediaType], [1536, 768, "image/jpeg"]);
    assert.equal(gif!.mediaType, "image/jpeg");

    // Ảnh trong suốt (cả nhỏ lẫn to) đều nén lại thành JPEG nền trắng
    assert.equal(kq[3]!.ok && kq[3]!.mediaType, "image/jpeg");
    const toTrongSuot = createCanvas(2400, 1200).toBuffer("image/png");
    const [ts] = await den.chuanHoaCacAnh([toTrongSuot]);
    assert.ok(ts!.ok);
    const giai = await loadImage(ts!.data);
    const g2 = createCanvas(giai.width, giai.height).getContext("2d");
    g2.drawImage(giai, 0, 0);
    const p = g2.getImageData(10, 10, 1, 1).data;
    assert.ok(p[0]! > 240 && p[1]! > 240 && p[2]! > 240, `phần trong suốt phải thành trắng, được ${[...p]}`);
  });

  it("byte hỏng giả ảnh -> không đọc được, không ném", async () => {
    const hong = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)]);
    const [k] = await den.chuanHoaCacAnh([hong]);
    assert.deepEqual(k, { ok: false, lyDo: "khong-doc-duoc" });
  });

  it("HEIC thật (chỉ khi có ANH_HEIC_THU) -> JPEG cạnh dài <= 1536", { skip: !process.env.ANH_HEIC_THU }, async () => {
    const [k] = await den.chuanHoaCacAnh([fs.readFileSync(process.env.ANH_HEIC_THU!)]);
    assert.ok(k!.ok, JSON.stringify(k));
    assert.ok(Math.max(k!.rong, k!.cao) <= 1536);
  });
});
