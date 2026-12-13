import { useState } from "react";
import type { TranscribeSettings, TranscribeSettingsUpdate } from "../dashboard-api-client";
import { api, ApiError } from "../dashboard-api-client";
import { useConfirmDialog } from "../shared/confirm-dialog";
import { SecretInput } from "../shared/secret-input";
import { ModalField, modalButton, ToolModalShell } from "./tool-settings-modal-shell";

/**
 * Modal cấu hình chép lời, mở từ nút Settings trên dòng tool "Nghe lời thoại".
 *
 * MẶC ĐỊNH dùng chung base URL + key của LLM chính: đổi khóa router chỉ phải sửa ở trang LLM,
 * không phải nhớ thêm chỗ nào. Bỏ dùng chung thì nhập router + khóa riêng - cho ca khóa chat
 * bị giới hạn model mà router không cho thêm model chép lời vào khóa đó.
 *
 * Nút "Thử chép lời" gửi 0,5 giây im lặng bằng giá trị ĐANG NHẬP (chưa cần lưu): gần như không
 * tốn gì mà lộ ngay lỗi quyền khóa / tên combo / sai base URL.
 */

type TrangThai = { tone: "green" | "red" | "blue"; text: string; goiY?: string };

const MAU_TRANG_THAI: Record<TrangThai["tone"], string> = {
  green:
    "border-emerald-100 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300",
  blue: "border-sky-100 dark:border-sky-900/50 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300",
  red: "border-red-100 dark:border-red-900/50 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300",
};

export function TranscribeSettingsModal({
  settings,
  onClose,
  onSaved,
}: {
  settings: TranscribeSettings;
  onClose: () => void;
  onSaved: (next: TranscribeSettings) => void;
}) {
  const [dungChungLlm, setDungChungLlm] = useState(settings.dungChungLlm);
  const [model, setModel] = useState(settings.model);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<TrangThai | null>(null);
  const { confirm, confirmDialog } = useConfirmDialog();

  const coCauHinhRieng = !settings.dungChungLlm || settings.hasApiKey || Boolean(settings.baseUrl);

  /** Giá trị đang nhập - dùng chung cho Lưu và Thử. Base URL ẩn thì không gửi (giữ bản đã lưu) */
  const giaTri = (): TranscribeSettingsUpdate => ({
    dungChungLlm,
    model: model.trim(),
    ...(dungChungLlm ? {} : { baseUrl: baseUrl.trim() }),
    // Bỏ trống = giữ key hiện tại (xóa key dùng nút riêng bên dưới)
    apiKey: dungChungLlm ? undefined : apiKey || undefined,
  });

  async function save() {
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.updateTranscribe(giaTri());
      onSaved(res);
      onClose();
    } catch (err) {
      setStatus({ tone: "red", text: err instanceof ApiError ? err.message : "Lưu thất bại" });
    } finally {
      setBusy(false);
    }
  }

  async function thu() {
    setBusy(true);
    setStatus({ tone: "blue", text: "Đang gửi 0,5 giây im lặng tới router..." });
    try {
      const kq = await api.testTranscribe(giaTri());
      setStatus(
        kq.ok
          ? { tone: "green", text: `Chép lời chạy được - router trả lời sau ${String(Math.max(kq.giay, 0.1)).replace(".", ",")} giây.` }
          : { tone: "red", text: `Chưa chép lời được: ${kq.loi}`, goiY: kq.goiY },
      );
    } catch (err) {
      setStatus({ tone: "red", text: err instanceof ApiError ? err.message : "Không gọi được" });
    } finally {
      setBusy(false);
    }
  }

  async function clearSettings() {
    // Mất key riêng (phải xin lại từ router) nên hỏi trước - cùng nếp với modal vẽ ảnh
    const ok = await confirm({
      title: "Xóa cấu hình chép lời riêng?",
      message: "Bot quay về dùng chung base URL + key của LLM chính và model mặc định. Key riêng (nếu có) cũng bị xóa.",
    });
    if (!ok) return;
    setBusy(true);
    setStatus(null);
    try {
      const res = await api.clearTranscribe();
      onSaved(res);
      onClose();
    } catch (err) {
      setStatus({ tone: "red", text: err instanceof ApiError ? err.message : "Xóa thất bại" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ToolModalShell
        title="Nghe lời thoại"
        subtitle="Endpoint OpenAI-compatible /audio/transcriptions - chép lời tin thoại, ghi âm, video và link video."
        onClose={onClose}
        footer={
          <>
            {coCauHinhRieng && (
              <button type="button" onClick={clearSettings} disabled={busy} className={`mr-auto ${modalButton.danger}`}>
                Xóa cấu hình
              </button>
            )}
            <button
              type="button"
              onClick={thu}
              disabled={busy}
              title="Gửi 0,5 giây im lặng bằng giá trị đang nhập - chưa cần lưu"
              className={modalButton.secondary}
            >
              Thử chép lời
            </button>
            <button type="button" onClick={onClose} className={modalButton.cancel}>
              Hủy
            </button>
            <button type="button" onClick={save} disabled={busy} className={modalButton.primary}>
              {busy ? "Đang lưu..." : "Lưu"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-tile px-3.5 py-3">
            <input
              type="checkbox"
              checked={dungChungLlm}
              onChange={(e) => setDungChungLlm(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-zalo-500"
            />
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-ink">Dùng key và endpoint của LLM chính</span>
              <span className="mt-0.5 block break-words text-[12px] leading-[1.6] text-ink-soft">
                {!dungChungLlm
                  ? "Đang dùng router và khóa riêng nhập bên dưới - chỉ dành cho chép lời."
                  : settings.llm.dungDuoc
                    ? `Đang dùng ${settings.llm.baseUrl} - đổi khóa ở trang LLM là chép lời đổi theo.`
                    : "LLM chính chưa đi qua router OpenAI-compatible nên không dùng chung được - bỏ tích để nhập router riêng."}
              </span>
            </span>
          </label>

          {!dungChungLlm && (
            <>
              <ModalField
                id="transcribe-base-url"
                label="Base URL"
                hint="Giống ô Base URL ở trang LLM, thường kết thúc bằng /v1 - bot tự nối /audio/transcriptions."
              >
                <input
                  id="transcribe-base-url"
                  className="gc-input w-full"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://router.example.com/v1"
                />
              </ModalField>

              <ModalField id="transcribe-api-key" label="API key">
                <SecretInput
                  id="transcribe-api-key"
                  value={apiKey}
                  onChange={setApiKey}
                  placeholder={settings.hasApiKey ? `Hiện tại ${settings.apiKeyMasked} - bỏ trống để giữ` : "Dán API key vào đây"}
                />
              </ModalField>
            </>
          )}

          <ModalField
            id="transcribe-model"
            label="Model"
            hint="Dạng provider/model, vd cx/transcribe. Router không nhận tên combo ở đường chép lời."
          >
            <input
              id="transcribe-model"
              className="gc-input w-full"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder="cx/transcribe"
            />
          </ModalField>
        </div>

        {status && (
          <div className={`rounded-xl border px-4 py-2.5 text-[13px] leading-[1.6] ${MAU_TRANG_THAI[status.tone]}`}>
            <p className="break-words">{status.text}</p>
            {status.goiY && <p className="mt-1 break-words">{status.goiY}</p>}
          </div>
        )}
      </ToolModalShell>
      {confirmDialog}
    </>
  );
}
