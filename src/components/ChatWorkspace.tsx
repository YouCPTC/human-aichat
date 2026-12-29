import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowUp,
  Bold,
  Check,
  ChevronDown,
  ChevronUp,
  Code,
  Code2,
  Copy,
  Eye,
  EyeOff,
  FileCode,
  Heading2,
  Italic,
  KeyRound,
  List,
  MessageSquareQuote,
  Paperclip,
  Quote,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Type,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {
  AiComposeMode,
  ChatMessage,
  ConnectionStatus,
  LocalIdentity,
  SavedEndpoint,
  UserChatParams,
  ViewRole,
} from '../types';
import {maskApiToken} from '../services/crypto';
import {FileTransferCard} from './FileTransferCard';
import {MarkdownMessage} from './MarkdownMessage';
import {MODEL_PRESET_LABELS, VERBOSITY_LABELS} from './ChatParamsPopover';

interface ChatWorkspaceProps {
  identity: LocalIdentity | null;
  activePeerId: string | null;
  status: ConnectionStatus;
  friendlyError: string | null;
  firewallWarning: string | null;
  viewRole: ViewRole;
  messages: ChatMessage[];
  savedEndpoints: SavedEndpoint[];
  activeEndpoint: SavedEndpoint | null;
  confirmRegenPending: boolean;
  userParams: UserChatParams;
  remoteChatParams: UserChatParams | null;
  remoteParamsPulseKey: number;
  remotePlaceholder: string;
  lastSentPlaceholder: string;
  onSendText: (content: string, caption?: string) => void;
  onSendFootnote: (content: string) => void;
  onSendPlaceholder: (placeholderText: string) => void;
  onSendFile: (file: File) => void;
  onTogglePauseFile: (fileId: string) => void;
  onOpenUserParams: () => void;
  onOpenEndpointManager: () => void;
  onSelectEndpoint: (apiKey: string) => void;
  onCopyMyToken: () => void;
  onRegenerateMyToken: () => void;
  peerInputValue: string;
  onPeerInputChange: (val: string) => void;
  onQuickConnect: (liveValue?: string) => void;
}

const FOOTNOTE_PRESETS = [
  '已启用深度思考 · 耗时 1.6s',
  '已结合上文语境生成回答',
  '正在检索本地参考资料…',
  '回答仅供参考，可继续追问细节',
];

