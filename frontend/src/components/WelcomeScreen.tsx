import { BookOpen, Code2, FileSearch, Languages } from 'lucide-react';
import { AuroraLogo } from './AuroraLogo';

interface WelcomeScreenProps {
  onSelectPrompt: (prompt: string) => void;
  connected: boolean;
  onOpenSettings: () => void;
}

const SAMPLE_PROMPTS = [
  {
    icon: BookOpen,
    title: 'Giải thích kiến thức',
    description: 'Giải thích cơ chế hoạt động của React Virtual DOM theo cách dễ hiểu.',
    prompt: 'Hãy giải thích cơ chế hoạt động của React Virtual DOM theo cách dễ hiểu, kèm ví dụ minh họa ngắn gọn.',
    accent: 'text-sky-500 bg-sky-500/10',
  },
  {
    icon: Code2,
    title: 'Lập trình & Sửa lỗi',
    description: 'Viết hàm TypeScript debounce có kiểu dữ liệu chuẩn và giải thích cách dùng.',
    prompt: 'Hãy viết một hàm debounce bằng TypeScript có kiểu dữ liệu chặt chẽ, an toàn và giải thích cách sử dụng trong React.',
    accent: 'text-indigo-500 bg-indigo-500/10',
  },
  {
    icon: Languages,
    title: 'Viết nội dung & Dịch thuật',
    description: 'Viết email chuyên nghiệp bằng tiếng Anh và tiếng Việt xin gia hạn deadline.',
    prompt: 'Hãy viết giúp tôi một email lịch sự, chuyên nghiệp bằng tiếng Việt và bản dịch tiếng Anh để trao đổi với đối tác về việc điều chỉnh lịch bàn giao dự án.',
    accent: 'text-purple-500 bg-purple-500/10',
  },
  {
    icon: FileSearch,
    title: 'Phân tích & Lập kế hoạch',
    description: 'Lập lộ trình tự học Node.js + TypeScript trong 4 tuần cho người mới.',
    prompt: 'Hãy lập giúp tôi lộ trình tự học Node.js, Express và TypeScript trong 4 tuần, chia rõ mục tiêu từng tuần và dự án thực hành.',
    accent: 'text-teal-500 bg-teal-500/10',
  },
];

export function WelcomeScreen({
  onSelectPrompt,
  connected,
  onOpenSettings,
}: WelcomeScreenProps) {
  return (
    <div className="mx-auto flex h-full max-w-3xl flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex flex-col items-center text-center">
        <div className="mb-4 rounded-2xl bg-gradient-to-br from-sky-500/10 via-indigo-500/10 to-purple-500/10 p-3.5 ring-1 ring-indigo-500/20">
          <AuroraLogo size={46} />
        </div>
        <h1 className="bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-500 bg-clip-text text-3xl font-bold tracking-tight text-transparent sm:text-4xl">
          Xin chào, tôi là MINA AI
        </h1>
        <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
          Trợ lý AI sẵn sàng đồng hành cùng bạn trong học tập, lập trình, sáng tạo nội dung và phân tích thông tin.
        </p>

        {!connected && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              Chưa phát hiện kết nối Gemini API thực tế. Hãy kiểm tra file <code className="font-mono font-semibold">backend/.env</code>.
            </span>
            <button
              type="button"
              onClick={onOpenSettings}
              className="font-semibold underline underline-offset-2 hover:text-amber-950 dark:hover:text-white"
            >
              Xem trạng thái trong Cài đặt
            </button>
          </div>
        )}
      </div>

      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        {SAMPLE_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.title}
              type="button"
              onClick={() => onSelectPrompt(item.prompt)}
              className="group flex flex-col items-start rounded-2xl border border-slate-200/90 bg-white p-4 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-indigo-500/50"
            >
              <div className={`mb-2.5 rounded-xl p-2 ${item.accent}`}>
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="text-sm font-semibold text-slate-800 group-hover:text-indigo-600 dark:text-slate-100 dark:group-hover:text-sky-300">
                {item.title}
              </div>
              <div className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {item.description}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
