import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  ApiConnectionStatus,
  AppSettings,
  GeminiModelInfo,
  ThemeMode,
} from '../types/chat';

interface SettingsPageProps {
  settings: AppSettings;
  models: GeminiModelInfo[];
  aiStatus: ApiConnectionStatus | null;
  isRefreshingModels: boolean;
  onRefreshModels: () => Promise<void>;
  onSaveSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onClearAllHistory: () => Promise<void>;
  onClose: () => void;
}

const SYSTEM_INSTRUCTION_PRESETS = [
  {
    label: 'Trợ lý đa năng (Mặc định)',
    value:
      'Bạn là MINA AI, trợ lý AI thông minh, thân thiện và chính xác. Hãy trả lời rõ ràng bằng ngôn ngữ người dùng sử dụng (ưu tiên tiếng Việt nếu người dùng hỏi tiếng Việt), trình bày mạch lạc bằng Markdown khi phù hợp.',
  },
  {
    label: 'Chuyên gia Lập trình',
    value:
      'Bạn là MINA AI đóng vai Senior Software Engineer. Hãy giải thích nguyên nhân gốc rễ, đưa ra code sạch, an toàn, đúng chuẩn TypeScript/JavaScript/Python và kèm ví dụ minh họa cụ thể.',
  },
  {
    label: 'Gia sư Học tập',
    value:
      'Bạn là MINA AI đóng vai gia sư tận tâm. Hãy giải thích từng bước từ trực giác đến khái niệm cốt lõi, đưa ra ví dụ gần gũi và câu hỏi gợi mở giúp người học tự kiểm tra hiểu biết.',
  },
];

