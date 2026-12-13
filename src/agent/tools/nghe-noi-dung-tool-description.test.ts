import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MO_TA_NGHE_NOI_DUNG } from "./nghe-noi-dung-tool-description.js";

/**
 * Khóa các câu luật đã đo trên model thật (xem chú thích trong file mô tả): mất câu nào là
 * ca "lấy text trong video này" + tệp tới giữa lượt quay lại hỏng âm thầm.
 */
describe("mô tả tool nghe_noi_dung", () => {
  it("các cách nói lấy text / transcript / phụ đề / gỡ băng / dịch lời đều là xin lời nói", () => {
    for (const cum of ["lấy text", "transcript", "phụ đề", "gỡ băng", "dịch lời"]) {
      assert.ok(MO_TA_NGHE_NOI_DUNG.includes(cum), `thiếu cách nói "${cum}"`);
    }
    assert.match(MO_TA_NGHE_NOI_DUNG, /không xem được hình/);
  });

  it("video vừa gửi thì chép đúng tệp đó; video đã chép thì không chép lại hay mở lại link", () => {
    assert.match(MO_TA_NGHE_NOI_DUNG, /VỪA gửi thì chép đúng tệp đó \(mucSo=1\)/);
    assert.match(MO_TA_NGHE_NOI_DUNG, /đừng chép lại hay mở lại link/);
    assert.match(MO_TA_NGHE_NOI_DUNG, /đang được tải lên/);
  });
});
