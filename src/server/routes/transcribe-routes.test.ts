import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Hono } from "hono";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";

/** API /api/transcribe - cấu hình chép lời cho tool nghe_noi_dung + tin thoại */

let dataDir: string;
let app: Hono;
let sessionCookie: string;
const fetchGoc = globalThis.fetch;

const PASSWORD = "mat-khau-chep-loi-123";

before(async () => {
  dataDir = setupTestEnv({
    DASHBOARD_PASSWORD: PASSWORD,
    LLM_PROVIDER: "openai-compatible",
    LLM_BASE_URL: "https://router.test/v1",
    LLM_API_KEY: "sk-llm",
  });
  const { buildDashboardApp } = await import("../dashboard-server.js");
  app = buildDashboardApp();
  const login = await app.request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ password: PASSWORD }),
    headers: { "content-type": "application/json" },
  });
  sessionCookie = login.headers.get("set-cookie")!.split(";")[0]!;
});

after(async () => {
  globalThis.fetch = fetchGoc;
  const { closeDatabase } = await import("../../conversation/database.js");
  closeDatabase();
  cleanupTestEnv(dataDir);
});

const authed = (path: string, init: RequestInit = {}) =>
  app.request(path, { ...init, headers: { ...init.headers, cookie: sessionCookie } });

const guiJson = (path: string, method: string, body: unknown) =>
  authed(path, { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } });

describe("/api/transcribe", () => {
  it("chưa đăng nhập: 401", async () => {
    assert.equal((await app.request("/api/transcribe")).status, 401);
  });

  it("GET mặc định: dùng chung LLM, đã chạy được", async () => {
    const view = (await (await authed("/api/transcribe")).json()) as { dungChungLlm: boolean; configured: boolean; model: string };
    assert.equal(view.dungChungLlm, true);
    assert.equal(view.configured, true);
    assert.equal(view.model, "cx/transcribe");
  });

  it("PATCH lưu key riêng, response không lộ plaintext; base URL sai định dạng thì 400", async () => {
    const res = await guiJson("/api/transcribe", "PATCH", { dungChungLlm: false, baseUrl: "https://stt.test/v1", apiKey: "sk-rieng-xyz" });
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.ok(!body.includes("sk-rieng-xyz"));
    assert.equal((JSON.parse(body) as { hasApiKey: boolean }).hasApiKey, true);
    assert.equal((await guiJson("/api/transcribe", "PATCH", { baseUrl: "ftp://x" })).status, 400);
  });

  it("POST /test: gửi bằng giá trị đang nhập, lỗi router trả về 200 kèm ok:false + gợi ý", async () => {
    let urlDaGoi = "";
    globalThis.fetch = (async (url: string | URL) => {
      urlDaGoi = String(url);
      return new Response(JSON.stringify({ error: { message: "Invalid model format" } }), { status: 400 });
    }) as typeof fetch;
    try {
      const res = await guiJson("/api/transcribe/test", "POST", { dungChungLlm: true, model: "transcribe" });
      assert.equal(res.status, 200);
      const kq = (await res.json()) as { ok: boolean; goiY?: string };
      assert.equal(kq.ok, false);
      assert.match(kq.goiY ?? "", /provider\/model/);
      assert.equal(urlDaGoi, "https://router.test/v1/audio/transcriptions", "giá trị đang nhập (dùng chung) thắng cấu hình đã lưu");
    } finally {
      globalThis.fetch = fetchGoc;
    }
  });

  it("DELETE xóa cả key riêng, quay về dùng chung", async () => {
    const view = (await (await authed("/api/transcribe", { method: "DELETE" })).json()) as { dungChungLlm: boolean; hasApiKey: boolean };
    assert.equal(view.dungChungLlm, true);
    assert.equal(view.hasApiKey, false);
  });
});