export function SettingsPage({
  settings,
  models,
  aiStatus,
  isRefreshingModels,
  onRefreshModels,
  onSaveSettings,
  onClearAllHistory,
  onClose,
}: SettingsPageProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearedNotice, setClearedNotice] = useState<string | null>(null);

  const safeModels = Array.isArray(models) ? models : [];
  const selectedModelInfo = safeModels.find((m) => m.id === settings.selectedModel);
  const supportsTemperature = selectedModelInfo ? selectedModelInfo.supportsTemperature : true;
  const maxTemp = selectedModelInfo?.maxTemperature ?? 2;
  const supportsMaxOutputTokens = selectedModelInfo
    ? selectedModelInfo.supportsMaxOutputTokens
    : true;
  const maxTokenCap = selectedModelInfo?.outputTokenLimit ?? 8192;
  const temperatureValue =
    typeof settings.temperature === 'number' && Number.isFinite(settings.temperature)
      ? settings.temperature
      : 0.7;
  const maxOutputTokensValue =
    typeof settings.maxOutputTokens === 'number' && Number.isFinite(settings.maxOutputTokens)
      ? settings.maxOutputTokens
      : 2048;

  const handleThemeChange = (theme: ThemeMode) => {
    void onSaveSettings({ theme });
  };

  const handleClearHistory = async () => {
    setClearing(true);
    setClearedNotice(null);
    try {
      await onClearAllHistory();
      setConfirmClear(false);
      setClearedNotice('Đã xóa toàn bộ lịch sử trò chuyện.');
      setTimeout(() => setClearedNotice(null), 3000);
    } catch {
      setConfirmClear(false);
      setClearedNotice('Không thể xóa lịch sử do chưa kết nối được tới Backend.');
      setTimeout(() => setClearedNotice(null), 3000);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-6 pb-10">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
              title="Quay lại trò chuyện"
            >
              <ArrowLeft className="h-4.5 w-4.5" />
            </button>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                Cài đặt MINA AI
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Tùy chỉnh model Gemini, tính cách AI, giao diện và quản lý dữ liệu
              </p>
            </div>
          </div>
        </div>

        {/* Trạng thái kết nối Gemini API */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4.5 w-4.5 text-indigo-500" />
              <span>Trạng thái kết nối Gemini API</span>
            </div>
            <button
              type="button"
              onClick={() => void onRefreshModels()}
              disabled={isRefreshingModels}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingModels ? 'animate-spin' : ''}`} />
              <span>Kiểm tra & Tải lại model</span>
            </button>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              {aiStatus?.connected ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Đã kết nối thành công
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <XCircle className="h-3.5 w-3.5" />
                  Chưa kết nối
                </span>
              )}
            </div>

            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {aiStatus?.message ?? 'Đang kiểm tra trạng thái kết nối tới Backend...'}
            </p>

            {aiStatus && (
              <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                <div className="flex items-center justify-between">
                  <span>Hạn mức bảo vệ Free Tier hôm nay (tại máy chủ nội bộ):</span>
                  <span className="font-mono font-semibold text-indigo-600 dark:text-sky-400">
                    {aiStatus.dailyRequestsUsed} / {aiStatus.dailyRequestCap} lượt
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Chọn Model Gemini */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Cpu className="h-4.5 w-4.5 text-sky-500" />
            <span>Lựa chọn Model Gemini (khả dụng thực tế)</span>
          </div>

          {safeModels.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-xs leading-relaxed text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Chưa lấy được danh sách model từ Gemini API. Hãy cấu hình{' '}
              <code className="font-mono font-semibold">GEMINI_API_KEY</code> hợp lệ trong{' '}
              <code className="font-mono font-semibold">backend/.env</code> rồi nhấn{' '}
              <strong>Kiểm tra & Tải lại model</strong>.
            </div>
          ) : (
            <div className="space-y-3">
              <select
                value={settings.selectedModel}
                onChange={(e) => void onSaveSettings({ selectedModel: e.target.value })}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {safeModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.displayName} ({m.id}) {m.freeTierFriendly ? '— Ưu tiên Free Tier' : ''}
                  </option>
                ))}
              </select>

              {selectedModelInfo && (
                <div className="rounded-xl bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    {selectedModelInfo.displayName}
                  </div>
                  {selectedModelInfo.description && (
                    <p className="mt-1 opacity-90">{selectedModelInfo.description}</p>
                  )}
                  <div className="mt-2 flex flex-wrap gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {selectedModelInfo.inputTokenLimit && (
                      <span>Input tối đa: {selectedModelInfo.inputTokenLimit.toLocaleString()} tokens</span>
                    )}
                    {selectedModelInfo.outputTokenLimit && (
                      <span>Output tối đa: {selectedModelInfo.outputTokenLimit.toLocaleString()} tokens</span>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11px] text-indigo-600 dark:text-sky-400">
                    {selectedModelInfo.freeTierNote}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* System Instruction */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Sparkles className="h-4.5 w-4.5 text-purple-500" />
            <span>System Instruction (Tính cách & Vai trò AI)</span>
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            {SYSTEM_INSTRUCTION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => void onSaveSettings({ systemInstruction: preset.value })}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500/60"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <textarea
            rows={4}
            value={settings.systemInstruction}
            onChange={(e) => void onSaveSettings({ systemInstruction: e.target.value })}
            placeholder="Nhập chỉ dẫn hệ thống để định hướng phong cách trả lời cho MINA AI..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-800 outline-none focus:border-indigo-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </section>

        {/* Tham số sinh câu trả lời */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Sliders className="h-4.5 w-4.5 text-teal-500" />
            <span>Tham số tạo câu trả lời</span>
          </div>

          <div className="space-y-5">
            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Temperature (Độ sáng tạo)
                </span>
                <span className="font-mono font-semibold text-indigo-600 dark:text-sky-400">
                  {supportsTemperature ? temperatureValue.toFixed(2) : 'Model không hỗ trợ'}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={maxTemp}
                step={0.05}
                disabled={!supportsTemperature}
                value={Math.min(temperatureValue, maxTemp)}
                onChange={(e) =>
                  void onSaveSettings({ temperature: parseFloat(e.target.value) })
                }
                className="w-full accent-indigo-500 disabled:opacity-40"
              />
              <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                <span>0.0 (Chính xác, ổn định)</span>
                <span>{maxTemp} (Sáng tạo, đa dạng)</span>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Giới hạn độ dài đầu ra (Max Output Tokens)
                </span>
                <span className="font-mono font-semibold text-indigo-600 dark:text-sky-400">
                  {supportsMaxOutputTokens
                    ? `${maxOutputTokensValue.toLocaleString()} tokens`
                    : 'Model không hỗ trợ'}
                </span>
              </div>
              <input
                type="range"
                min={256}
                max={Math.min(maxTokenCap, 16384)}
                step={256}
                disabled={!supportsMaxOutputTokens}
                value={Math.min(maxOutputTokensValue, Math.min(maxTokenCap, 16384))}
                onChange={(e) =>
                  void onSaveSettings({ maxOutputTokens: parseInt(e.target.value, 10) })
                }
                className="w-full accent-indigo-500 disabled:opacity-40"
              />
            </div>
          </div>
        </section>

        {/* Giao diện Sáng / Tối */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Giao diện hiển thị
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => handleThemeChange('light')}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition ${
                settings.theme === 'light'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-sky-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Sun className="h-4 w-4" />
              <span>Giao diện Sáng</span>
            </button>
            <button
              type="button"
              onClick={() => handleThemeChange('dark')}
              className={`flex items-center justify-center gap-2 rounded-xl border p-3 text-sm font-medium transition ${
                settings.theme === 'dark'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-sky-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Moon className="h-4 w-4" />
              <span>Giao diện Tối</span>
            </button>
          </div>
        </section>

        {/* Xóa toàn bộ lịch sử */}
        <section className="rounded-2xl border border-rose-200 bg-white p-5 shadow-xs dark:border-rose-900/50 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-rose-700 dark:text-rose-400">
                Xóa toàn bộ lịch sử trò chuyện
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Thao tác này sẽ xóa vĩnh viễn tất cả cuộc trò chuyện đã lưu trong cơ sở dữ liệu SQLite.
              </p>
            </div>

            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleClearHistory()}
                  className="rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                >
                  {clearing ? 'Đang xóa...' : 'Xác nhận xóa tất cả'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Hủy
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa toàn bộ lịch sử</span>
              </button>
            )}
          </div>
          {clearedNotice && (
            <p className="mt-2 text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {clearedNotice}
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
