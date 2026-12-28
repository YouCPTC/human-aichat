import React, {useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {DevLogEntry, DevSettings, RouteMode, StunProbeSummary, ViewRole} from '../types';
import {TiltSurface} from './TiltSurface';

interface DevSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  settings: DevSettings;
  onUpdateSettings: (next: DevSettings) => void;
  logs: DevLogEntry[];
  onClearLogs: () => void;
  stunSummary: StunProbeSummary | null;
  onReprobeStun: () => void;
  probingStun: boolean;
}

type DevTab = 'view' | 'servers' | 'logs';

export const DevSettingsSheet: React.FC<DevSettingsSheetProps> = ({
  open,
  onClose,
  settings,
  onUpdateSettings,
  logs,
  onClearLogs,
  stunSummary,
  onReprobeStun,
  probingStun,
}) => {
  const [activeTab, setActiveTab] = useState<DevTab>('view');
  const [newStunUrl, setNewStunUrl] = useState('');
  const [showCredential, setShowCredential] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);

  const setViewRole = (role: ViewRole) => {
    onUpdateSettings({...settings, viewRole: role});
  };

  const setRouteMode = (mode: RouteMode) => {
    onUpdateSettings({...settings, routeMode: mode});
  };

  const handleAddStun = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newStunUrl.trim();
    if (!trimmed) return;
    const normalized =
      trimmed.startsWith('stun:') || trimmed.startsWith('stuns:') ? trimmed : `stun:${trimmed}`;
    onUpdateSettings({
      ...settings,
      stunServers: [
        ...settings.stunServers,
        {id: `stun_${Date.now()}`, url: normalized, enabled: true},
      ],
    });
    setNewStunUrl('');
  };

  const handleMoveStun = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= settings.stunServers.length) return;
    const list = [...settings.stunServers];
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item);
    onUpdateSettings({...settings, stunServers: list});
  };

  const handleToggleStun = (id: string) => {
    onUpdateSettings({
      ...settings,
      stunServers: settings.stunServers.map((s) =>
        s.id === id ? {...s, enabled: !s.enabled} : s
      ),
    });
  };

  const handleDeleteStun = (id: string) => {
    onUpdateSettings({
      ...settings,
      stunServers: settings.stunServers.filter((s) => s.id !== id),
    });
  };

  const handleCopyLogs = async () => {
    const text = logs
      .map(
        (l) =>
          `[${new Date(l.time).toLocaleTimeString('zh-CN', {hour12: false})}] [${l.category}] ${l.message}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLogs(true);
      window.setTimeout(() => setCopiedLogs(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleLockDevMode = () => {
    onUpdateSettings({...settings, unlocked: false, viewRole: 'user'});
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.18}}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <motion.div
            initial={{opacity: 0, y: 40, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 32, scale: 0.98}}
            transition={{duration: 0.25, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-[#FFF5E1]/10 bg-[#171614] shadow-2xl sm:rounded-3xl"
          >
            {/* Header */}
            <div className="shrink-0 border-b border-[#FFF5E1]/8 px-5 pt-4 pb-3 sm:px-6">
              <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/15 sm:hidden" />
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#F5F2EC]">开发者设置</h2>
                  <p className="mt-0.5 text-xs text-[#A6A095]">
                    视图切换 · STUN / TURN 路由 · 实时连接诊断
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭开发者设置"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Animated Material 3 Segmented Tabs */}
              <div className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-[#22211E] p-1">
                {(
                  [
                    {id: 'view', label: '视图与路由'},
                    {id: 'servers', label: 'STUN / TURN'},
                    {id: 'logs', label: `连接日志 (${logs.length})`},
                  ] as Array<{id: DevTab; label: string}>
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative min-h-[38px] rounded-xl px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        active ? 'text-[#1C1504]' : 'text-[#A6A095] hover:text-[#F5F2EC]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="dev-tab-pill"
                          transition={{type: 'spring', stiffness: 460, damping: 34}}
                          className="absolute inset-0 rounded-xl bg-[#FFD580]"
                        />
                      )}
                      <span className="relative z-10 tabular-nums">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="m3-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-5 py-5 sm:px-6">
              <AnimatePresence mode="wait" initial={false}>
                {activeTab === 'view' && (
                  <motion.div
                    key="view"
                    initial={{opacity: 0, y: 8}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -6}}
                    transition={{duration: 0.18}}
                    className="space-y-6"
                  >
                    {/* View Role Switcher */}
                    <section>
                      <h3 className="text-sm font-semibold text-[#F5F2EC]">界面视图模式</h3>
                      <p className="mt-1 text-xs text-[#A6A095]">
                        随时切换本机的交互角色，两端可分别处于不同视图协同对话。
                      </p>

                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <TiltSurface maxDeg={8.5} shiftPx={3.2} depth={0.95} className="rounded-2xl">
                          <motion.button
                            type="button"
                            whileTap={{scale: 0.985}}
                            onClick={() => setViewRole('user')}
                            className={`flex h-full w-full flex-col items-start rounded-2xl border p-4 text-left transition-colors ${
                              settings.viewRole === 'user'
                                ? 'border-[#FFD580]/55 bg-[#2C2415]'
                                : 'border-[#FFF5E1]/8 bg-[#201F1C] hover:bg-[#272522]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-black/25 text-[#FFD580]">
                                <UserRound className="h-4.5 w-4.5" />
                              </span>
                              {settings.viewRole === 'user' && (
                                <span className="text-xs font-medium text-[#FFD580]">当前启用</span>
                              )}
                            </div>
                            <div className="mt-3 text-sm font-semibold text-[#F5F2EC]">
                              用户端视图（侧重浏览）
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#A6A095]">
                              沉浸式 AI 阅读界面，支持配置对话参数（风格、创意度、系统提示词）并实时同步给对方。
                            </p>
                          </motion.button>
                        </TiltSurface>

                        <TiltSurface maxDeg={8.5} shiftPx={3.2} depth={1.18} className="rounded-2xl">
                          <motion.button
                            type="button"
                            whileTap={{scale: 0.985}}
                            onClick={() => setViewRole('ai')}
                            className={`flex h-full w-full flex-col items-start rounded-2xl border p-4 text-left transition-colors ${
                              settings.viewRole === 'ai'
                                ? 'border-[#FFD580]/55 bg-[#2C2415]'
                                : 'border-[#FFF5E1]/8 bg-[#201F1C] hover:bg-[#272522]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-black/25 text-[#FFD580]">
                                <Sparkles className="h-4.5 w-4.5" />
                              </span>
                              {settings.viewRole === 'ai' && (
                                <span className="text-xs font-medium text-[#FFD580]">当前启用</span>
                              )}
                            </div>
                            <div className="mt-3 text-sm font-semibold text-[#F5F2EC]">
                              AI 端视图（侧重回复）
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-[#A6A095]">
                              实时查看对方 AI 参数与来信焦点，配备 Markdown 预览工具栏，支持发送系统小字与修改对方输入框灰字。
                            </p>
                          </motion.button>
                        </TiltSurface>
                      </div>
                    </section>

                    {/* Route Mode */}
                    <section>
                      <h3 className="text-sm font-semibold text-[#F5F2EC]">连接路由策略</h3>
                      <div className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#22211E] p-1">
                        {(
                          [
                            {id: 'auto', label: '自动（推荐）'},
                            {id: 'direct', label: '强制直连'},
                            {id: 'relay', label: '强制中继'},
                          ] as Array<{id: RouteMode; label: string}>
                        ).map((opt) => {
                          const active = settings.routeMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setRouteMode(opt.id)}
                              className={`relative min-h-[40px] rounded-xl px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                                active ? 'text-[#1C1504]' : 'text-[#A6A095] hover:text-[#F5F2EC]'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="route-mode-pill"
                                  transition={{type: 'spring', stiffness: 460, damping: 34}}
                                  className="absolute inset-0 rounded-xl bg-[#FFD580]"
                                />
                              )}
                              <span className="relative z-10">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Firewall detection & STUN summary */}
                    <section className="rounded-2xl border border-[#FFF5E1]/8 bg-[#201F1C] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <ShieldAlert className="h-4 w-4 text-[#FFD580]" />
                          <div>
                            <div className="text-sm font-medium text-[#F5F2EC]">
                              防火墙与对称 NAT 检测提示
                            </div>
                            <div className="text-xs text-[#A6A095]">
                              探测受限时在高级面板中给出诊断建议
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.firewallWarnEnabled}
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              firewallWarnEnabled: !settings.firewallWarnEnabled,
                            })
                          }
                          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                            settings.firewallWarnEnabled ? 'bg-[#FFD580]' : 'bg-white/15'
                          }`}
                        >
                          <motion.span
                            layout
                            transition={{type: 'spring', stiffness: 520, damping: 32}}
                            className={`absolute top-1 h-5 w-5 rounded-full ${
                              settings.firewallWarnEnabled
                                ? 'right-1 bg-[#1C1504]'
                                : 'left-1 bg-[#D6D1C7]'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#FFF5E1]/8 pt-3.5 text-xs text-[#A6A095]">
                        <div className="space-y-1 font-mono tabular-nums">
                          <div>
                            最近探测：
                            <span className="text-[#F5F2EC]">
                              {stunSummary ? stunSummary.stunUrl : '尚未完成'}
                            </span>
                          </div>
                          {stunSummary && (
                            <div>
                              IPv6 候选 {stunSummary.ipv6Candidates.length} · IPv4 候选{' '}
                              {stunSummary.ipv4Candidates.length} · NAT:{' '}
                              <span
                                className={
                                  stunSummary.natTypeHint === 'normal'
                                    ? 'text-[#4ADE80]'
                                    : 'text-[#FFD580]'
                                }
                              >
                                {stunSummary.natTypeHint === 'normal' ? '可穿透' : '受限'}
                              </span>
                            </div>
                          )}
                        </div>
                        <motion.button
                          type="button"
                          whileTap={{scale: 0.95}}
                          disabled={probingStun}
                          onClick={onReprobeStun}
                          className="flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2D2B27] px-3 py-1.5 text-xs font-medium text-[#F5F2EC] hover:bg-[#3A3731] disabled:opacity-50"
                        >
                          <RefreshCw className={`h-3.5 w-3.5 ${probingStun ? 'animate-spin' : ''}`} />
                          <span>立即探测</span>
                        </motion.button>
                      </div>
                    </section>

                    {/* Hide Developer Mode */}
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={handleLockDevMode}
                        className="flex min-h-[40px] items-center gap-2 rounded-xl border border-[#FFF5E1]/10 px-3.5 py-2 text-xs font-medium text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC]"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>重新隐藏开发者设置</span>
                      </button>
                    </div>
                  </motion.div>
                )}

                {activeTab === 'servers' && (
                  <motion.div
                    key="servers"
                    initial={{opacity: 0, y: 8}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -6}}
                    transition={{duration: 0.18}}
                    className="space-y-6"
                  >
                    {/* STUN Server List */}
                    <section>
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold text-[#F5F2EC]">STUN 服务器列表</h3>
                          <p className="mt-0.5 text-xs text-[#A6A095]">
                            按优先级探测，不可用时自动切换下一项
                          </p>
                        </div>
                        <label className="flex cursor-pointer items-center gap-2 text-xs text-[#F5F2EC]">
                          <span>自动轮换</span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={settings.stunAutoRotate}
                            onClick={() =>
                              onUpdateSettings({
                                ...settings,
                                stunAutoRotate: !settings.stunAutoRotate,
                              })
                            }
                            className={`relative h-6 w-11 rounded-full transition-colors ${
                              settings.stunAutoRotate ? 'bg-[#FFD580]' : 'bg-white/15'
                            }`}
                          >
                            <motion.span
                              layout
                              className={`absolute top-0.5 h-5 w-5 rounded-full ${
                                settings.stunAutoRotate
                                  ? 'right-0.5 bg-[#1C1504]'
                                  : 'left-0.5 bg-[#D6D1C7]'
                              }`}
                            />
                          </button>
                        </label>
                      </div>

                      <div className="mt-3 space-y-2">
                        {settings.stunServers.map((server, idx) => (
                          <motion.div
                            key={server.id}
                            layout
                            transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
                            className="flex items-center gap-2 rounded-2xl border border-[#FFF5E1]/8 bg-[#201F1C] px-3 py-2.5"
                          >
                            <input
                              type="checkbox"
                              checked={server.enabled}
                              onChange={() => handleToggleStun(server.id)}
                              className="h-4 w-4 accent-[#FFD580]"
                            />
                            <span
                              className={`min-w-0 flex-1 truncate font-mono text-xs ${
                                server.enabled ? 'text-[#F5F2EC]' : 'text-[#736E66] line-through'
                              }`}
                            >
                              {server.url}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveStun(idx, -1)}
                                aria-label="上移"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC] disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === settings.stunServers.length - 1}
                                onClick={() => handleMoveStun(idx, 1)}
                                aria-label="下移"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC] disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteStun(server.id)}
                                aria-label="删除"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] hover:bg-[#F87171]/15 hover:text-[#F87171]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </motion.div>
                        ))}
                      </div>

                      <form onSubmit={handleAddStun} className="mt-3 flex gap-2">
                        <input
                          type="text"
                          value={newStunUrl}
                          onChange={(e) => setNewStunUrl(e.target.value)}
                          placeholder="stun:stun.example.com:3478"
                          className="min-h-[42px] flex-1 rounded-xl border border-[#FFF5E1]/10 bg-[#22211E] px-3.5 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/50 focus:outline-none"
                        />
                        <motion.button
                          type="submit"
                          whileTap={{scale: 0.95}}
                          className="flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2D2B27] px-3.5 text-xs font-medium text-[#FFD580] hover:bg-[#393630] whitespace-nowrap shrink-0"
                        >
                          <Plus className="h-4 w-4" />
                          <span>添加</span>
                        </motion.button>
                      </form>
                    </section>

                    {/* TURN Config */}
                    <section className="rounded-2xl border border-[#FFF5E1]/8 bg-[#201F1C] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <h3 className="text-sm font-semibold text-[#F5F2EC]">
                            TURN 中继凭据配置
                          </h3>
                          <p className="mt-0.5 text-xs text-[#A6A095]">
                            支持 Cloudflare Realtime TURN 或自建 coturn，额度耗尽时自动静默降级
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={settings.turnConfig.enabled}
                          onClick={() =>
                            onUpdateSettings({
                              ...settings,
                              turnConfig: {
                                ...settings.turnConfig,
                                enabled: !settings.turnConfig.enabled,
                              },
                            })
                          }
                          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                            settings.turnConfig.enabled ? 'bg-[#FFD580]' : 'bg-white/15'
                          }`}
                        >
                          <motion.span
                            layout
                            className={`absolute top-1 h-5 w-5 rounded-full ${
                              settings.turnConfig.enabled
                                ? 'right-1 bg-[#1C1504]'
                                : 'left-1 bg-[#D6D1C7]'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="mt-4 space-y-3">
                        <div>
                          <label className="block text-xs text-[#A6A095]">
                            TURN 地址（支持多行或逗号分隔）
                          </label>
                          <textarea
                            rows={2}
                            value={settings.turnConfig.urls}
                            onChange={(e) =>
                              onUpdateSettings({
                                ...settings,
                                turnConfig: {...settings.turnConfig, urls: e.target.value},
                              })
                            }
                            placeholder="turn:turn.cloudflare.com:3478?transport=udp"
                            className="m3-scroll mt-1.5 max-h-28 min-h-[64px] w-full resize-none overflow-y-auto overscroll-contain touch-pan-y rounded-xl border border-[#FFF5E1]/10 bg-[#171614] px-3.5 py-2.5 font-mono text-xs leading-relaxed text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/50 focus:outline-none"
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs text-[#A6A095]">Username</label>
                            <input
                              type="text"
                              value={settings.turnConfig.username}
                              onChange={(e) =>
                                onUpdateSettings({
                                  ...settings,
                                  turnConfig: {...settings.turnConfig, username: e.target.value},
                                })
                              }
                              placeholder="TURN 用户名"
                              className="mt-1.5 min-h-[42px] w-full rounded-xl border border-[#FFF5E1]/10 bg-[#171614] px-3.5 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/50 focus:outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-[#A6A095]">Credential</label>
                            <div className="relative mt-1.5">
                              <input
                                type={showCredential ? 'text' : 'password'}
                                value={settings.turnConfig.credential}
                                onChange={(e) =>
                                  onUpdateSettings({
                                    ...settings,
                                    turnConfig: {
                                      ...settings.turnConfig,
                                      credential: e.target.value,
                                    },
                                  })
                                }
                                placeholder="TURN 密钥凭据"
                                className="min-h-[42px] w-full rounded-xl border border-[#FFF5E1]/10 bg-[#171614] py-2 pr-10 pl-3.5 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/50 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => setShowCredential((v) => !v)}
                                aria-label={showCredential ? '隐藏凭据' : '显示凭据'}
                                className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#A6A095] hover:text-[#F5F2EC]"
                              >
                                {showCredential ? (
                                  <EyeOff className="h-3.5 w-3.5" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>
                  </motion.div>
                )}

                {activeTab === 'logs' && (
                  <motion.div
                    key="logs"
                    initial={{opacity: 0, y: 8}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -6}}
                    transition={{duration: 0.18}}
                    className="space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-[#A6A095]">
                        <Terminal className="h-3.5 w-3.5 text-[#FFD580]" />
                        <span>含 IPv6/IPv4 地址、映射端口、打洞结果与加密握手</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleCopyLogs}
                          className="flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#242320] px-3 py-1.5 text-xs text-[#F5F2EC] hover:bg-[#2F2D29]"
                        >
                          {copiedLogs ? (
                            <Check className="h-3.5 w-3.5 text-[#FFD580]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{copiedLogs ? '已复制' : '复制'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onClearLogs}
                          className="flex min-h-[34px] items-center gap-1 rounded-xl bg-[#242320] px-3 py-1.5 text-xs text-[#A6A095] hover:bg-[#2F2D29] hover:text-[#F5F2EC]"
                        >
                          清空
                        </button>
                      </div>
                    </div>

                    <div className="m3-scroll max-h-[46dvh] overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-[#FFF5E1]/8 bg-[#121110] p-3.5 font-mono text-[11.5px] leading-relaxed">
                      {logs.length === 0 ? (
                        <div className="py-10 text-center text-[#736E66]">暂无连接日志</div>
                      ) : (
                        <div className="space-y-1.5">
                          {logs.map((entry) => {
                            const levelClass =
                              entry.level === 'error'
                                ? 'text-[#F87171]'
                                : entry.level === 'warn'
                                ? 'text-[#FFD580]'
                                : entry.level === 'success'
                                ? 'text-[#4ADE80]'
                                : 'text-[#D6D1C7]';
                            return (
                              <div key={entry.id} className="break-all">
                                <span className="text-[#736E66] tabular-nums">
                                  {new Date(entry.time).toLocaleTimeString('zh-CN', {
                                    hour12: false,
                                  })}
                                </span>{' '}
                                <span className="text-[#FFD580]/80">[{entry.category}]</span>{' '}
                                <span className={levelClass}>{entry.message}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
