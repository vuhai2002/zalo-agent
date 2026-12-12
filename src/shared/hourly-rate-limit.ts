/**
 * Bộ đếm hạn mức theo cửa sổ TRƯỢT 1 giờ, đếm riêng từng key (thường là
 * `accountId:threadId`).
 *
 * Bot đọc tin người lạ nên mọi tool tốn kém đều cần trần: tạo file tốn CPU, vẽ
 * ảnh tốn tiền thật. Tách ra dùng chung vì phần khó không phải chuyện đếm mà là
 * chuyện DỌN: giữ entry cho mọi thread từng nhắn thì bộ nhớ phình vô hạn khi
 * chạy dài ngày (hồi quy rò rỉ Map ở V2.4). Chép logic này sang chỗ thứ hai là
 * chép cả cái bẫy đó, và bản sửa cho chỗ này sẽ không bao giờ tới chỗ kia.
 */

/** Cửa sổ tính hạn mức - chính sách chống spam, không có "con số đúng" */
const WINDOW_MS = 60 * 60 * 1000;

export type RateCheck = { ok: true } | { ok: false; reason: string };

export type HourlyRateLimitOptions = {
  /** Hàm chứ không phải số: trần đọc từ env lúc GỌI nên đổi env là ăn ngay */
  limit: () => number;
  buildReason: (info: { used: number; limit: number; waitMinutes: number }) => string;
};

export type HourlyRateLimit = {
  /**
   * Còn suất thì GHI NHẬN luôn lần này rồi trả ok.
   *
   * `soLuong` (mặc định 1) là số suất lần này ăn - cho trần đo bằng ĐƠN VỊ chứ
   * không bằng số lần gọi (phút âm thanh chép lời: tệp 45 phút ăn 45 suất).
   * Hoặc đủ chỗ cho cả `soLuong`, hoặc không ghi gì: ăn một phần rồi từ chối là
   * để lại suất "ma" không ai hoàn.
   */
  check: (key: string, now?: number, soLuong?: number) => RateCheck;
  /**
   * Trả lại MỘT suất vừa ghi nhận cho `key`.
   *
   * Dùng khi việc THẤT BẠI: `check` ghi nhận ngay lúc gọi, nên không hoàn thì
   * lần hỏng cũng ăn suất. Ca thật đã thấy ở tool tải video: nguồn đang sập,
   * người dùng thử 15 link đều hỏng, hết suất, lần 16 nhận "Đã tải 15 video
   * trong 1 giờ qua" - câu đó nói sai sự thật vì chưa gửi được cái nào, và họ
   * phải chờ một tiếng cho 15 lần hỏng.
   *
   * Trần này sinh ra để chặn việc GỬI ồ ạt (rủi ro khóa nick), mà tin không gửi
   * được thì không tạo ra rủi ro đó - đếm nó là đếm sai thứ.
   *
   * Không có suất nào để hoàn thì im lặng bỏ qua: gọi thừa không được phép làm
   * số đếm âm.
   */
  hoanSuat: (key: string, now?: number, soLuong?: number) => void;
  /** Còn suất cho `key` không - CHỈ XEM, không ghi nhận (để quyết có nên làm việc đắt trước đó không) */
  conSuat: (key: string, now?: number) => boolean;
  /** Chỉ dùng cho test - xóa toàn bộ trạng thái đếm */
  reset: () => void;
  /**
   * Số key đang giữ trong bộ nhớ. CHỈ DÙNG CHO TEST.
   *
   * Có mặt vì nếu không thì việc DỌN RÁC của module này không quan sát được từ
   * ngoài, và thứ không quan sát được thì không test được: đã đo, bỏ hẳn bộ lọc
   * `cutoff` trong `hoanSuat` mà cả bộ test vẫn xanh. Bot thường trú gặp hàng
   * nghìn thread nên phình Map là hồi quy có thật (đã xảy ra ở V2.4).
   */
  soKeyDangGiu: () => number;
};

export function createHourlyRateLimit({ limit, buildReason }: HourlyRateLimitOptions): HourlyRateLimit {
  /** key -> mốc thời gian các lần dùng còn trong cửa sổ */
  const recentByKey = new Map<string, number[]>();

  function pruneStale(cutoff: number): void {
    for (const [key, times] of recentByKey) {
      const alive = times.filter((at) => at > cutoff);
      if (alive.length === 0) recentByKey.delete(key);
      else if (alive.length !== times.length) recentByKey.set(key, alive);
    }
  }

  return {
    check(key, now = Date.now(), soLuong = 1) {
      const cutoff = now - WINDOW_MS;
      const max = limit();
      const recent = (recentByKey.get(key) ?? []).filter((at) => at > cutoff);
      const can = Math.max(1, Math.floor(soLuong));

      if (recent.length + can > max) {
        // Dọn luôn các key khác đã nguội - tiện thể tránh phình Map
        pruneStale(cutoff);
        if (recent.length > 0) recentByKey.set(key, recent);
        // Phải chờ đủ số mốc cũ rơi khỏi cửa sổ để vừa chỗ cho `can` suất. Xin
        // nhiều hơn cả trần thì không bao giờ vừa - báo cả cửa sổ.
        const mocPhaiRoi = recent[recent.length + can - max - 1];
        const conMs = mocPhaiRoi === undefined ? WINDOW_MS : mocPhaiRoi + WINDOW_MS - now;
        const waitMinutes = Math.max(1, Math.ceil(conMs / 60_000));
        return { ok: false, reason: buildReason({ used: recent.length, limit: max, waitMinutes }) };
      }

      for (let i = 0; i < can; i++) recent.push(now);
      recentByKey.set(key, recent);
      pruneStale(cutoff);
      return { ok: true };
    },

    hoanSuat(key, now = Date.now(), soLuong = 1) {
      const cutoff = now - WINDOW_MS;
      const recent = (recentByKey.get(key) ?? []).filter((at) => at > cutoff);
      // Bỏ mốc MỚI NHẤT. Các mốc chỉ là dấu thời gian và thứ duy nhất được đọc
      // là SỐ LƯỢNG, nên bỏ cái nào cũng tương đương - lấy cái mới nhất để hai
      // lượt chạy song song cùng thread hoàn đúng phần của mình.
      for (let i = 0; i < Math.max(1, Math.floor(soLuong)); i++) recent.pop();
      if (recent.length === 0) recentByKey.delete(key);
      else recentByKey.set(key, recent);
    },

    conSuat(key, now = Date.now()) {
      const cutoff = now - WINDOW_MS;
      return (recentByKey.get(key) ?? []).filter((at) => at > cutoff).length < limit();
    },

    reset() {
      recentByKey.clear();
    },

    soKeyDangGiu() {
      return recentByKey.size;
    },
  };
}
