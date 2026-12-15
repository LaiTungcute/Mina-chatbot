import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Send, Square, Wifi, WifiOff } from 'lucide-react';
import type { ApiConnectionStatus } from '../types/chat';

interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  isStreaming: boolean;
  aiStatus: ApiConnectionStatus | null;
  activeModel: string;
  onOpenSettings: () => void;
}

export function ChatInput({
  value,
  onChange,
  onSend,
  onStop,
  isStreaming,
  aiStatus,
  activeModel,
  onOpenSettings,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 190)}px`;
  }, [value]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && value.trim()) {
        onSend();
      }
    }
  };

  const canSend = Boolean(value.trim()) && !isStreaming;

  return (
    <div className="border-t border-slate-200/80 bg-white/85 px-3 pt-2.5 pb-3 backdrop-blur-md sm:px-6 dark:border-slate-800 dark:bg-slate-950/85">
      <div className="mx-auto max-w-3xl">
        <div className="relative flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 shadow-xs transition focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-slate-700/80 dark:bg-slate-900 dark:focus-within:border-indigo-500 dark:focus-within:bg-slate-900">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Nhập câu hỏi hoặc yêu cầu cho MINA AI... (Enter để gửi, Shift + Enter xuống dòng)"
            className="max-h-[190px] min-h-[26px] flex-1 resize-none bg-transparent py-1 text-[15px] leading-relaxed text-slate-800 placeholder-slate-400 outline-none dark:text-slate-100 dark:placeholder-slate-500"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={onStop}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-white shadow-xs transition hover:bg-rose-600"
              title="Dừng tạo câu trả lời"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              <span className="hidden sm:inline">Dừng</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSend}
              disabled={!canSend}
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                canSend
                  ? 'bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-500 text-white shadow-xs hover:opacity-95'
                  : 'cursor-not-allowed bg-slate-200 text-slate-400 dark:bg-slate-800 dark:text-slate-600'
              }`}
              title="Gửi tin nhắn (Enter)"
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Thanh trạng thái kết nối AI & model */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 transition hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Nhấn để mở Cài đặt"
          >
            {aiStatus?.connected ? (
              <>
                <Wifi className="h-3.5 w-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">
                  Gemini API sẵn sàng
                </span>
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-500" />
                <span className="text-amber-600 dark:text-amber-400">
                  {aiStatus?.keyConfigured ? 'Lỗi kết nối API' : 'Chưa cấu hình API Key'}
                </span>
              </>
            )}
            <span className="text-slate-300 dark:text-slate-700">•</span>
            <span className="font-mono text-slate-600 dark:text-slate-300">
              {activeModel || 'Chưa chọn model'}
            </span>
          </button>

          <span className="text-slate-400 dark:text-slate-500">
            MINA AI có thể mắc sai sót — hãy kiểm chứng thông tin quan trọng.
          </span>
        </div>
      </div>
    </div>
  );
}
