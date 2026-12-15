import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chayLayStdoutNhiPhan, type LenhDaDung } from "./chay-lay-stdout-nhi-phan.js";

/** Lệnh chạy một đoạn JS bằng chính node đang chạy test - tiến trình con THẬT, không mock */
const node = (ma: string): LenhDaDung => ({ file: process.execPath, doiSo: ["-e", ma], env: { ...process.env } });

/** Ghi N MB byte 0xFF (không hợp lệ trong UTF-8) ra stdout, tôn trọng backpressure */
const ghiMb = (mb: number) =>
  `const b=Buffer.alloc(1048576,255);let i=0;(function w(){while(i<${mb}){i++;if(!process.stdout.write(b)){process.stdout.once('drain',w);return}}})()`;

describe("chayLayStdoutNhiPhan - tiến trình con thật", () => {
  it("trả đúng từng byte nhị phân (không ép qua chuỗi)", async () => {
    const kq = await chayLayStdoutNhiPhan(node(ghiMb(3)), 20_000, 4 * 1048576);
    assert.ok(kq.ok, JSON.stringify(kq));
    if (!kq.ok) return;
    assert.equal(kq.byte.length, 3 * 1048576);
    assert.ok(kq.byte.every((x) => x === 255), "byte 0xFF phải giữ nguyên");
  });

  it("vượt trần thì giết tiến trình, báo qua-tran", async () => {
    const kq = await chayLayStdoutNhiPhan(node(ghiMb(50)), 20_000, 2 * 1048576);
    assert.equal(kq.ok, false);
    if (!kq.ok) assert.equal(kq.lyDo, "qua-tran");
  });

  it("quá hạn thì giết tiến trình, báo het-gio", async () => {
    const kq = await chayLayStdoutNhiPhan(node("setTimeout(()=>{},60000)"), 300, 1024);
    assert.equal(kq.ok, false);
    if (!kq.ok) assert.equal(kq.lyDo, "het-gio");
  });

  it("thoát mã khác 0 thì trả mã kèm stderr (nhận diện lỗi thiếu module)", async () => {
    const kq = await chayLayStdoutNhiPhan(node("process.stderr.write('No module named yt_dlp\\n');process.exit(1)"), 20_000, 1024);
    assert.equal(kq.ok, false);
    if (kq.ok || kq.lyDo !== "thoat") return assert.fail(JSON.stringify(kq));
    assert.equal(kq.ma, 1);
    assert.match(kq.stderr, /No module named yt_dlp/);
  });

  it("không có chương trình thì báo khong-chay-duoc kèm ENOENT, không ném", async () => {
    const kq = await chayLayStdoutNhiPhan({ file: "khong-co-chuong-trinh-nay-xyz", doiSo: [], env: {} }, 5000, 1024);
    assert.equal(kq.ok, false);
    if (kq.ok || kq.lyDo !== "khong-chay-duoc") return assert.fail(JSON.stringify(kq));
    assert.equal(kq.loi.code, "ENOENT");
  });

  it("kết quả là VIEW trên vùng cấp sẵn - không nối mảnh, không chép thêm bản nào", async () => {
    // Gom mảnh rồi nối (cách cũ của execFile + Buffer.from) đo trên image prod: +317 MB
    // RSS cho 100 MB; cách này +143 MB (phần dư là mảnh 64 KB chờ GC, không theo cỡ).
    // RSS nhiễu theo máy nên test canh CẤU TRÚC: nối/chép là ra buffer mới đúng cỡ.
    const tran = 4 * 1048576;
    const kq = await chayLayStdoutNhiPhan(node(ghiMb(3)), 20_000, tran);
    assert.ok(kq.ok, JSON.stringify(kq));
    if (!kq.ok) return;
    assert.equal(kq.byte.buffer.byteLength >= tran, true, "byte phải nằm trên vùng cấp sẵn bằng trần");
  });
});
