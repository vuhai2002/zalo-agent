import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { thuNhoRgba } from "./thu-nho-rgba.js";

describe("thu nhỏ RGBA bằng trung bình vùng", () => {
  it("4x2 -> 2x1: mỗi điểm đích là trung bình đúng khối 2x2 của nó, alpha = 255", () => {
    // Nửa trái đen/trắng xen kẽ (trung bình 127,5), nửa phải toàn đỏ
    const src = new Uint8ClampedArray([
      0, 0, 0, 0, 255, 255, 255, 0, 255, 0, 0, 0, 255, 0, 0, 0,
      255, 255, 255, 0, 0, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0,
    ]);
    const out = thuNhoRgba(src, 4, 2, 2, 1);
    assert.deepEqual([...out], [128, 128, 128, 255, 255, 0, 0, 255]);
  });

  it("tỉ lệ lẻ (3 -> 2): phần mép được tính theo diện tích phủ, không lệch màu", () => {
    const src = new Uint8ClampedArray(3 * 1 * 4).fill(200);
    assert.deepEqual([...thuNhoRgba(src, 3, 1, 2, 1)], [200, 200, 200, 255, 200, 200, 200, 255]);
  });
});
