import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { describe, it } from "node:test";
import zlib from "node:zlib";
import { decompressBody, downloadFromPublicUrl, readCappedStream } from "./safe-remote-download.js";

const streamOf = (...chunks: Buffer[]): Readable => Readable.from(chunks);

describe("readCappedStream", () => {
  it("ghi thẳng vào vùng cấp sẵn bằng trần - không gom mảnh rồi nối (đỉnh RAM gấp đôi tệp)", async () => {
    // Trần lớn hơn pool 8 KB của Buffer: bản sao nhỏ nằm trong pool nên trần nhỏ là đo hụt
    const data = await readCappedStream(streamOf(Buffer.from("abc"), Buffer.from("de")), 65_536);
    assert.equal(data.toString(), "abcde");
    assert.equal(data.buffer.byteLength >= 65_536, true, "kết quả phải là view trên vùng cấp sẵn");
  });

  it("đọc hết stream khi trong hạn mức", async () => {
    const data = await readCappedStream(streamOf(Buffer.from("abc"), Buffer.from("de")), 10);
    assert.equal(data.toString(), "abcde");
  });

  it("dừng ngay khi vượt hạn mức thay vì buffer hết rồi mới kiểm", async () => {
    const big = Buffer.alloc(4, 0x41);
    const stream = streamOf(big, big, big); // 12 byte, hạn 5
    await assert.rejects(() => readCappedStream(stream, 5), /vượt giới hạn/);
    assert.equal(stream.destroyed, true, "stream phải bị huỷ, không tải nốt phần còn lại");
  });

  it("đúng bằng hạn mức thì vẫn nhận", async () => {
    const data = await readCappedStream(streamOf(Buffer.alloc(8)), 8);
    assert.equal(data.byteLength, 8);
  });

  // Kết quả của một readCappedStream: "huy" nếu từ chối vì abort, "treo" nếu quá
  // 2s không xong (sabotage bỏ abort -> treo, biến thành assert đỏ GỌN thay vì
  // để test-runner timeout thành cancelled).
  const ketTrong2s = async (p: Promise<unknown>): Promise<string> =>
    Promise.race([
      p.then(() => "xong").catch((e) => (/hủy/.test(String(e)) ? "huy" : `loi:${e}`)),
      new Promise<string>((r) => setTimeout(() => r("treo"), 2000)),
    ]);

  it("signal đã abort SẴN + stream vô tận thì từ chối NGAY, không kẹt đọc", async () => {
    // Stream vô tận: nếu bỏ check-abort-đầu thì listener không kích hoạt (signal
    // đã bắn trước khi add) -> for-await kẹt mãi. Check đầu là thứ cứu.
    const stream = new Readable({ read() {} });
    const ac = new AbortController();
    ac.abort();
    assert.equal(await ketTrong2s(readCappedStream(stream, 10, ac.signal)), "huy");
  });

  it("abort GIỮA CHỪNG thì huỷ stream và từ chối - đúng ca nguồn nhỏ giọt", async () => {
    // Stream không bao giờ tự kết thúc: chỉ huỷ (từ abort) mới cắt được for-await
    // đang chờ chunk kế. Đây là ca slow-drip mà idle-timeout không bắt.
    const stream = new Readable({ read() {} });
    const ac = new AbortController();
    const p = readCappedStream(stream, 1_000_000, ac.signal);
    setTimeout(() => ac.abort(), 10);
    assert.equal(await ketTrong2s(p), "huy", "abort phải làm từ chối trong 2s, không treo");
    assert.equal(stream.destroyed, true, "abort phải huỷ stream, không để socket sống tiếp");
  });
});

