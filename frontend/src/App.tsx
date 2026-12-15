import { useEffect, useRef, useState } from 'react';
import { Menu, Moon, Settings as SettingsIcon, Sun } from 'lucide-react';
import { AuroraLogo } from './components/AuroraLogo';
import { ChatInput } from './components/ChatInput';
import { ChatMessageItem } from './components/ChatMessageItem';
import { Sidebar } from './components/Sidebar';
import { WelcomeScreen } from './components/WelcomeScreen';
import { useAuroraChat } from './hooks/useAuroraChat';
import { SettingsPage } from './pages/SettingsPage';

export function App() {
  const {
    conversations,
    activeConversationId,
    messages,
    searchQuery,
    setSearchQuery,
    inputText,
    setInputText,
    isStreaming,
    streamingMessageId,
    settings,
    models,
    aiStatus,
    isRefreshingModels,
    isSettingsOpen,
    setIsSettingsOpen,
    refreshModelsAndStatus,
    selectConversation,
    startNewChat,
    sendMessage,
    stopGeneration,
    regenerateMessage,
    renameConversation,
    deleteConversation,
    clearAllHistory,
    rateMessage,
    saveSettings,
  } = useAuroraChat();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const safeConversations = Array.isArray(conversations) ? conversations : [];
  const safeMessages = Array.isArray(messages) ? messages : [];

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [safeMessages, isStreaming]);

  const activeConversation = safeConversations.find((c) => c.id === activeConversationId);
  const lastAssistantId = [...safeMessages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        conversations={safeConversations}
        activeConversationId={activeConversationId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSelectConversation={(id) => void selectConversation(id)}
        onNewChat={startNewChat}
        onRenameConversation={renameConversation}
        onDeleteConversation={deleteConversation}
        onOpenSettings={() => setIsSettingsOpen(true)}
        isSettingsOpen={isSettingsOpen}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
        isMobileOpen={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        aiStatus={aiStatus}
      />

      <main className="flex min-w-0 flex-1 flex-col bg-white dark:bg-slate-950">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200/80 bg-white/80 px-3 backdrop-blur-md sm:px-5 dark:border-slate-800 dark:bg-slate-950/80">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              aria-label="Mở danh sách trò chuyện"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 lg:hidden">
              <AuroraLogo size={24} />
              <span className="bg-gradient-to-r from-sky-500 via-indigo-500 to-purple-500 bg-clip-text text-sm font-bold text-transparent">
                MINA AI
              </span>
            </div>

            <div className="hidden min-w-0 items-center gap-2 lg:flex">
              <span className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                {isSettingsOpen
                  ? 'Cài đặt hệ thống'
                  : activeConversation?.title || 'Cuộc trò chuyện mới'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                void saveSettings({
                  theme: settings.theme === 'dark' ? 'light' : 'dark',
                })
              }
              className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              title={
                settings.theme === 'dark'
                  ? 'Chuyển sang giao diện Sáng'
                  : 'Chuyển sang giao diện Tối'
              }
            >
              {settings.theme === 'dark' ? (
                <Sun className="h-4.5 w-4.5" />
              ) : (
                <Moon className="h-4.5 w-4.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setIsSettingsOpen((v) => !v)}
              className={`rounded-xl p-2 transition ${
                isSettingsOpen
                  ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-sky-300'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
              title="Cài đặt MINA AI"
            >
              <SettingsIcon className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Nội dung chính: Trang Settings hoặc Khu vực Trò chuyện */}
        {isSettingsOpen ? (
          <div className="min-h-0 flex-1">
            <SettingsPage
              settings={settings}
              models={models}
              aiStatus={aiStatus}
              isRefreshingModels={isRefreshingModels}
              onRefreshModels={async () => {
                await refreshModelsAndStatus(true);
              }}
              onSaveSettings={saveSettings}
              onClearAllHistory={clearAllHistory}
              onClose={() => setIsSettingsOpen(false)}
            />
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {safeMessages.length === 0 ? (
                <WelcomeScreen
                  onSelectPrompt={(prompt) => void sendMessage(prompt)}
                  connected={Boolean(aiStatus?.connected)}
                  onOpenSettings={() => setIsSettingsOpen(true)}
                />
              ) : (
                <div className="mx-auto max-w-3xl space-y-2 py-6">
                  {safeMessages.map((msg) => (
                    <ChatMessageItem
                      key={msg.id}
                      message={msg}
                      isStreaming={isStreaming && msg.id === streamingMessageId}
                      isLastAssistant={msg.id === lastAssistantId}
                      canRegenerate={!isStreaming && Boolean(activeConversationId)}
                      onRegenerate={(id) => void regenerateMessage(id)}
                      onRate={(id, rating) => void rateMessage(id, rating)}
                    />
                  ))}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            <ChatInput
              value={inputText}
              onChange={setInputText}
              onSend={() => void sendMessage()}
              onStop={stopGeneration}
              isStreaming={isStreaming}
              aiStatus={aiStatus}
              activeModel={settings.selectedModel}
              onOpenSettings={() => setIsSettingsOpen(true)}
            />
          </>
        )}
      </main>
    </div>
  );
}

export default App;
