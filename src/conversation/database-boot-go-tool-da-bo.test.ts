import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { cleanupTestEnv, setupTestEnv } from "../shared/test-env-setup.js";

// Canh DÂY NỐI, không canh hàm (hàm có test riêng): DB cũ có agent/account tắt `read_image` - boot xong
// thì khóa đó phải biến mất, không thì trang sửa agent/account bị 400 mỗi lần lưu.
let dataDir: string;
let database: typeof import("./database.js");

before(async () => {
  dataDir = setupTestEnv();
  const cu = new DatabaseSync(path.join(dataDir, "zalo-agent.db"));
  cu.exec(`
    CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT NOT NULL, disabled_tools TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE accounts (id TEXT PRIMARY KEY, label TEXT NOT NULL, agent_id TEXT NOT NULL, disabled_tools TEXT NOT NULL DEFAULT '[]');
    INSERT INTO agents (id, name, disabled_tools) VALUES ('a1', 'Agent cũ', '["read_image","web_search"]');
    INSERT INTO accounts (id, label, agent_id, disabled_tools) VALUES ('k1', 'Nick cũ', 'a1', '["chep_chu_anh"]');
  `);
  cu.close();
  database = await import("./database.js");
});
after(() => {
  database.closeDatabase();
  cleanupTestEnv(dataDir);
});

describe("boot dọn tool đã bỏ khỏi danh sách tắt", () => {
  it("agent và account cũ không còn read_image / chep_chu_anh", () => {
    const a = database.db.prepare("SELECT disabled_tools AS t FROM agents WHERE id = 'a1'").get() as { t: string };
    const k = database.db.prepare("SELECT disabled_tools AS t FROM accounts WHERE id = 'k1'").get() as { t: string };
    assert.deepEqual(JSON.parse(a.t), ["web_search"]);
    assert.deepEqual(JSON.parse(k.t), []);
  });
});