const PLACEHOLDER_PRESETS = [
  '继续追问细节，或贴一段代码让我分析…',
  '试试让我帮你写一段完整示例…',
  '有什么想聊的？直接发给我，或上传一个文件…',
  '输入你的问题，Enter 即可发送…',
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  identity,
  activePeerId,
  status,
  friendlyError,
  firewallWarning,
  viewRole,
  messages,
  savedEndpoints,
  activeEndpoint,
  confirmRegenPending,
  userParams,
  remoteChatParams,
  remoteParamsPulseKey,
  remotePlaceholder,
  lastSentPlaceholder,
  onSendText,
  onSendFootnote,
  onSendPlaceholder,
  onSendFile,
  onTogglePauseFile,
  onOpenUserParams,
  onOpenEndpointManager,
  onSelectEndpoint,
  onCopyMyToken,
  onRegenerateMyToken,
  peerInputValue,
  onPeerInputChange,
  onQuickConnect,
}) => {
  const [draft, setDraft] = useState('');
  const [captionDraft, setCaptionDraft] = useState('');
  const [aiMode, setAiMode] = useState<AiComposeMode>('reply');
  const [aiPreview, setAiPreview] = useState(false);
  const [spotlightOpen, setSpotlightOpen] = useState(true);
  const [revealToken, setRevealToken] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [tokenCopied, setTokenCopied] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isComposing, setIsComposing] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const welcomeKeyInputRef = useRef<HTMLInputElement | null>(null);

  const isAiView = viewRole === 'ai';
  const isConnected = status === 'connected';

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({top: el.scrollHeight, behavior: 'smooth'});
  }, [messages.length, activePeerId]);

  // Gently auto-resize textarea without disrupting IME composition or mid-string cursor editing
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || isComposing) return;
    const minH = isAiView && aiMode === 'reply' ? 76 : 38;
    const maxH = isAiView && aiMode === 'reply' ? 200 : 136;
    const prevScrollTop = el.scrollTop;
    const atEnd = el.selectionStart === el.value.length && el.selectionEnd === el.value.length;
    el.style.height = `${minH}px`;
    const nextH = Math.max(minH, Math.min(el.scrollHeight, maxH));
    el.style.height = `${nextH}px`;
    el.style.overflowY = 'auto';
    if (el.scrollHeight > maxH) {
      el.scrollTop = atEnd ? el.scrollHeight : prevScrollTop;
    }
  }, [draft, isAiView, aiMode, isComposing]);

  // Latest incoming text message from peer (for AI View spotlight)
  const latestIncomingPrompt = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.direction === 'in' && m.kind === 'text') {
        return m;
      }
    }
    return null;
  }, [messages]);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      window.setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      // ignore
    }
  };

  const handleCopyMyKeyInline = () => {
    onCopyMyToken();
    setTokenCopied(true);
    window.setTimeout(() => setTokenCopied(false), 1800);
  };

  const handleDispatch = () => {
    const trimmed = draft.trim();
    if (!isConnected) return;

    if (isAiView) {
      if (aiMode === 'footnote') {
        if (!trimmed) return;
        onSendFootnote(trimmed);
        setDraft('');
        return;
      }
      if (aiMode === 'placeholder') {
        onSendPlaceholder(trimmed);
        setDraft('');
        return;
      }
      if (!trimmed) return;
      onSendText(trimmed, captionDraft.trim() || undefined);
      setDraft('');
      setCaptionDraft('');
      setAiPreview(false);
      return;
    }

    if (!trimmed) return;
    onSendText(trimmed);
    setDraft('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (isAiView && aiMode === 'reply') {
      // AI Reply Studio: Cmd/Ctrl + Enter sends, Enter inserts clean newline for Markdown writing
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        handleDispatch();
      }
      return;
    }

    // User view or AI single-line modes: Enter sends, Shift+Enter newline
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      handleDispatch();
    }
  };

  const insertMarkdown = (before: string, after = '', placeholder = '') => {
    const el = textareaRef.current;
    if (!el) {
      setDraft((prev) => `${prev}${before}${placeholder}${after}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = draft.slice(start, end) || placeholder;
    const next = `${draft.slice(0, start)}${before}${selected}${after}${draft.slice(end)}`;
    setDraft(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const cursorStart = start + before.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    });
  };

  const handleQuoteLatest = () => {
    if (!latestIncomingPrompt) return;
    const excerpt = latestIncomingPrompt.content.split('\n')[0].slice(0, 80);
    setAiMode('reply');
    setAiPreview(false);
    setDraft((prev) => `> ${excerpt}\n\n${prev}`);
    textareaRef.current?.focus();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSendFile(file);
    }
    e.target.value = '';
  };

  const effectiveUserPlaceholder =
    remotePlaceholder.trim() || (isConnected ? '输入消息，支持 Markdown 格式…' : '连接对方密钥后即可开始对话…');

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#111110]">
      {/* AI View Top Context Bar: Live Remote Parameters + Latest Prompt Spotlight */}
      <AnimatePresence initial={false}>
        {isAiView && (
          <motion.div
            initial={{opacity: 0, height: 0}}
            animate={{opacity: 1, height: 'auto'}}
            exit={{opacity: 0, height: 0}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            className="shrink-0 overflow-hidden border-b border-[#FFF5E1]/8 bg-[#161513]"
          >
            <div className="mx-auto max-w-3xl px-4 py-2.5 sm:px-6">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-[#FFD580]">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>AI 端回复控制台</span>
                  {remoteChatParams && (
                    <motion.span
                      key={remoteParamsPulseKey}
                      initial={{opacity: 0.4, scale: 0.96}}
                      animate={{opacity: 1, scale: 1}}
                      transition={{duration: 0.3}}
                      className="text-[#A6A095]"
                    >
                      · 对方参数已同步
                    </motion.span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSpotlightOpen((v) => !v)}
                  className="flex min-h-[30px] items-center gap-1 rounded-lg px-2 text-xs text-[#A6A095] hover:bg-white/5 hover:text-[#F5F2EC]"
                >
                  <span>{spotlightOpen ? '收起' : '展开'}</span>
                  {spotlightOpen ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              <AnimatePresence initial={false}>
                {spotlightOpen && (
                  <motion.div
                    initial={{opacity: 0, y: -6}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -6}}
                    transition={{duration: 0.18}}
                    className="m3-scroll mt-2.5 grid max-h-[30dvh] grid-cols-1 gap-2.5 overflow-y-auto overscroll-contain touch-pan-y sm:grid-cols-2"
                  >
                    {/* Remote User AI Parameters Panel */}
                    <motion.div
                      key={`params-${remoteParamsPulseKey}`}
                      initial={{borderColor: 'rgba(255, 213, 128, 0.48)'}}
                      animate={{borderColor: 'rgba(255, 245, 225, 0.08)'}}
                      transition={{duration: 0.9}}
                      className="h-full rounded-2xl border bg-[#1D1C19] p-3"
                    >
                      <div className="flex items-center justify-between text-[11px] text-[#A6A095]">
                        <span>对方当前对话参数</span>
                        {remoteChatParams && (
                          <span className="font-mono text-[#FFD580] tabular-nums">
                            T={remoteChatParams.temperature.toFixed(1)}
                          </span>
                        )}
                      </div>
                      {remoteChatParams ? (
                        <div className="mt-1.5 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#F5F2EC]">
                            <span>{MODEL_PRESET_LABELS[remoteChatParams.modelPreset].name}</span>
                            <span className="text-[#736E66]">·</span>
                            <span>篇幅{VERBOSITY_LABELS[remoteChatParams.verbosity]}</span>
                            {remoteChatParams.deepThink && (
                              <>
                                <span className="text-[#736E66]">·</span>
                                <span className="text-[#FFD580]">深度思考</span>
                              </>
                            )}
                            {remoteChatParams.preferCode && (
                              <>
                                <span className="text-[#736E66]">·</span>
                                <span className="text-[#FFD580]">偏好代码</span>
                              </>
                            )}
                          </div>
                          {remoteChatParams.systemPrompt.trim() && (
                            <p className="line-clamp-2 text-[11.5px] leading-relaxed text-[#A6A095]">
                              提示词：{remoteChatParams.systemPrompt}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-xs text-[#736E66]">
                          对方在用户端调整风格、创意度或系统提示词后将实时显示于此
                        </p>
                      )}
                    </motion.div>

                    {/* Latest Incoming Prompt Spotlight */}
                    <div className="flex h-full flex-col justify-between rounded-2xl border border-[#FFF5E1]/8 bg-[#1D1C19] p-3">
                      <div className="flex items-center justify-between text-[11px] text-[#A6A095]">
                        <span>最新来信焦点</span>
                        {latestIncomingPrompt && (
                          <button
                            type="button"
                            onClick={handleQuoteLatest}
                            className="flex items-center gap-1 text-[#FFD580] hover:underline"
                          >
                            <MessageSquareQuote className="h-3 w-3" />
                            <span>引用</span>
                          </button>
                        )}
                      </div>
                      {latestIncomingPrompt ? (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#F5F2EC]">
                          {latestIncomingPrompt.content}
                        </p>
                      ) : (
                        <p className="mt-1.5 text-xs text-[#736E66]">等待对方发来第一条消息…</p>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Friendly error or optional Dev firewall banner */}
      <AnimatePresence>
        {(friendlyError || firewallWarning) && (
          <motion.div
            initial={{opacity: 0, y: -8}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -8}}
            className="shrink-0 border-b border-[#FFD580]/15 bg-[#241E14] px-4 py-2.5 text-center text-xs text-[#FFD580]"
          >
            {friendlyError || firewallWarning}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Message Stream (Centered AI Reading Column) */}
      <div
        ref={scrollRef}
        className="m3-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-4 py-6 sm:px-6"
      >
        <div className="mx-auto max-w-3xl">
          {messages.length === 0 ? (
            /* AI Studio Welcome / Zero-State */
            <motion.div
              initial={{opacity: 0, y: 14}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.35, ease: [0.16, 1, 0.3, 1]}}
              className="mx-auto flex max-w-lg flex-col items-center py-8 text-center sm:py-14"
            >
              <motion.div
                initial={{scale: 0.88, opacity: 0}}
                animate={{scale: 1, opacity: 1}}
                transition={{duration: 0.32, delay: 0.05, ease: [0.16, 1, 0.3, 1]}}
                className="flex h-14 w-14 items-center justify-center rounded-3xl border border-[#FFD580]/30 bg-[#2C2415]"
              >
                <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none">
                  <rect
                    x="3"
                    y="4"
                    width="18"
                    height="16"
                    rx="5"
                    stroke="#FFD580"
                    strokeWidth="1.8"
                  />
                  <circle cx="9.2" cy="12" r="2" fill="#FFD580" />
                  <circle cx="14.8" cy="12" r="2" fill="#FFD580" />
                  <path
                    d="M11.2 12H12.8"
                    stroke="#FFD580"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </motion.div>

              <h2 className="mt-5 text-2xl font-semibold tracking-tight text-[#F5F2EC]">
                {isAiView
                  ? activePeerId
                    ? isConnected
                      ? '准备就绪，开始你的 AI 端回复'
                      : '正在接入对方连接…'
                    : 'AI 端已待命，等待对话接入'
                  : activePeerId
                  ? isConnected
                    ? activeEndpoint
                      ? `已连接「${activeEndpoint.label}」`
                      : '连接已就绪，开始对话吧'
                    : activeEndpoint
                    ? `正在呼叫「${activeEndpoint.label}」…`
                    : '正在呼叫 AI 端…'
                  : '填入 AI 密钥，开启直连对话'}
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[#A6A095]">
                {isAiView
                  ? activePeerId && isConnected
                    ? '支持 Markdown 实时预览、发送系统小字以及动态更新对方输入框灰字。'
                    : '你的 AI 端密钥长期保持不变。只需将其交给对话端，对方填入后即可直接连通，本机无需回填对方密钥。'
                  : activePeerId && isConnected
                  ? '发送文字、代码块或任意文件，也可点击下方参数按钮实时调整对话风格。'
                  : '只需在对话端填入 AI 端的固定密钥即可自动保存复用，后续随时一键切换连接。'}
              </p>

              {/* AI View: Permanent Fixed API Key Standby Card */}
              {isAiView && identity && (
                <div className="mt-7 w-full rounded-3xl border border-[#FFD580]/20 bg-[#191816] p-4 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#FFD580]">
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>本机固定 AI 密钥</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#2C2415] px-2 py-0.5 text-[10px] text-[#FFD580]">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4ADE80]" />
                        监听中
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setRevealToken((v) => !v)}
                        aria-label={revealToken ? '隐藏密钥' : '显示完整密钥'}
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC]"
                      >
                        {revealToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={onRegenerateMyToken}
                        title={confirmRegenPending ? '再次点击确认重置密钥' : '重新生成密钥'}
                        aria-label="重新生成密钥"
                        className={`flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] transition-colors ${
                          confirmRegenPending
                            ? 'bg-[#F87171]/15 text-[#F87171]'
                            : 'text-[#A6A095] hover:bg-white/6 hover:text-[#FFD580]'
                        }`}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {confirmRegenPending && <span>确认重置</span>}
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2 rounded-2xl bg-[#121110] px-3.5 py-2.5">
                    <span className="min-w-0 flex-1 select-all truncate font-mono text-xs text-[#F5F2EC] sm:text-sm">
                      {revealToken ? identity.shortId : maskApiToken(identity.shortId)}
                    </span>
                    <motion.button
                      type="button"
                      whileTap={{scale: 0.94}}
                      onClick={handleCopyMyKeyInline}
                      className="flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#FFD580] px-3.5 py-1.5 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0] whitespace-nowrap shrink-0"
                    >
                      {tokenCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{tokenCopied ? '已复制' : '复制给对话端'}</span>
                    </motion.button>
                  </div>
                </div>
              )}

              {/* User / Chat View: Saved AI Endpoints + Direct One-Way Connect Card */}
              {!isAiView && (
                <div className="mt-7 w-full space-y-3 rounded-3xl border border-[#FFF5E1]/10 bg-[#191816] p-4 text-left">
                  {savedEndpoints.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-[#A6A095]">
                          <Sparkles className="h-3.5 w-3.5 text-[#FFD580]" />
                          <span>已保存的 AI 密钥</span>
                        </span>
                        <button
                          type="button"
                          onClick={onOpenEndpointManager}
                          className="text-xs font-medium text-[#FFD580] hover:underline"
                        >
                          管理全部
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {savedEndpoints.slice(0, 4).map((ep) => {
                          const selected = activePeerId === ep.apiKey;
                          return (
                            <button
                              key={ep.apiKey}
                              type="button"
                              onClick={() => onSelectEndpoint(ep.apiKey)}
                              className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                                selected
                                  ? 'border-[#FFD580]/45 bg-[#2C2415]'
                                  : 'border-[#FFF5E1]/8 bg-[#141312] hover:border-[#FFD580]/30'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-[#F5F2EC]">
                                  {ep.label}
                                </div>
                                <div className="truncate font-mono text-[11px] text-[#A6A095]">
                                  {maskApiToken(ep.apiKey)}
                                </div>
                              </div>
                              <span className="shrink-0 rounded-lg bg-[#FFD580]/15 px-2 py-0.5 text-[11px] font-medium text-[#FFD580]">
                                {selected && isConnected ? '已连' : '连接'}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const liveVal = welcomeKeyInputRef.current?.value ?? peerInputValue;
                      onQuickConnect(liveVal);
                    }}
                    className="flex gap-2"
                  >
                    <input
                      ref={welcomeKeyInputRef}
                      type="text"
                      value={peerInputValue}
                      onChange={(e) => onPeerInputChange(e.target.value)}
                      onInput={(e) => onPeerInputChange(e.currentTarget.value)}
                      placeholder="粘贴 AI 端的固定密钥 (dl-live-...)"
                      className="min-h-[44px] min-w-0 flex-1 rounded-2xl border border-[#FFF5E1]/10 bg-[#121110] px-3.5 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/55 focus:outline-none sm:text-sm"
                    />
                    <motion.button
                      type="submit"
                      whileTap={{scale: 0.96}}
                      className="min-h-[44px] rounded-2xl bg-[#FFD580] px-5 text-sm font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0] whitespace-nowrap shrink-0"
                    >
                      连接
                    </motion.button>
                  </form>
                </div>
              )}
            </motion.div>
          ) : (
            /* AI-Style Message Stream */
            <div className="space-y-6 pb-4">
              {messages.map((msg) => {
                // System notices & AI-emitted standalone small-text footnotes
                if (msg.direction === 'system' || msg.kind === 'footnote') {
                  return (
                    <motion.div
                      key={msg.id}
                      initial={{opacity: 0, y: 6}}
                      animate={{opacity: 1, y: 0}}
                      transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
                      className="flex items-center justify-center gap-2 py-1 text-center text-xs text-[#8E887E]"
                    >
                      <span className="h-px w-6 bg-[#FFF5E1]/8" />
                      <span>{msg.content}</span>
                      <span className="h-px w-6 bg-[#FFF5E1]/8" />
                    </motion.div>
                  );
                }

                // Role perspective:
                // In User View: incoming = AI editorial response, outgoing = compact prompt card
                // In AI View: outgoing = AI editorial response, incoming = compact prompt card
                const renderAsAiResponse = isAiView
                  ? msg.direction === 'out'
                  : msg.direction === 'in';

                if (!renderAsAiResponse) {
                  // Compact User Prompt Card
                  return (
                    <motion.div
                      key={msg.id}
                      initial={{opacity: 0, y: 12, scale: 0.985}}
                      animate={{opacity: 1, y: 0, scale: 1}}
                      transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
                      className="flex flex-col items-end"
                    >
                      <div className="max-w-[88%] rounded-3xl rounded-tr-lg border border-[#FFF5E1]/10 bg-[#23221F] px-4 py-3 text-[#F5F2EC] sm:max-w-[78%]">
                        {msg.kind === 'file' && msg.file ? (
                          <FileTransferCard
                            file={msg.file}
                            direction={msg.direction}
                            onTogglePause={onTogglePauseFile}
                          />
                        ) : (
                          <MarkdownMessage content={msg.content} />
                        )}
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 px-1 text-[11px] text-[#736E66] tabular-nums">
                        {isAiView && msg.paramsSnapshot && (
                          <span className="text-[#A6A095]">
                            {MODEL_PRESET_LABELS[msg.paramsSnapshot.modelPreset].name} · T=
                            {msg.paramsSnapshot.temperature.toFixed(1)}
                          </span>
                        )}
                        <span>{formatTime(msg.createdAt)}</span>
                      </div>
                    </motion.div>
                  );
                }

                // Full-width Editorial AI Response Row
                return (
                  <motion.div
                    key={msg.id}
                    initial={{opacity: 0, y: 12}}
                    animate={{opacity: 1, y: 0}}
                    transition={{duration: 0.26, ease: [0.16, 1, 0.3, 1]}}
                    className="group flex items-start gap-3.5"
                  >
                    <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#FFD580]/25 bg-[#2C2415] text-[#FFD580]">
                      <Sparkles className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      {msg.kind === 'file' && msg.file ? (
                        <FileTransferCard
                          file={msg.file}
                          direction={msg.direction}
                          onTogglePause={onTogglePauseFile}
                        />
                      ) : (
                        <MarkdownMessage content={msg.content} />
                      )}

                      {/* Optional AI-attached small footer caption right below the message */}
                      {msg.caption && (
                        <p className="mt-2 text-xs leading-relaxed text-[#8E887E]">
                          {msg.caption}
                        </p>
                      )}

                      <div className="mt-2 flex items-center gap-3 text-[11px] text-[#736E66] tabular-nums">
                        <span>{formatTime(msg.createdAt)}</span>
                        {msg.kind === 'text' && (
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg.id, msg.content)}
                            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[#8E887E] transition-colors hover:bg-white/5 hover:text-[#FFD580]"
                          >
                            {copiedMsgId === msg.id ? (
                              <>
                                <Check className="h-3 w-3 text-[#FFD580]" />
                                <span className="text-[#FFD580]">已复制</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>复制</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Floating Composer Area */}
      <div className="shrink-0 bg-gradient-to-t from-[#111110] via-[#111110] to-transparent px-3 pt-2 pb-safe sm:px-6 sm:pb-4">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileSelected}
        />

        <div className="mx-auto max-w-3xl rounded-3xl border border-[#FFF5E1]/10 bg-[#191816] p-2.5 shadow-xl transition-colors focus-within:border-[#FFD580]/45">
          {/* AI View Extra Controls: Send Payload Type Selector + Markdown Toolbar */}
          {isAiView && (
            <div className="mb-2 space-y-2 border-b border-[#FFF5E1]/8 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                {/* Send Mode Selector: Normal Reply / System Footnote / Remote Input Placeholder */}
                <div className="flex items-center gap-1 rounded-xl bg-[#23221F] p-0.5">
                  {(
                    [
                      {id: 'reply', label: '回复内容'},
                      {id: 'footnote', label: '系统小字'},
                      {id: 'placeholder', label: '输入框灰字'},
                    ] as Array<{id: AiComposeMode; label: string}>
                  ).map((mode) => {
                    const active = aiMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => {
                          setAiMode(mode.id);
                          setAiPreview(false);
                        }}
                        className={`relative min-h-[30px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                          active ? 'text-[#1C1504]' : 'text-[#A6A095] hover:text-[#F5F2EC]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="ai-compose-pill"
                            transition={{type: 'spring', stiffness: 460, damping: 34}}
                            className="absolute inset-0 rounded-lg bg-[#FFD580]"
                          />
                        )}
                        <span className="relative z-10">{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Edit / Preview toggle for Markdown replies */}
                {aiMode === 'reply' && (
                  <div className="flex items-center gap-1 rounded-xl bg-[#23221F] p-0.5">
                    <button
                      type="button"
                      onClick={() => setAiPreview(false)}
                      className={`min-h-[28px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        !aiPreview
                          ? 'bg-[#33302B] text-[#F5F2EC]'
                          : 'text-[#A6A095] hover:text-[#F5F2EC]'
                      }`}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiPreview(true)}
                      className={`min-h-[28px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                        aiPreview
                          ? 'bg-[#33302B] text-[#FFD580]'
                          : 'text-[#A6A095] hover:text-[#F5F2EC]'
                      }`}
                    >
                      预览
                    </button>
                  </div>
                )}
              </div>

              {/* Markdown Formatting Bar (Reply Mode) OR Quick Presets (Footnote / Placeholder Mode) */}
              {aiMode === 'reply' && !aiPreview && (
                <div className="m3-scroll flex items-center gap-0.5 overflow-x-auto px-1">
                  {[
                    {icon: Heading2, label: '标题', action: () => insertMarkdown('## ', '', '小节标题')},
                    {icon: Bold, label: '粗体', action: () => insertMarkdown('**', '**', '重点内容')},
                    {icon: Italic, label: '斜体', action: () => insertMarkdown('*', '*', '补充说明')},
                    {icon: Code, label: '行内代码', action: () => insertMarkdown('`', '`', 'code')},
                    {
                      icon: Code2,
                      label: '代码块',
                      action: () => insertMarkdown('```ts\n', '\n```', '// 在此输入代码'),
                    },
                    {icon: List, label: '列表', action: () => insertMarkdown('\n- ', '', '条目内容')},
                    {icon: Quote, label: '引用', action: () => insertMarkdown('\n> ', '', '引用文本')},
                  ].map((tool) => (
                    <button
                      key={tool.label}
                      type="button"
                      onClick={tool.action}
                      title={tool.label}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#FFD580]"
                    >
                      <tool.icon className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              )}

              {aiMode === 'footnote' && (
                <div className="m3-scroll flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
                  {FOOTNOTE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDraft(preset)}
                      className="rounded-lg border border-[#FFF5E1]/8 bg-[#23221F] px-2.5 py-1 text-[11px] text-[#CFC8BC] transition-colors hover:border-[#FFD580]/40 hover:text-[#FFD580] whitespace-nowrap shrink-0"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              )}

              {aiMode === 'placeholder' && (
                <div className="space-y-1.5 px-1">
                  {lastSentPlaceholder && (
                    <div className="flex items-center gap-1.5 text-[11px] text-[#A6A095]">
                      <Type className="h-3 w-3 text-[#FFD580]" />
                      <span className="truncate">当前对方灰字：{lastSentPlaceholder}</span>
                    </div>
                  )}
                  <div className="m3-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {PLACEHOLDER_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDraft(preset)}
                        className="rounded-lg border border-[#FFF5E1]/8 bg-[#23221F] px-2.5 py-1 text-[11px] text-[#CFC8BC] transition-colors hover:border-[#FFD580]/40 hover:text-[#FFD580] whitespace-nowrap shrink-0"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Input / Preview Body */}
          {isAiView && aiMode === 'reply' && aiPreview ? (
            <div className="m3-scroll max-h-52 min-h-[96px] overflow-y-auto overscroll-contain touch-pan-y px-2.5 py-2">
              {draft.trim() ? (
                <MarkdownMessage content={draft} />
              ) : (
                <p className="text-sm text-[#736E66]">暂无可预览的 Markdown 内容</p>
              )}
            </div>
          ) : (
            <div className="relative px-2">
              {/* Animated remote placeholder shown ONLY while blurred & empty; focused state uses native placeholder for zero IME overlap */}
              {!isAiView && !draft && !isComposing && !isInputFocused && (
                <div className="pointer-events-none absolute inset-x-2 top-2 overflow-hidden">
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={effectiveUserPlaceholder}
                      initial={{opacity: 0, y: 4}}
                      animate={{opacity: 1, y: 0}}
                      exit={{opacity: 0, y: -4}}
                      transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
                      className="block truncate text-sm text-[#736E66]"
                    >
                      {effectiveUserPlaceholder}
                    </motion.span>
                  </AnimatePresence>
                </div>
              )}

              <textarea
                ref={textareaRef}
                rows={isAiView && aiMode === 'reply' ? 3 : 1}
                value={draft}
                onFocus={() => setIsInputFocused(true)}
                onBlur={() => setIsInputFocused(false)}
                onCompositionStart={() => setIsComposing(true)}
                onCompositionEnd={(e) => {
                  setIsComposing(false);
                  setDraft(e.currentTarget.value);
                }}
                onChange={(e) => setDraft(e.target.value)}
                onInput={(e) => setDraft(e.currentTarget.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  isAiView
                    ? aiMode === 'footnote'
                      ? '输入要显示在聊天流中的系统小字（如：已深度思考 2.1s）…'
                      : aiMode === 'placeholder'
                      ? '输入要推送到对方输入框内的灰色提示文字（留空可恢复默认）…'
                      : '撰写 Markdown 回复，Ctrl / Cmd + Enter 发送…'
                    : isInputFocused
                    ? effectiveUserPlaceholder
                    : ''
                }
                className="m3-scroll max-h-56 w-full resize-none overflow-y-auto overscroll-contain touch-pan-y bg-transparent py-2 text-sm leading-relaxed text-[#F5F2EC] placeholder:text-[#736E66] focus:outline-none"
              />

              {/* Optional per-message footer caption input inside AI Reply mode */}
              {isAiView && aiMode === 'reply' && (
                <div className="mt-1 flex items-center gap-2 border-t border-[#FFF5E1]/6 pt-1.5">
                  <FileCode className="h-3.5 w-3.5 shrink-0 text-[#736E66]" />
                  <input
                    type="text"
                    value={captionDraft}
                    onChange={(e) => setCaptionDraft(e.target.value)}
                    placeholder="可选：附加在本条回复下方的系统小字（如：耗时 1.4s · 已参考上文）"
                    className="w-full bg-transparent py-1 text-xs text-[#CFC8BC] placeholder:text-[#736E66] focus:outline-none"
                  />
                </div>
              )}
            </div>
          )}

          {/* Bottom Composer Action Bar (Touch targets >= 44px) */}
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1">
              <motion.button
                type="button"
                whileTap={{scale: 0.92}}
                disabled={!isConnected}
                onClick={() => fileInputRef.current?.click()}
                aria-label="选择文件发送"
                className="flex h-11 w-11 items-center justify-center rounded-2xl text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#FFD580] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Paperclip className="h-5 w-5" />
              </motion.button>

              {!isAiView && (
                <motion.button
                  type="button"
                  whileTap={{scale: 0.96}}
                  onClick={onOpenUserParams}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-2xl px-3 py-1.5 text-xs font-medium text-[#CFC8BC] transition-colors hover:bg-white/6 hover:text-[#FFD580] whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-[#FFD580]" />
                  <span>{MODEL_PRESET_LABELS[userParams.modelPreset].name}</span>
                  <span className="hidden text-[#736E66] sm:inline tabular-nums">
                    · T={userParams.temperature.toFixed(1)}
                  </span>
                </motion.button>
              )}

              {isAiView && aiMode === 'reply' && (
                <span className="hidden pl-1 text-[11px] text-[#736E66] sm:inline">
                  Ctrl/Cmd + Enter 发送
                </span>
              )}
            </div>

            <motion.button
              type="button"
              whileTap={{scale: 0.92}}
              disabled={
                !isConnected || (aiMode !== 'placeholder' && !draft.trim())
              }
              onClick={handleDispatch}
              aria-label="发送"
              className="flex h-11 min-w-[44px] items-center justify-center gap-1.5 rounded-2xl bg-[#FFD580] px-4 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0] disabled:cursor-not-allowed disabled:bg-[#2A2824] disabled:text-[#736E66]"
            >
              {isAiView && aiMode === 'placeholder' ? (
                <span>推送灰字</span>
              ) : isAiView && aiMode === 'footnote' ? (
                <span>发送小字</span>
              ) : (
                <ArrowUp className="h-5 w-5" />
              )}
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
};
