import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

let dataDir: string;
let store: typeof import("./runtime-transcribe-settings.js");
let database: typeof import("../conversation/database.js");

before(async () => {
  dataDir = setupTestEnv({
    LLM_PROVIDER: "openai-compatible",
    LLM_BASE_URL: "https://router.test/v1",
    LLM_API_KEY: "sk-llm",
    TRANSCRIBE_MODEL: "cx/transcribe",
  });
  store = await import("./runtime-transcribe-settings.js");
  database = await import("../conversation/database.js");
});

beforeEach(() => store.clearTranscribeSettings());

after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

describe("runtime-transcribe-settings", () => {
  it("mặc định: dùng chung LLM chính, model lấy từ env - chạy được ngay không cần cấu hình", () => {
    const s = store.getTranscribeSettings();
    assert.equal(s.dungChungLlm, true);
    assert.equal(s.model, "cx/transcribe");
    const view = store.getTranscribeSettingsForApi();
    assert.equal(view.configured, true);
    assert.deepEqual(view.llm, { baseUrl: "https://router.test/v1", dungDuoc: true });
  });

  it("nhập riêng: key round-trip qua mã hóa, DB không giữ plaintext, API chỉ trả bản mask", () => {
    store.updateTranscribeSettings({ dungChungLlm: false, baseUrl: " https://stt.test/v1 ", apiKey: "sk-rieng-bi-mat" });
    const s = store.getTranscribeSettings();
    assert.equal(s.dungChungLlm, false);
    assert.equal(s.baseUrl, "https://stt.test/v1", "cắt khoảng trắng");
    assert.equal(s.apiKey, "sk-rieng-bi-mat");

    const raw = database.db.prepare("SELECT value FROM runtime_settings WHERE key = 'transcribe_api_key'").get() as { value: string };
    assert.ok(!raw.value.includes("sk-rieng-bi-mat"), "key phải mã hóa trong DB");

    const view = store.getTranscribeSettingsForApi();
    assert.ok(!JSON.stringify(view).includes("sk-rieng-bi-mat"), "API không được lộ key");
    assert.equal(view.hasApiKey, true);
    assert.equal(view.configured, true);
  });

  it("apiKey bỏ trống giữ key cũ; chuỗi rỗng tường minh xóa key", () => {
    store.updateTranscribeSettings({ dungChungLlm: false, baseUrl: "https://stt.test/v1", apiKey: "sk-giu" });
    store.updateTranscribeSettings({ model: "cx/transcribe" });
    assert.equal(store.getTranscribeSettings().apiKey, "sk-giu");
    store.updateTranscribeSettings({ apiKey: "" });
    assert.equal(store.getTranscribeSettings().apiKey, "");
    assert.equal(store.getTranscribeSettingsForApi().configured, false, "nhập riêng mà mất key thì chưa chạy được");
  });

  it("bật lại dùng chung: giữ cấu hình riêng để còn quay lại, nhưng đường gọi đi LLM chính", () => {
    store.updateTranscribeSettings({ dungChungLlm: false, baseUrl: "https://stt.test/v1", apiKey: "sk-rieng" });
    store.updateTranscribeSettings({ dungChungLlm: true });
    const s = store.getTranscribeSettings();
    assert.equal(s.apiKey, "sk-rieng", "chưa xóa");
    assert.equal(store.giaiCauHinhChepLoi(s, store.llmChoChepLoi())?.apiKey, "sk-llm");
  });

  it("xóa cấu hình: quay về dùng chung + model mặc định", () => {
    store.updateTranscribeSettings({ dungChungLlm: false, model: "khac/model", apiKey: "sk-x" });
    const s = store.clearTranscribeSettings();
    assert.deepEqual(s, { dungChungLlm: true, baseUrl: "", model: "cx/transcribe", apiKey: "" });
  });
});
