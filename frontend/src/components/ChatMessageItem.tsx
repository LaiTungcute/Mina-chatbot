import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  User,
} from 'lucide-react';
import type { ChatMessage, MessageRating } from '../types/chat';
import { AuroraLogo } from './AuroraLogo';
import { MarkdownRenderer } from './MarkdownRenderer';

interface ChatMessageItemProps {
  message: ChatMessage;
  isStreaming: boolean;
  isLastAssistant: boolean;
  canRegenerate: boolean;
  onRegenerate: (assistantMessageId: string) => void;
  onRate: (messageId: string, rating: MessageRating) => void;
}

export function ChatMessageItem({
  message,
  isStreaming,
  isLastAssistant,
  canRegenerate,
  onRegenerate,
  onRate,
}: ChatMessageItemProps) {
  const [copied, setCopied] = useState(false);
  const isUser = message.role === 'user';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Bỏ qua nếu clipboard không khả dụng
    }
  };

  if (isUser) {
    return (
      <div className="flex justify-end gap-3 px-2 py-2 sm:px-4">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap text-white shadow-xs sm:max-w-[75%] dark:bg-indigo-600/90">
          {message.content}
        </div>
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200">
          <User className="h-4 w-4" />
        </div>
      </div>
    );
  }

  const isThinking = isStreaming && !message.content && !message.error;

  return (
    <div className="group flex items-start gap-3 px-2 py-3 sm:px-4">
      <div className="mt-0.5 shrink-0">
        <AuroraLogo size={32} />
      </div>

      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
            MINA AI
          </span>
          {message.model && (
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              {message.model}
            </span>
          )}
        </div>

        {isThinking ? (
          <div className="inline-flex items-center gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 text-sm text-slate-500 shadow-xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <span className="flex gap-1">
              <span className="h-2 w-2 animate-bounce rounded-full bg-sky-400 [animation-delay:-0.3s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-indigo-400 [animation-delay:-0.15s]" />
              <span className="h-2 w-2 animate-bounce rounded-full bg-purple-400" />
            </span>
            <span>MINA AI đang suy nghĩ...</span>
          </div>
        ) : message.error ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-950/30 dark:text-rose-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <div className="space-y-1">
                <div className="font-semibold">Không thể nhận phản hồi từ Gemini API</div>
                <div className="text-xs leading-relaxed opacity-90">{message.error}</div>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-transparent">
            <MarkdownRenderer content={message.content} isStreaming={isStreaming} />
          </div>
        )}

        {/* Thanh hành động cho câu trả lời AI */}
        {!isStreaming && (message.content || message.error) && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {message.content && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                title="Sao chép toàn bộ câu trả lời"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">Đã sao chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép</span>
                  </>
                )}
              </button>
            )}

            {isLastAssistant && canRegenerate && (
              <button
                type="button"
                onClick={() => onRegenerate(message.id)}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                title="Tạo lại câu trả lời mới"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Tạo lại</span>
              </button>
            )}

            {message.content && (
              <div className="ml-1 flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    onRate(message.id, message.rating === 'up' ? null : 'up')
                  }
                  className={`rounded-lg p-1.5 transition ${
                    message.rating === 'up'
                      ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-400'
                      : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                  }`}
                  title="Câu trả lời hữu ích"
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onRate(message.id, message.rating === 'down' ? null : 'down')
                  }
                  className={`rounded-lg p-1.5 transition ${
                    message.rating === 'down'
                      ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-400'
                      : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                  }`}
                  title="Câu trả lời chưa tốt"
                >
                  <ThumbsDown className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