describe("decompressBody", () => {
  const html = "<html><body>Giá vàng hôm nay tăng mạnh</body></html>";
  const maxBytes = 1024 * 1024;

  it("không có content-encoding thì giữ nguyên", () => {
    const data = Buffer.from(html);
    assert.equal(decompressBody(data, undefined, maxBytes).toString(), html);
    assert.equal(decompressBody(data, "identity", maxBytes).toString(), html);
  });

  it("giải nén gzip (lỗi thật của znews.vn, tienphong.vn)", () => {
    const gzipped = zlib.gzipSync(Buffer.from(html));
    // Không giải nén thì ra rác nhị phân - đây là bug cũ
    assert.notEqual(gzipped.toString("utf-8"), html);
    assert.equal(decompressBody(gzipped, "gzip", maxBytes).toString(), html);
  });

  it("giải nén deflate cả kiểu có header lẫn deflate thô", () => {
    assert.equal(decompressBody(zlib.deflateSync(Buffer.from(html)), "deflate", maxBytes).toString(), html);
    assert.equal(
      decompressBody(zlib.deflateRawSync(Buffer.from(html)), "deflate", maxBytes).toString(),
      html,
    );
  });

  it("giải nén brotli", () => {
    const compressed = zlib.brotliCompressSync(Buffer.from(html));
    assert.equal(decompressBody(compressed, "br", maxBytes).toString(), html);
  });

  it("header viết hoa hoặc có khoảng trắng vẫn nhận", () => {
    const gzipped = zlib.gzipSync(Buffer.from(html));
    assert.equal(decompressBody(gzipped, " GZIP ", maxBytes).toString(), html);
  });

  it("chặn zip bomb: bung ra vượt hạn mức thì ném lỗi", () => {
    const bomb = zlib.gzipSync(Buffer.alloc(5 * 1024 * 1024, 0x41)); // 5MB toàn 'A' nén rất nhỏ
    assert.ok(bomb.byteLength < 64 * 1024, "dữ liệu nén phải nhỏ, mới đúng tình huống bomb");
    assert.throws(() => decompressBody(bomb, "gzip", 1024 * 1024), /Giải nén nội dung thất bại/);
  });

  it("kiểu nén lạ thì báo lỗi thay vì trả rác", () => {
    assert.throws(
      () => decompressBody(Buffer.from(html), "zstd", maxBytes),
      /Không giải nén được kiểu "zstd"/,
    );
  });

  it("dữ liệu hỏng không làm sập process", () => {
    assert.throws(
      () => decompressBody(Buffer.from("khong-phai-gzip"), "gzip", maxBytes),
      /Giải nén nội dung thất bại/,
    );
  });
});

describe("downloadFromPublicUrl - chặn trước khi mở kết nối", () => {
  const maxBytes = 1024;

  it("chặn URL trỏ vào loopback (dashboard của chính bot)", async () => {
    await assert.rejects(
      () => downloadFromPublicUrl("http://127.0.0.1:3900/api/threads", { maxBytes }),
      /Chặn địa chỉ nội bộ/,
    );
  });

  it("chặn endpoint metadata của cloud", async () => {
    await assert.rejects(
      () => downloadFromPublicUrl("http://169.254.169.254/latest/meta-data/", { maxBytes }),
      /Chặn địa chỉ nội bộ/,
    );
  });

  it("chặn IP nội bộ và IPv6 loopback ghi thẳng trong URL", async () => {
    await assert.rejects(
      () => downloadFromPublicUrl("http://192.168.1.1/router", { maxBytes }),
      /Chặn địa chỉ nội bộ/,
    );
    await assert.rejects(
      () => downloadFromPublicUrl("http://[::1]:3900/", { maxBytes }),
      /Chặn địa chỉ nội bộ/,
    );
  });

  it("chỉ nhận http/https", async () => {
    await assert.rejects(
      () => downloadFromPublicUrl("file:///C:/Windows/win.ini", { maxBytes }),
      /Chỉ hỗ trợ http\/https/,
    );
    await assert.rejects(
      () => downloadFromPublicUrl("ftp://vi-du.vn/tep.zip", { maxBytes }),
      /Chỉ hỗ trợ http\/https/,
    );
  });

  it("URL rác trả lỗi rõ ràng", async () => {
    await assert.rejects(
      () => downloadFromPublicUrl("khong-phai-url", { maxBytes }),
      /URL không hợp lệ/,
    );
  });
});

describe("kiemHostDuocPhep + downloadFromPublicUrl với allowlist host", () => {
  const DS = ["zdn.vn", "dlfl.vn"] as const;
  it("khớp đúng tên hoặc đuôi CÓ dấu chấm; tên khác chặn", async () => {
    const { kiemHostDuocPhep } = await import("./safe-remote-download.js");
    assert.equal(kiemHostDuocPhep(new URL("https://file-stal-1.dlfl.vn/gr/x"), DS, true), null);
    assert.equal(kiemHostDuocPhep(new URL("https://f21-zfcloud.zdn.vn/x"), DS, true), null);
    assert.equal(kiemHostDuocPhep(new URL("https://dlfl.vn/x"), DS, true), null);
    assert.match(kiemHostDuocPhep(new URL("https://notdlfl.vn/x"), DS, true)!, /không được phép/);
    assert.match(kiemHostDuocPhep(new URL("https://dlfl.vn.evil.example/x"), DS, true)!, /không được phép/);
    assert.match(kiemHostDuocPhep(new URL("http://fg1.dlfl.vn/x"), DS, true)!, /https/);
    assert.equal(kiemHostDuocPhep(new URL("https://evil.example/x"), undefined, false), null, "không truyền danh sách = không giới hạn host");
  });

  it("host ngoài danh sách bị chặn TRƯỚC khi mở kết nối, lỗi có mã host-la", async () => {
    const { LoiTaiVe } = await import("./safe-remote-download.js");
    await assert.rejects(
      downloadFromPublicUrl("https://evil.example/x", { maxBytes: 100, hostDuocPhep: DS, chiHttps: true }),
      (err: unknown) => err instanceof LoiTaiVe && err.ma === "host-la",
    );
  });
});
