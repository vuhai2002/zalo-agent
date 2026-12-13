import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LlmChoChepLoi, TranscribeSettings } from "../config/giai-cau-hinh-chep-loi.js";
import { ghepGiaTriThu, goiYChoLoiThu, thuVoiGiaTriDangNhap, wavIm } from "./thu-chep-loi.js";

const llmRouter: LlmChoChepLoi = { goiThangHang: false, baseUrl: "https://router.test/v1", apiKey: "sk-llm" };
const daLuu: TranscribeSettings = { dungChungLlm: false, baseUrl: "https://stt.test/v1", model: "cx/transcribe", apiKey: "sk-da-luu" };

type LoiGoi = { url: string; auth: string; model: string; coFile: boolean };

/** fetch giả: ghi lại lời gọi, trả lần lượt các phản hồi dựng sẵn */
function fetchGia(...phanHoi: Response[]) {
  const goi: LoiGoi[] = [];
  const fn = (async (url: string | URL, init?: RequestInit) => {
    const form = init?.body as FormData;
    goi.push({
      url: String(url),
      auth: String((init?.headers as Record<string, string>).Authorization),
      model: String(form.get("model")),
      coFile: form.get("file") instanceof Blob,
    });
    return phanHoi[Math.min(goi.length - 1, phanHoi.length - 1)]!;
  }) as typeof fetch;
  return { fn, goi };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("thử chép lời", () => {
  it("router trả text: ok, gửi đúng URL + key + model đang nhập", async () => {
    const { fn, goi } = fetchGia(json(200, { text: "" }));
    const kq = await thuVoiGiaTriDangNhap(daLuu, { model: "cx/transcribe" }, llmRouter, fn);
    assert.equal(kq.ok, true);
    assert.deepEqual(goi, [{ url: "https://stt.test/v1/audio/transcriptions", auth: "Bearer sk-da-luu", model: "cx/transcribe", coFile: true }]);
  });

  it("thử bằng giá trị ĐANG NHẬP chưa lưu: dùng chung thì gửi key LLM, không phải key riêng đã lưu", async () => {
    const { fn, goi } = fetchGia(json(200, { text: "" }));
    await thuVoiGiaTriDangNhap(daLuu, { dungChungLlm: true }, llmRouter, fn);
    assert.equal(goi[0]?.url, "https://router.test/v1/audio/transcriptions");
    assert.equal(goi[0]?.auth, "Bearer sk-llm");
  });

  it("khóa không được dùng model (403): báo lỗi router kèm gợi ý sửa quyền khóa", async () => {
    const { fn } = fetchGia(json(403, { error: { message: 'This API key is not allowed to use model "cx/transcribe"' } }));
    const kq = await thuVoiGiaTriDangNhap(daLuu, {}, llmRouter, fn);
    assert.equal(kq.ok, false);
    if (kq.ok) return;
    assert.match(kq.loi, /HTTP 403: This API key is not allowed/);
    assert.match(kq.goiY ?? "", /quyền dùng model/);
  });

  it("nhập tên combo (400 Invalid model format): gợi ý nhập dạng provider/model", async () => {
    const { fn } = fetchGia(json(400, { error: { message: "Invalid model format" } }));
    const kq = await thuVoiGiaTriDangNhap(daLuu, { model: "transcribe" }, llmRouter, fn);
    assert.equal(kq.ok, false);
    if (kq.ok) return;
    assert.match(kq.goiY ?? "", /provider\/model/);
  });

  it("thiếu cấu hình: không gọi router, nói rõ thiếu gì", async () => {
    const { fn, goi } = fetchGia(json(200, { text: "" }));
    const thangHang = await thuVoiGiaTriDangNhap(daLuu, { dungChungLlm: true }, { goiThangHang: true, baseUrl: "", apiKey: "k" }, fn);
    assert.deepEqual(thangHang.ok ? null : thangHang.loi.slice(0, 40), "LLM chính đang gọi thẳng nhà cung cấp, k");
    const thieuKey = await thuVoiGiaTriDangNhap({ ...daLuu, apiKey: "" }, {}, llmRouter, fn);
    assert.match(thieuKey.ok ? "" : thieuKey.loi, /Base URL và API key/);
    assert.equal(goi.length, 0);
  });

  it("ô key bỏ trống giữ key đã lưu; nhập key mới thì dùng key mới", () => {
    assert.equal(ghepGiaTriThu(daLuu, { apiKey: "" }).apiKey, "sk-da-luu");
    assert.equal(ghepGiaTriThu(daLuu, { apiKey: "sk-moi" }).apiKey, "sk-moi");
  });

  it("gợi ý cho 401 / 404, không gợi ý bừa cho lỗi lạ", () => {
    assert.match(goiYChoLoiThu("HTTP 401: Invalid API key") ?? "", /từ chối khóa/);
    assert.match(goiYChoLoiThu("HTTP 404") ?? "", /\/v1/);
    assert.equal(goiYChoLoiThu("HTTP 418: teapot"), undefined);
  });

  it("WAV im lặng có header hợp lệ đúng độ dài", () => {
    const w = wavIm(0.5);
    assert.equal(w.length, 44 + 16_000);
    assert.equal(w.toString("ascii", 0, 4), "RIFF");
    assert.equal(w.readUInt32LE(40), 16_000);
  });
});
