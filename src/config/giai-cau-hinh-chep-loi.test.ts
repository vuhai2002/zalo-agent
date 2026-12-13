import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { giaiCauHinhChepLoi, type LlmChoChepLoi, type TranscribeSettings } from "./giai-cau-hinh-chep-loi.js";

const llmRouter: LlmChoChepLoi = { goiThangHang: false, baseUrl: "https://router.test/v1/", apiKey: "sk-llm" };
// Có base URL (vd proxy của hãng) để chứng minh luật chặn là vì GỌI THẲNG HÃNG, không phải vì thiếu URL
const llmThangHang: LlmChoChepLoi = { goiThangHang: true, baseUrl: "https://api.anthropic.com", apiKey: "sk-anthropic" };

const s = (x: Partial<TranscribeSettings> = {}): TranscribeSettings => ({
  dungChungLlm: true,
  baseUrl: "",
  model: "cx/transcribe",
  apiKey: "",
  ...x,
});

describe("giaiCauHinhChepLoi", () => {
  it("dùng chung: base URL + key của LLM chính, nối /audio/transcriptions (bỏ dấu / thừa)", () => {
    assert.deepEqual(giaiCauHinhChepLoi(s(), llmRouter), {
      url: "https://router.test/v1/audio/transcriptions",
      apiKey: "sk-llm",
      model: "cx/transcribe",
    });
  });

  it("dùng chung mà LLM chính gọi thẳng hãng: không có endpoint chép lời", () => {
    assert.equal(giaiCauHinhChepLoi(s(), llmThangHang), null);
  });

  it("nhập riêng: dùng base URL + key riêng, kể cả khi LLM chính gọi thẳng hãng", () => {
    const cfg = giaiCauHinhChepLoi(s({ dungChungLlm: false, baseUrl: "https://stt.test/v1", apiKey: "sk-stt" }), llmThangHang);
    assert.deepEqual(cfg, { url: "https://stt.test/v1/audio/transcriptions", apiKey: "sk-stt", model: "cx/transcribe" });
  });

  it("nhập riêng thiếu key: KHÔNG lấy lẫn key của LLM chính (không gửi khóa chat tới endpoint lạ)", () => {
    assert.equal(giaiCauHinhChepLoi(s({ dungChungLlm: false, baseUrl: "https://stt.test/v1" }), llmRouter), null);
    assert.equal(giaiCauHinhChepLoi(s({ dungChungLlm: false, apiKey: "sk-stt" }), llmRouter), null, "thiếu base URL");
  });

  it("model rỗng hoặc toàn khoảng trắng: chưa cấu hình; model được cắt khoảng trắng", () => {
    assert.equal(giaiCauHinhChepLoi(s({ model: "  " }), llmRouter), null);
    assert.equal(giaiCauHinhChepLoi(s({ model: " cx/transcribe " }), llmRouter)?.model, "cx/transcribe");
  });
});
