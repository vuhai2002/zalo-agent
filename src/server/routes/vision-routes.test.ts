import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Hono } from "hono";
import { cleanupTestEnv, setupTestEnv } from "../../shared/test-env-setup.js";

/**
 * API /api/vision - tách khỏi dashboard-server.test.ts (đã dài) vì đây là
 * nhóm route riêng: chế độ đọc ảnh của model chính.
 */

let dataDir: string;
let app: Hono;
let sessionCookie: string;

const PASSWORD = "mat-khau-vision-123";

before(async () => {
  dataDir = setupTestEnv({ DASHBOARD_PASSWORD: PASSWORD });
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
  const { closeDatabase } = await import("../../conversation/database.js");
  closeDatabase();
  cleanupTestEnv(dataDir);
});

const authed = (path: string, init: RequestInit = {}) =>
  app.request(path, { ...init, headers: { ...init.headers, cookie: sessionCookie } });

const patchVision = (body: unknown) =>
  authed("/api/vision", {
    method: "PATCH",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });

type VisionView = { mode: string; imageMode: string; sidecar?: unknown };

const getVision = async (): Promise<VisionView> => (await (await authed("/api/vision")).json()) as VisionView;

describe("/api/vision - chế độ đọc ảnh của model chính", () => {
  it("GET trả chế độ + chế độ đang hiệu lực, không còn mục model phụ", async () => {
    const data = await getVision();
    assert.ok(["auto", "on", "off"].includes(data.mode));
    assert.ok(["native", "blind"].includes(data.imageMode));
    assert.equal(data.sidecar, undefined);
  });

  it("PATCH mode off có hiệu lực ngay: imageMode chuyển sang blind; on -> native", async () => {
    await patchVision({ mode: "off" });
    assert.deepEqual(await getVision(), { mode: "off", imageMode: "blind" });
    await patchVision({ mode: "on" });
    assert.deepEqual(await getVision(), { mode: "on", imageMode: "native" });
  });

  it("PATCH chặn giá trị lạ", async () => {
    assert.equal((await patchVision({ mode: "xyz" })).status, 400);
  });

  it("route của model phụ đã gỡ: không còn xóa cấu hình hay thử kết nối", async () => {
    assert.equal((await authed("/api/vision/sidecar", { method: "DELETE" })).status, 404);
    assert.equal((await authed("/api/vision/test", { method: "POST" })).status, 404);
  });
});
