import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Chế độ đọc ảnh của model chính + dọn dữ liệu của model phụ đã bỏ. DB phải dựng sẵn TRƯỚC khi
// import module chạm DB (migration chạy lúc nạp `database.ts`), nên mọi import đều động.
let dataDir: string;
let vision: typeof import("./runtime-vision-settings.js");
let database: typeof import("../conversation/database.js");

before(async () => {
  dataDir = setupTestEnv({ LLM_VISION_MODE: "auto" });
  // DB "cũ" như prod trước bản này: bảng mô tả ảnh + 3 dòng cấu hình sidecar (một dòng là API key)
  const cu = new DatabaseSync(path.join(dataDir, "zalo-agent.db"));
  cu.exec(`
    CREATE TABLE runtime_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE image_descriptions (rel_path TEXT PRIMARY KEY, description TEXT NOT NULL);
    INSERT INTO image_descriptions VALUES ('media/a/t/x.jpg', 'mô tả');
    INSERT INTO runtime_settings (key, value) VALUES
      ('vision_sidecar_base_url', 'https://x.test/v1'),
      ('vision_sidecar_model', 'm'),
      ('vision_sidecar_api_key', 'khoa-da-ma-hoa'),
      ('vision_mode', 'on');
  `);
  cu.close();
  database = await import("../conversation/database.js");
  vision = await import("./runtime-vision-settings.js");
});
after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

describe("dọn dữ liệu model phụ đọc ảnh lúc boot", () => {
  it("bảng mô tả ảnh và 3 dòng cấu hình sidecar (cả API key) biến mất; chế độ đọc ảnh giữ nguyên", () => {
    const bang = database.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'image_descriptions'").get();
    assert.equal(bang, undefined);
    const dong = database.db.prepare("SELECT key FROM runtime_settings WHERE key LIKE 'vision_sidecar_%'").all();
    assert.deepEqual(dong, []);
    assert.equal(vision.getVisionSettings().mode, "on", "dòng vision_mode không bị đụng");
  });
});

describe("chế độ đọc ảnh của model chính", () => {
  it("đổi được và đọc lại đúng; chỉ còn trường mode", () => {
    assert.deepEqual(vision.updateVisionSettings({ mode: "off" }), { mode: "off" });
    assert.deepEqual(vision.getVisionSettingsForApi(), { mode: "off" });
  });

  it("giá trị lạ trong DB thì rơi về env", () => {
    database.db.prepare("UPDATE runtime_settings SET value = 'xyz' WHERE key = 'vision_mode'").run();
    assert.equal(vision.getVisionSettings().mode, "auto");
  });
});
