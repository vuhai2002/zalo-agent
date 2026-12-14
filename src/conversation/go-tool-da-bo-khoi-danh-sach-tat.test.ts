import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { goToolDaBoKhoiDanhSachTat } from "./go-tool-da-bo-khoi-danh-sach-tat.js";

function dbCu(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE agents (id TEXT PRIMARY KEY, disabled_tools TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE accounts (id TEXT PRIMARY KEY, disabled_tools TEXT NOT NULL DEFAULT '[]');
    INSERT INTO agents VALUES ('a1', '["read_image","web_search","chep_chu_anh"]'), ('a2', '["web_fetch"]'), ('a3', '[]');
    INSERT INTO accounts VALUES ('k1', '["chep_chu_anh"]'), ('k2', 'hỏng-không-phải-json');
  `);
  return db;
}
const doc = (db: DatabaseSync, bang: string) =>
  Object.fromEntries((db.prepare(`SELECT id, disabled_tools AS t FROM ${bang} ORDER BY id`).all() as { id: string; t: string }[]).map((r) => [r.id, r.t]));

describe("gỡ tool đã bỏ khỏi danh sách tắt (agent cũ lưu không bị 400)", () => {
  it("gỡ read_image / chep_chu_anh, giữ nguyên các tool khác và thứ tự", () => {
    const db = dbCu();
    goToolDaBoKhoiDanhSachTat(db);
    assert.deepEqual(JSON.parse(doc(db, "agents").a1!), ["web_search"]);
    assert.deepEqual(JSON.parse(doc(db, "accounts").k1!), []);
  });

  it("dòng không chứa tool đã bỏ hoặc không phải JSON thì không đụng; chạy lại không đổi gì", () => {
    const db = dbCu();
    goToolDaBoKhoiDanhSachTat(db);
    const lan1 = { ...doc(db, "agents"), ...doc(db, "accounts") };
    assert.equal(lan1.a2, '["web_fetch"]');
    assert.equal(lan1.a3, "[]");
    assert.equal(lan1.k2, "hỏng-không-phải-json");
    goToolDaBoKhoiDanhSachTat(db);
    assert.deepEqual({ ...doc(db, "agents"), ...doc(db, "accounts") }, lan1);
  });
});
