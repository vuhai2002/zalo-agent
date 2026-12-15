import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { taoBoGomByte } from "./gom-byte-co-tran.js";

describe("taoBoGomByte", () => {
  it("ghi nối tiếp đúng thứ tự, trả đúng phần đã ghi", () => {
    const gom = taoBoGomByte(10);
    assert.ok(gom.them(Buffer.from([1, 2, 3])));
    assert.ok(gom.them(new Uint8Array([4, 5])));
    assert.deepEqual([...gom.ket()], [1, 2, 3, 4, 5]);
    assert.equal(gom.daGhi, 5);
  });

  it("đúng bằng trần thì nhận, vượt một byte thì từ chối và không ghi mảnh đó", () => {
    const gom = taoBoGomByte(4);
    assert.ok(gom.them(Buffer.alloc(4, 7)));
    assert.equal(gom.them(Buffer.alloc(1, 9)), false);
    assert.deepEqual([...gom.ket()], [7, 7, 7, 7]);
  });

  it("kết quả là view trên vùng cấp sẵn, không phải bản sao", () => {
    const gom = taoBoGomByte(1024);
    gom.them(Buffer.alloc(10, 1));
    assert.equal(gom.ket().buffer.byteLength >= 1024, true);
  });

  it("không ghi gì thì trả buffer rỗng, trần không hợp lệ thì ném ngay", () => {
    assert.equal(taoBoGomByte(8).ket().length, 0);
    assert.throws(() => taoBoGomByte(-1), RangeError);
    assert.throws(() => taoBoGomByte(Number.POSITIVE_INFINITY), RangeError);
  });
});
