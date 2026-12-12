/**
 * Chạy MỘT lượt agent THEO LỊCH cho bộ eval: dựng đúng "tin" tổng hợp mà scheduler
 * dựng (`buildSyntheticMessage`) rồi gọi `runAgentTurn` với `isolated: true` - y như
 * `runAgentJob` ở `run-scheduled-job.ts`.
 *
 * Vì sao cần: lỗi bản tin 2026-12-03 (GPT-6.2 gửi "Nhắc lịch: tổng hợp bản tin..."
 * thay vì làm bản tin) chỉ lộ ra ở lượt theo lịch - khung prompt khác hẳn lượt chat,
 * mà bộ eval cũ chỉ chạy lượt chat nên đổi model xong vẫn xanh.
 *
 * Bỏ qua phần sổ sách của scheduler (trần ngày, `delivery_attempts`, gửi Zalo): thứ
 * cần đo là model LÀM việc hay CHÉP LẠI câu mô tả việc. Chữ trả về là `result.text`
 * - đúng chữ scheduler sẽ đem gửi.
 *
 * KHÔNG import tĩnh module nào chạm DB (xem `run-eval-static-imports-no-db.test.ts`):
 * mọi thứ nạp ĐỘNG bên trong hàm, sau khi `setupTestEnv()` đã chạy.
 */

import type { API } from "zca-js";
import type { AccountConfig } from "../src/config/account-store.js";
import type { StepTrace } from "../src/agent/agent-step-trace.js";
import type { ScheduledJob } from "../src/scheduler/scheduled-job-store.js";

export type KetQuaLuotTheoLich = {
  traLoi: string;
  toolDaGoiKemArgs: { name: string; input: string }[];
  tokens: number;
};

export async function chayLuotTheoLich(o: {
  account: AccountConfig;
  api: API;
  threadId: string;
  laNhom: boolean;
  /** Payload của job `agent` - đúng chữ model tự ghi lúc đặt lịch */
  payload: string;
}): Promise<KetQuaLuotTheoLich> {
  const { buildSyntheticMessage } = await import("../src/scheduler/scheduled-job-prompt.js");
  const { runAgentTurn } = await import("../src/agent/agent-loop.js");
  const { ThreadType } = await import("zca-js");

  const job = {
    id: "eval-lich-hen",
    accountId: o.account.id,
    threadId: o.threadId,
    threadType: o.laNhom ? ThreadType.Group : ThreadType.User,
    createdBy: "eval-user",
    kind: "agent",
    payload: o.payload,
    name: "eval",
  } as ScheduledJob;

  const trace: StepTrace[] = [];
  const result = await runAgentTurn({
    api: o.api,
    account: o.account,
    batch: [buildSyntheticMessage(job, new Date())],
    trace,
    isolated: true,
  });
  return {
    traLoi: result.text,
    toolDaGoiKemArgs: trace.flatMap((s) => s.toolCalls),
    tokens: result.usage.totalTokens,
  };
}
