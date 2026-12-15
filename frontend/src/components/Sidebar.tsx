import { useState } from 'react';
import {
  Check,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { ApiConnectionStatus, Conversation } from '../types/chat';
import { AuroraLogo } from './AuroraLogo';

interface SidebarProps {
  conversations: Conversation[];
  activeConversationId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onRenameConversation: (id: string, title: string) => Promise<void>;
  onDeleteConversation: (id: string) => Promise<void>;
  onOpenSettings: () => void;
  isSettingsOpen: boolean;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  aiStatus: ApiConnectionStatus | null;
}

export function Sidebar({
  conversations,
  activeConversationId,
  searchQuery,
  onSearchChange,
  onSelectConversation,
  onNewChat,
  onRenameConversation,
  onDeleteConversation,
  onOpenSettings,
  isSettingsOpen,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  aiStatus,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const safeConversations = Array.isArray(conversations) ? conversations : [];

  const startRename = (conv: Conversation) => {
    setEditingId(conv.id);
    setEditingTitle(conv.title);
    setConfirmDeleteId(null);
  };

  const commitRename = async (id: string) => {
    const trimmed = editingTitle.trim();
    try {
      if (trimmed) {
        await onRenameConversation(id, trimmed);
      }
    } catch {
      // Giữ UI ổn định nếu Backend chưa sẵn sàng
    } finally {
      setEditingId(null);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-50/95 text-slate-800 dark:bg-slate-900/95 dark:text-slate-100">
      {/* Phần đầu: Logo và nút thu gọn */}
      <div className="flex items-center justify-between px-3 py-3.5">
        {!isCollapsed && (
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 text-left transition hover:bg-slate-200/60 dark:hover:bg-slate-800/70"
          >
            <AuroraLogo size={30} />
            <div>
              <div className="bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-500 bg-clip-text text-base font-bold tracking-tight text-transparent">
                MINA AI
              </div>
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Trợ lý thông minh
              </div>
            </div>
          </button>
        )}

        <button
          type="button"
          onClick={onToggleCollapse}
          className="hidden rounded-xl p-2 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 lg:inline-flex dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          title={isCollapsed ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
        >
          {isCollapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-200/70 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
          aria-label="Đóng thanh bên"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Nút New Chat */}
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className={`flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200/80 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 shadow-xs transition hover:border-indigo-300 hover:bg-indigo-50/60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:border-indigo-500/60 dark:hover:bg-slate-700/80 ${
            isCollapsed ? 'px-0' : ''
          }`}
          title="Cuộc trò chuyện mới"
        >
          <Plus className="h-4 w-4 text-indigo-500" />
          {!isCollapsed && <span>Cuộc trò chuyện mới</span>}
        </button>
      </div>

      {/* Ô tìm kiếm lịch sử */}
      {!isCollapsed && (
        <div className="px-3 pb-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Tìm kiếm lịch sử..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pr-8 pl-9 text-sm text-slate-800 placeholder-slate-400 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-100 dark:placeholder-slate-500 dark:focus:border-indigo-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                title="Xóa từ khóa tìm kiếm"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Danh sách cuộc trò chuyện gần đây */}
      <div className="flex-1 overflow-y-auto px-2 pb-2">
        {!isCollapsed && (
          <div className="px-2 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
            Gần đây
          </div>
        )}

        {safeConversations.length === 0 ? (
          !isCollapsed && (
            <div className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
              {searchQuery
                ? 'Không tìm thấy cuộc trò chuyện phù hợp.'
                : 'Chưa có cuộc trò chuyện nào. Hãy bắt đầu ngay!'}
            </div>
          )
        ) : (
          <ul className="space-y-1">
            {safeConversations.map((conv) => {
              const isActive = conv.id === activeConversationId && !isSettingsOpen;
              const isEditing = editingId === conv.id;
              const isConfirmDelete = confirmDeleteId === conv.id;

              return (
                <li key={conv.id}>
                  <div
                    className={`group flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition ${
                      isActive
                        ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-sky-300'
                        : 'text-slate-700 hover:bg-slate-200/60 dark:text-slate-300 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!isEditing) {
                          onSelectConversation(conv.id);
                          onCloseMobile();
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      title={conv.title}
                    >
                      <MessageSquare className="h-4 w-4 shrink-0 opacity-75" />
                      {!isCollapsed && (
                        isEditing ? (
                          <input
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                void commitRename(conv.id);
                              } else if (e.key === 'Escape') {
                                setEditingId(null);
                              }
                            }}
                            onClick={(e) => e.stopPropagation()}
                            autoFocus
                            className="w-full rounded-md border border-indigo-400 bg-white px-2 py-0.5 text-xs text-slate-900 outline-none dark:bg-slate-800 dark:text-slate-100"
                          />
                        ) : (
                          <span className="truncate">{conv.title}</span>
                        )
                      )}
                    </button>

                    {!isCollapsed && (
                      <div className="flex shrink-0 items-center gap-0.5">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => void commitRename(conv.id)}
                              className="rounded-md p-1 text-emerald-600 hover:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-900/40"
                              title="Lưu tên mới"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                              title="Hủy"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : isConfirmDelete ? (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await onDeleteConversation(conv.id);
                                } catch {
                                  // Giữ UI ổn định nếu Backend chưa sẵn sàng
                                } finally {
                                  setConfirmDeleteId(null);
                                }
                              }}
                              className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[11px] font-medium text-white hover:bg-rose-600"
                              title="Xác nhận xóa"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                              title="Hủy xóa"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <div className="flex items-center gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startRename(conv);
                              }}
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                              title="Đổi tên cuộc trò chuyện"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setConfirmDeleteId(conv.id);
                              }}
                              className="rounded-md p-1 text-slate-400 hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-900/40 dark:hover:text-rose-400"
                              title="Xóa cuộc trò chuyện"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Khu vực Settings & trạng thái kết nối */}
      <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => {
            onOpenSettings();
            onCloseMobile();
          }}
          className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-sm font-medium transition ${
            isSettingsOpen
              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-sky-300'
              : 'text-slate-700 hover:bg-slate-200/70 dark:text-slate-200 dark:hover:bg-slate-800'
          } ${isCollapsed ? 'justify-center px-0' : ''}`}
          title="Cài đặt MINA AI"
        >
          <Settings className="h-4.5 w-4.5 shrink-0" />
          {!isCollapsed && (
            <div className="flex flex-1 items-center justify-between">
              <span>Cài đặt</span>
              <span
                className={`inline-flex h-2 w-2 rounded-full ${
                  aiStatus?.connected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
                title={aiStatus?.connected ? 'Gemini API đã kết nối' : 'Chưa kết nối Gemini API'}
              />
            </div>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Sidebar Desktop */}
      <aside
        className={`hidden shrink-0 border-r border-slate-200/80 transition-all duration-200 lg:block dark:border-slate-800 ${
          isCollapsed ? 'w-[68px]' : 'w-[280px]'
        }`}
      >
        {sidebarContent}
      </aside>

      {/* Sidebar Mobile Drawer */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[285px] max-w-[85vw] border-r border-slate-200 shadow-xl dark:border-slate-800">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
