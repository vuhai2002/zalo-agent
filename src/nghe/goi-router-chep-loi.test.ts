import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { goiRouterChepLoi, SO_LAN_CHO_QUA_TAI, type PhuThuocGoiRouter } from "./goi-router-chep-loi.js";
import type { DoanAmThanh } from "./kieu-am-thanh.js";

/**
 * Client chép lời. Các mã lỗi và câu chữ của router dưới đây là ĐO THẬT trên
 * 9Router 0.5.131 (handler `codexStt.js`), không phải đoán.
 */

const DOAN: DoanAmThanh = { byte: Buffer.from([1, 2, 3]), mime: "audio/aac", tenTep: "doan-01.aac", batDauGiay: 0, ketThucGiay: 5 };
const CFG = { url: "https://router.test/v1/audio/transcriptions", apiKey: "khoa-thu", model: "cx/transcribe" };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const loiRouter = (status: number, message: string, headers?: Record<string, string>) =>
  json(status, { error: { message, type: "x", code: "" } }, headers);

function giaLap(phanHoi: (Response | Error)[], cfg: PhuThuocGoiRouter["cauHinh"] = () => CFG) {
  const goi: { url: string; init: RequestInit }[] = [];
  const nghi: number[] = [];
  const deps: PhuThuocGoiRouter = {
    fetch: (async (url: string, init: RequestInit) => {
      goi.push({ url, init });
      const r = phanHoi.shift();
      if (!r) throw new Error("hết phản hồi giả");
      if (r instanceof Error) throw r;
      return r;
    }) as typeof fetch,
    ngu: async (ms) => {
      nghi.push(ms);
    },
    cauHinh: cfg,
    hanMsMoiLan: 1000,
  };
  return { deps, goi, nghi };
}

describe("goiRouterChepLoi", () => {
  it("200 {text}: gửi multipart đúng 3 trường, kèm Bearer", async () => {
    const { deps, goi } = giaLap([json(200, { text: "xin chào" })]);
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.deepEqual(kq, { ok: true, chu: "xin chào" });
    assert.equal(goi[0]!.url, CFG.url);
    assert.equal((goi[0]!.init.headers as Record<string, string>).Authorization, "Bearer khoa-thu");
    const form = goi[0]!.init.body as FormData;
    assert.deepEqual([...form.keys()].sort(), ["file", "model", "response_format"]);
    assert.equal(form.get("model"), "cx/transcribe");
    assert.equal(form.get("response_format"), "json");
    const file = form.get("file") as File;
    assert.equal(file.name, "doan-01.aac");
    assert.equal(file.type, "audio/aac");
    assert.equal(file.size, 3);
  });

  it("chuỗi rỗng là kết quả hợp lệ (đoạn không có lời), không phải lỗi", async () => {
    const { deps } = giaLap([json(200, { text: "" })]);
    assert.deepEqual(await goiRouterChepLoi(DOAN, deps), { ok: true, chu: "" });
  });

  it("chưa có router -> cau-hinh, không gọi mạng", async () => {
    const { deps, goi } = giaLap([], () => null);
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.equal(kq.ok ? null : kq.ma, "cau-hinh");
    assert.equal(goi.length, 0);
  });

  it("403 khóa không được dùng model -> cau-hinh, KHÔNG thử lại", async () => {
    const { deps, goi } = giaLap([loiRouter(403, "This API key is not allowed to use model cx/transcribe")]);
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.equal(kq.ok ? null : kq.ma, "cau-hinh");
    assert.match(kq.ok ? "" : kq.chiTiet, /HTTP 403: This API key/);
    assert.equal(goi.length, 1);
  });

  it("400 tên combo -> cau-hinh; 400 quá 120 giây -> qua-dai; 400 âm thanh hỏng -> khong-giai-ma", async () => {
    const ca: [string, string][] = [
      ["Invalid model format", "cau-hinh"],
      ["Audio duration exceeds 120 seconds", "qua-dai"],
      ["Invalid or unsupported audio", "khong-giai-ma"],
    ];
    for (const [msg, ma] of ca) {
      const { deps, goi } = giaLap([loiRouter(400, msg)]);
      const kq = await goiRouterChepLoi(DOAN, deps);
      assert.equal(kq.ok ? null : kq.ma, ma, msg);
      assert.equal(goi.length, 1, `${msg}: không được thử lại`);
    }
  });

  it("413 quá 25 MiB -> qua-dai", async () => {
    const { deps } = giaLap([loiRouter(413, "Audio exceeds 25 MiB")]);
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.equal(kq.ok ? null : kq.ma, "qua-dai");
  });

  it("503 hết suất: chờ rồi thử lại, có chỗ thì thành công", async () => {
    const { deps, goi, nghi } = giaLap([
      loiRouter(503, "Transcription capacity reached"),
      loiRouter(503, "Transcription capacity reached"),
      json(200, { text: "ok" }),
    ]);
    assert.deepEqual(await goiRouterChepLoi(DOAN, deps), { ok: true, chu: "ok" });
    assert.equal(goi.length, 3);
    assert.deepEqual(nghi, [2000, 4000]);
  });

  it("503 hết suất mãi: dừng sau đúng số lần chờ -> qua-tai", async () => {
    const r = () => loiRouter(503, "Transcription capacity reached");
    const { deps, goi } = giaLap(Array.from({ length: 20 }, r));
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.equal(kq.ok ? null : kq.ma, "qua-tai");
    assert.equal(goi.length, SO_LAN_CHO_QUA_TAI + 1);
  });

  it("429 có Retry-After: nghỉ đúng số giây router xin (trần 30 giây)", async () => {
    const { deps, nghi } = giaLap([loiRouter(429, "rate limited", { "retry-after": "7" }), loiRouter(429, "x", { "retry-after": "999" }), json(200, { text: "ok" })]);
    await goiRouterChepLoi(DOAN, deps);
    assert.deepEqual(nghi, [7000, 30_000]);
  });

  it("502/lỗi mạng/hết giờ: thử thêm ĐÚNG một lần", async () => {
    const hetGio = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    for (const dau of [loiRouter(502, "Codex transcription failed"), new TypeError("fetch failed"), hetGio]) {
      const { deps, goi } = giaLap([dau, loiRouter(504, "Codex transcription failed"), json(200, { text: "không tới" })]);
      const kq = await goiRouterChepLoi(DOAN, deps);
      assert.equal(kq.ok ? null : kq.ma, "tam-thoi");
      assert.equal(goi.length, 2);
    }
  });

  it("200 nhưng không có text -> coi như tạm thời, thử lại", async () => {
    const { deps } = giaLap([json(200, { foo: 1 }), json(200, { text: "lần hai" })]);
    assert.deepEqual(await goiRouterChepLoi(DOAN, deps), { ok: true, chu: "lần hai" });
  });

  it("signal đã hủy trước khi gọi: het-gio, không chạm mạng", async () => {
    const { deps, goi } = giaLap([json(200, { text: "x" })]);
    const ac = new AbortController();
    ac.abort();
    const kq = await goiRouterChepLoi(DOAN, deps, ac.signal);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(goi.length, 0);
  });

  it("signal hủy trong lúc chờ hết suất: dừng ngay, không thử tiếp; signal đi tới fetch và ngu", async () => {
    const ac = new AbortController();
    const { deps, goi } = giaLap([loiRouter(503, "Transcription capacity reached"), json(200, { text: "không tới" })]);
    let signalNgu: AbortSignal | undefined;
    deps.ngu = async (_ms, sig) => {
      signalNgu = sig;
      ac.abort();
    };
    const kq = await goiRouterChepLoi(DOAN, deps, ac.signal);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(goi.length, 1);
    assert.equal(signalNgu, ac.signal);
    assert.ok(goi[0]!.init.signal, "fetch phải nhận signal (gộp với trần mỗi lần gọi)");
  });

  it("fetch bị hủy do signal của caller (không phải hết giờ mỗi lần gọi): het-gio, không thử lại", async () => {
    const ac = new AbortController();
    const { deps, goi } = giaLap([]);
    deps.fetch = (async () => {
      goi.push({ url: "", init: {} });
      ac.abort();
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    }) as typeof fetch;
    const kq = await goiRouterChepLoi(DOAN, deps, ac.signal);
    assert.equal(kq.ok ? null : kq.ma, "het-gio");
    assert.equal(goi.length, 1);
  });

  it("503 KHÔNG phải hết suất (proxy chết) -> tạm thời, không chờ kiểu hết suất", async () => {
    const { deps, goi } = giaLap([loiRouter(503, "Account proxy is unavailable"), loiRouter(503, "Account proxy is unavailable")]);
    const kq = await goiRouterChepLoi(DOAN, deps);
    assert.equal(kq.ok ? null : kq.ma, "tam-thoi");
    assert.equal(goi.length, 2);
  });
});
