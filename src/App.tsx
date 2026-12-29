import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Menu,
  MessageSquare,
  Plus,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {
  ChatMessage,
  ConnectionStatus,
  DEFAULT_USER_CHAT_PARAMS,
  DevLogCategory,
  DevLogEntry,
  DevSettings,
  FileTransferStatus,
  LocalIdentity,
  PeerSession,
  SavedEndpoint,
  StunProbeSummary,
  UserChatParams,
} from './types';
import {isValidShortId, maskApiToken, normalizeShortId} from './services/crypto';
import {
  deleteSessionAndMessages,
  initializeLocalIdentity,
  listMessagesByPeer,
  listSessions,
  loadDevSettings,
  loadLastEndpointKey,
  loadSavedEndpoints,
  putMessage,
  regenerateLocalIdentity,
  registerSlotOwnership,
  saveDevSettings,
  saveLastEndpointKey,
  saveSavedEndpoints,
  upsertSession,
} from './services/storage';
import {P2PEngine} from './services/p2pEngine';
import {AboutSheet} from './components/AboutSheet';
import {AmbientLightLayer} from './components/AmbientLightLayer';
import {ChatParamsPopover} from './components/ChatParamsPopover';
import {ChatWorkspace} from './components/ChatWorkspace';
import {DevSettingsSheet} from './components/DevSettingsSheet';
import {EndpointManagerModal} from './components/EndpointManagerModal';
import {OfflineIndicator, PWAInstallButton} from './components/PWAInstallButton';
import {StatusIndicator} from './components/StatusIndicator';
import {
  loadTiltPreferences,
  saveTiltPreferences,
  TiltPreferences,
  useDeviceTilt,
} from './hooks/useDeviceTilt';
import {useUiScale} from './hooks/useUiScale';

const LONG_PRESS_MS = 5000;

export default function App() {
  const [identity, setIdentity] = useState<LocalIdentity | null>(null);
  const [devSettings, setDevSettings] = useState<DevSettings>(() => loadDevSettings());
  const [sessions, setSessions] = useState<PeerSession[]>([]);
  const [activePeerId, setActivePeerId] = useState<string | null>(null);
  const [peerInput, setPeerInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [friendlyError, setFriendlyError] = useState<string | null>(null);
  const [firewallWarning, setFirewallWarning] = useState<string | null>(null);
  const [logs, setLogs] = useState<DevLogEntry[]>([]);
  const [stunSummary, setStunSummary] = useState<StunProbeSummary | null>(null);
  const [probingStun, setProbingStun] = useState(false);

  // AI-style dual-role interactive state
  const [userParams, setUserParams] = useState<UserChatParams>(DEFAULT_USER_CHAT_PARAMS);
  const [remoteChatParams, setRemoteChatParams] = useState<UserChatParams | null>(null);
  const [remoteParamsPulseKey, setRemoteParamsPulseKey] = useState(0);
  const [remotePlaceholder, setRemotePlaceholder] = useState('');
  const [lastSentPlaceholder, setLastSentPlaceholder] = useState('');

  // UI scale (default 90% for crisp mobile efficiency) & damped gravity light / optional tilt
  const {uiScale, setUiScale} = useUiScale();
  const [tiltPref, setTiltPref] = useState<TiltPreferences>(() => loadTiltPreferences());
  const {
    sensorSource: tiltSensorSource,
    needsGyroPermission,
    requestGyroPermission,
    recalibrate: recalibrateTilt,
    subscribeMotion,
  } = useDeviceTilt(tiltPref);

  // Persistent saved AI API keys (Chat-side)
  const [savedEndpoints, setSavedEndpoints] = useState<SavedEndpoint[]>(() => loadSavedEndpoints());
  const [endpointModalOpen, setEndpointModalOpen] = useState(false);
  const [confirmRegenPending, setConfirmRegenPending] = useState(false);

  // Drawers / sheets / micro-UI state
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [devSheetOpen, setDevSheetOpen] = useState(false);
  const [paramsOpen, setParamsOpen] = useState(false);
  const [revealSidebarToken, setRevealSidebarToken] = useState(false);
  const [sidebarCopied, setSidebarCopied] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [longPressProgress, setLongPressProgress] = useState(0);

  const engineRef = useRef<P2PEngine | null>(null);
  const activePeerRef = useRef<string | null>(null);
  const devSettingsRef = useRef<DevSettings>(devSettings);
  const userParamsRef = useRef<UserChatParams>(userParams);
  const toastTimerRef = useRef<number | null>(null);
  const regenTimerRef = useRef<number | null>(null);
  const autoRestoredRef = useRef<boolean>(false);
  const sidebarKeyInputRef = useRef<HTMLInputElement | null>(null);
  const mobileKeyInputRef = useRef<HTMLInputElement | null>(null);
  const tabUidRef = useRef<string>(`tab_${Math.random().toString(36).slice(2, 10)}`);

  const isAiView = devSettings.unlocked && devSettings.viewRole === 'ai';

  const endpointLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const ep of savedEndpoints) {
      map.set(ep.apiKey, ep.label);
    }
    return map;
  }, [savedEndpoints]);

  const activeEndpoint = useMemo(
    () => (activePeerId ? savedEndpoints.find((ep) => ep.apiKey === activePeerId) ?? null : null),
    [activePeerId, savedEndpoints]
  );

  // Title 5-second long press refs
  const longPressTimerRef = useRef<number | null>(null);
  const longPressRafRef = useRef<number | null>(null);
  const longPressStartRef = useRef<number>(0);

  // Three-finger swipe down refs
  const threeFingerStartYRef = useRef<number | null>(null);

  useEffect(() => {
    activePeerRef.current = activePeerId;
  }, [activePeerId]);

  useEffect(() => {
    devSettingsRef.current = devSettings;
    saveDevSettings(devSettings);
    engineRef.current?.updateSettings(devSettings);
  }, [devSettings]);

  useEffect(() => {
    userParamsRef.current = userParams;
  }, [userParams]);

  useEffect(() => {
    saveTiltPreferences(tiltPref);
  }, [tiltPref]);

  useEffect(() => {
    saveSavedEndpoints(savedEndpoints);
  }, [savedEndpoints]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 2600);
  }, []);

  const appendLog = useCallback((level: DevLogEntry['level'], category: DevLogCategory, message: string) => {
    setLogs((prev) => [
      ...prev.slice(-199),
      {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        time: Date.now(),
        level,
        category,
        message,
      },
    ]);
  }, []);

  const unlockDeveloperMode = useCallback(() => {
    setDevSettings((prev) => {
      if (prev.unlocked) return prev;
      return {...prev, unlocked: true};
    });
    showToast('已解锁开发者设置');
    setDevSheetOpen(true);
  }, [showToast]);

  // Global 3-finger swipe down gesture to unlock Developer Settings
  useEffect(() => {
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 3) {
        const avgY =
          (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
        threeFingerStartYRef.current = avgY;
      } else {
        threeFingerStartYRef.current = null;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 3 && threeFingerStartYRef.current !== null) {
        const avgY =
          (e.touches[0].clientY + e.touches[1].clientY + e.touches[2].clientY) / 3;
        if (avgY - threeFingerStartYRef.current >= 65) {
          threeFingerStartYRef.current = null;
          unlockDeveloperMode();
        }
      }
    };

    const handleTouchEnd = () => {
      threeFingerStartYRef.current = null;
    };

    window.addEventListener('touchstart', handleTouchStart, {passive: true});
    window.addEventListener('touchmove', handleTouchMove, {passive: true});
    window.addEventListener('touchend', handleTouchEnd, {passive: true});
    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
    };
  }, [unlockDeveloperMode]);

  // Title 5-second long press handlers
  const cancelTitleLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (longPressRafRef.current !== null) {
      window.cancelAnimationFrame(longPressRafRef.current);
      longPressRafRef.current = null;
    }
    setLongPressProgress(0);
  }, []);

  const startTitleLongPress = useCallback(() => {
    cancelTitleLongPress();
    longPressStartRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - longPressStartRef.current;
      // Only show ultra-subtle progress after 1.1s so normal clicks feel zero noise
      if (elapsed > 1100) {
        setLongPressProgress(Math.min(1, (elapsed - 1100) / (LONG_PRESS_MS - 1100)));
      }
      if (elapsed < LONG_PRESS_MS) {
        longPressRafRef.current = window.requestAnimationFrame(tick);
      }
    };
    longPressRafRef.current = window.requestAnimationFrame(tick);

    longPressTimerRef.current = window.setTimeout(() => {
      cancelTitleLongPress();
      unlockDeveloperMode();
    }, LONG_PRESS_MS);
  }, [cancelTitleLongPress, unlockDeveloperMode]);

  const refreshSessions = useCallback(async () => {
    const list = await listSessions();
    setSessions(list);
  }, []);

  // Initialize local identity & IndexedDB history on startup
  useEffect(() => {
    let releaseSlot = () => {};
    let cancelled = false;

    void (async () => {
      const id = await initializeLocalIdentity(tabUidRef.current);
      if (cancelled) return;
      releaseSlot = registerSlotOwnership(id.slot, tabUidRef.current);
      setIdentity(id);
      await refreshSessions();
    })();

    return () => {
      cancelled = true;
      releaseSlot();
    };
  }, [refreshSessions]);

  // Instantiate & wire P2PEngine whenever local identity is ready / regenerated
  useEffect(() => {
    if (!identity) return;

    const engine = new P2PEngine(identity, devSettingsRef.current, {
      onStatusChange: (nextStatus, err) => {
        setStatus(nextStatus);
        setFriendlyError(err ?? null);
        // When connected in user view, sync active AI chat parameters automatically
        if (nextStatus === 'connected' && devSettingsRef.current.viewRole === 'user') {
          engine.sendChatParams(userParamsRef.current);
        }
      },
      onLog: appendLog,
      onPeerVerified: (peerId, fingerprint) => {
        void (async () => {
          const existingSessions = await listSessions();
          const prev = existingSessions.find((s) => s.peerId === peerId);
          const firstTimeVerified = !prev?.verifiedAt || prev.peerFingerprint !== fingerprint;

          await upsertSession({
            peerId,
            peerFingerprint: fingerprint,
            verifiedAt: Date.now(),
            lastMessagePreview: prev?.lastMessagePreview || '已建立加密连接',
            lastActiveAt: Date.now(),
            unreadCount: 0,
          });
          await refreshSessions();

          if (firstTimeVerified) {
            const sysMsg: ChatMessage = {
              id: `sys_enc_${peerId}_${Date.now()}`,
              peerId,
              direction: 'system',
              kind: 'footnote',
              content: '已建立加密连接',
              createdAt: Date.now(),
            };
            await putMessage(sysMsg);
            if (activePeerRef.current === peerId) {
              setMessages((cur) => [...cur, sysMsg]);
            }
          }
        })();
      },
      onIncomingMessage: (msg) => {
        void (async () => {
          await putMessage(msg);
          const preview =
            msg.kind === 'file'
              ? `[文件] ${msg.file?.name || msg.content}`
              : msg.content.slice(0, 48);
          const existing = (await listSessions()).find((s) => s.peerId === msg.peerId);
          await upsertSession({
            peerId: msg.peerId,
            peerFingerprint: existing?.peerFingerprint,
            verifiedAt: existing?.verifiedAt,
            lastMessagePreview: preview,
            lastActiveAt: msg.createdAt,
            unreadCount: activePeerRef.current === msg.peerId ? 0 : (existing?.unreadCount || 0) + 1,
          });
          await refreshSessions();
          if (activePeerRef.current === msg.peerId) {
            setMessages((cur) => {
              if (cur.some((m) => m.id === msg.id)) return cur;
              return [...cur, msg];
            });
          }
        })();
      },
      onRemotePlaceholder: (text) => {
        setRemotePlaceholder(text);
      },
      onRemoteChatParams: (params) => {
        setRemoteChatParams(params);
        setRemoteParamsPulseKey((k) => k + 1);
      },
      onFileProgress: (msgId, transferredChunks, totalChunks, fileStatus: FileTransferStatus, blobKey) => {
        setMessages((cur) =>
          cur.map((m) => {
            if (m.id !== msgId || !m.file) return m;
            const updated: ChatMessage = {
              ...m,
              file: {
                ...m.file,
                transferredChunks,
                totalChunks,
                status: fileStatus,
                blobKey: blobKey ?? m.file.blobKey,
              },
            };
            if (fileStatus === 'completed' || fileStatus === 'failed' || fileStatus === 'paused') {
              void putMessage(updated);
            }
            return updated;
          })
        );
      },
      onIncomingPeerBound: (callerId) => {
        void (async () => {
          setActivePeerId(callerId);
          setPeerInput(callerId);
          setFriendlyError(null);
          setRemotePlaceholder('');
          setRemoteChatParams(null);
          const history = await listMessagesByPeer(callerId);
          setMessages(history);
          const existing = (await listSessions()).find((s) => s.peerId === callerId);
          await upsertSession({
            peerId: callerId,
            peerFingerprint: existing?.peerFingerprint,
            verifiedAt: existing?.verifiedAt,
            lastMessagePreview: existing?.lastMessagePreview || '新对话接入中',
            lastActiveAt: Date.now(),
            unreadCount: 0,
          });
          await refreshSessions();
          showToast('收到对话端直连请求，自动接入中');
        })();
      },
      onStunProbeComplete: (summary) => {
        setStunSummary(summary);
        setProbingStun(false);
      },
      onFirewallWarning: (warning) => {
        // Only surface technical firewall warnings when Dev Mode is unlocked and enabled
        if (devSettingsRef.current.unlocked && devSettingsRef.current.firewallWarnEnabled) {
          setFirewallWarning(warning);
        } else {
          setFirewallWarning(null);
        }
      },
    });

    engineRef.current = engine;
    setProbingStun(true);
    void engine.probeStunServers();

    // Auto-restore last used AI endpoint on Chat-side startup (zero re-entry!)
    if (!autoRestoredRef.current) {
      autoRestoredRef.current = true;
      const inAiMode = devSettingsRef.current.unlocked && devSettingsRef.current.viewRole === 'ai';
      const lastKey = loadLastEndpointKey();
      if (!inAiMode && lastKey && isValidShortId(lastKey) && lastKey !== identity.shortId) {
        void (async () => {
          setPeerInput(lastKey);
          setActivePeerId(lastKey);
          const history = await listMessagesByPeer(lastKey);
          setMessages(history);
          await engine.connectToPeer(lastKey);
        })();
      }
    }

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [identity, appendLog, refreshSessions, showToast]);

  // Clear firewall warning if dev mode is hidden or toggle turned off
  useEffect(() => {
    if (!devSettings.unlocked || !devSettings.firewallWarnEnabled) {
      setFirewallWarning(null);
    }
  }, [devSettings.unlocked, devSettings.firewallWarnEnabled]);

  const upsertSavedEndpointRecord = useCallback((apiKey: string, customLabel?: string) => {
    setSavedEndpoints((prev) => {
      const existing = prev.find((ep) => ep.apiKey === apiKey);
      const nextLabel = customLabel?.trim() || existing?.label || `AI 助手 #${prev.length + 1}`;
      const nextItem: SavedEndpoint = {
        apiKey,
        label: nextLabel,
        lastUsedAt: Date.now(),
      };
      const rest = prev.filter((ep) => ep.apiKey !== apiKey);
      return [nextItem, ...rest];
    });
    saveLastEndpointKey(apiKey);
  }, []);

  const handleConnectPeer = async (rawTarget?: string, customLabel?: string) => {
    const candidate =
      rawTarget ??
      mobileKeyInputRef.current?.value ??
      sidebarKeyInputRef.current?.value ??
      peerInput;
    const normalized = normalizeShortId(candidate);
    if (!normalized) {
      showToast('请先粘贴 AI 密钥');
      return;
    }
    if (!isValidShortId(normalized)) {
      showToast('请输入有效的连接密钥');
      return;
    }
    if (identity && normalized === identity.shortId) {
      showToast('不能连接自己的密钥，请粘贴对方的密钥');
      return;
    }

    if (!isAiView) {
      upsertSavedEndpointRecord(normalized, customLabel);
    }

    setPeerInput(normalized);
    setActivePeerId(normalized);
    setFriendlyError(null);
    setRemotePlaceholder('');
    setRemoteChatParams(null);
    setMobileMenuOpen(false);

    const history = await listMessagesByPeer(normalized);
    setMessages(history);

    const existing = sessions.find((s) => s.peerId === normalized);
    await upsertSession({
      peerId: normalized,
      peerFingerprint: existing?.peerFingerprint,
      verifiedAt: existing?.verifiedAt,
      lastMessagePreview: existing?.lastMessagePreview || '等待连接',
      lastActiveAt: Date.now(),
      unreadCount: 0,
    });
    await refreshSessions();

    await engineRef.current?.connectToPeer(normalized);
  };

  const handleAddEndpoint = (apiKey: string, label: string) => {
    upsertSavedEndpointRecord(apiKey, label);
    void handleConnectPeer(apiKey, label);
    showToast(`已保存并连接「${label}」`);
  };

  const handleRenameEndpoint = (apiKey: string, label: string) => {
    setSavedEndpoints((prev) =>
      prev.map((ep) => (ep.apiKey === apiKey ? {...ep, label} : ep))
    );
    showToast('已更新密钥备注');
  };

  const handleDeleteEndpoint = (apiKey: string) => {
    setSavedEndpoints((prev) => prev.filter((ep) => ep.apiKey !== apiKey));
    if (loadLastEndpointKey() === apiKey) {
      saveLastEndpointKey(null);
    }
    if (activePeerId === apiKey) {
      engineRef.current?.disconnect(true);
      setActivePeerId(null);
      setPeerInput('');
      setMessages([]);
    }
    showToast('已移除保存的 AI 密钥');
  };

  const handleDisconnect = () => {
    engineRef.current?.disconnect(true);
    setFriendlyError(null);
  };

  const handleSelectSession = async (peerId: string) => {
    setMobileMenuOpen(false);
    if (peerId === activePeerId && status === 'connected') return;
    await handleConnectPeer(peerId);
  };

  const handleDeleteSession = async (peerId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (activePeerId === peerId) {
      engineRef.current?.disconnect(false);
      setActivePeerId(null);
      setMessages([]);
      setPeerInput('');
    }
    await deleteSessionAndMessages(peerId);
    await refreshSessions();
    showToast('已删除本地会话记录');
  };

  const handleCopyMyToken = async () => {
    if (!identity) return;
    try {
      await navigator.clipboard.writeText(identity.shortId);
      setSidebarCopied(true);
      showToast(isAiView ? '已复制本机固定 AI 密钥' : '已复制我的连接密钥');
      window.setTimeout(() => setSidebarCopied(false), 1800);
    } catch {
      showToast('复制失败，请手动选中复制');
    }
  };

  const handleRegenerateMyToken = async () => {
    if (!identity) return;
    if (!confirmRegenPending) {
      setConfirmRegenPending(true);
      showToast('再次点击确认更换固定密钥（旧密钥将失效）');
      if (regenTimerRef.current !== null) {
        window.clearTimeout(regenTimerRef.current);
      }
      regenTimerRef.current = window.setTimeout(() => {
        setConfirmRegenPending(false);
      }, 4200);
      return;
    }

    setConfirmRegenPending(false);
    if (regenTimerRef.current !== null) {
      window.clearTimeout(regenTimerRef.current);
      regenTimerRef.current = null;
    }
    engineRef.current?.disconnect(true);
    setActivePeerId(null);
    setMessages([]);
    const next = await regenerateLocalIdentity(identity.slot, identity.isSecondaryTab);
    setIdentity(next);
    showToast('已重新生成本机连接密钥');
  };

  const handleSendText = async (content: string, caption?: string) => {
    if (!activePeerId || !engineRef.current) return;
    const msg: ChatMessage = {
      id: `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      peerId: activePeerId,
      direction: 'out',
      kind: 'text',
      content,
      caption,
      paramsSnapshot: devSettings.viewRole === 'user' ? {...userParams} : undefined,
      createdAt: Date.now(),
    };
    const sent = engineRef.current.sendTextMessage(msg);
    if (!sent) {
      showToast('当前未连接，请稍后再试');
      return;
    }
    await putMessage(msg);
    setMessages((cur) => [...cur, msg]);
    const existing = sessions.find((s) => s.peerId === activePeerId);
    await upsertSession({
      peerId: activePeerId,
      peerFingerprint: existing?.peerFingerprint,
      verifiedAt: existing?.verifiedAt,
      lastMessagePreview: content.slice(0, 48),
      lastActiveAt: msg.createdAt,
      unreadCount: 0,
    });
    await refreshSessions();
  };

  const handleSendFootnote = async (content: string) => {
    if (!activePeerId || !engineRef.current) return;
    const msg: ChatMessage = {
      id: `fn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      peerId: activePeerId,
      direction: 'system',
      kind: 'footnote',
      content,
      createdAt: Date.now(),
    };
    const sent = engineRef.current.sendFootnoteMessage(msg);
    if (!sent) {
      showToast('当前未连接，无法发送系统小字');
      return;
    }
    await putMessage(msg);
    setMessages((cur) => [...cur, msg]);
  };

  const handleSendPlaceholder = (placeholderText: string) => {
    if (!engineRef.current) return;
    const ok = engineRef.current.sendRemotePlaceholder(placeholderText);
    if (!ok) {
      showToast('当前未连接，无法推送输入框灰字');
      return;
    }
    setLastSentPlaceholder(placeholderText || '（已恢复默认提示）');
    showToast(placeholderText ? '已更新对方输入框灰字' : '已恢复对方默认灰字');
  };

  const handleUserParamsChange = (next: UserChatParams) => {
    setUserParams(next);
    if (status === 'connected' && engineRef.current) {
      engineRef.current.sendChatParams(next);
    }
  };

  const handleSendFile = async (file: File) => {
    if (!activePeerId || !engineRef.current) return;
    const msgId = `fmsg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const msg = await engineRef.current.sendFile(file, msgId);
    if (!msg) {
      showToast('当前未连接，无法发送文件');
      return;
    }
    await putMessage(msg);
    setMessages((cur) => [...cur, msg]);
    const existing = sessions.find((s) => s.peerId === activePeerId);
    await upsertSession({
      peerId: activePeerId,
      peerFingerprint: existing?.peerFingerprint,
      verifiedAt: existing?.verifiedAt,
      lastMessagePreview: `[文件] ${file.name}`,
      lastActiveAt: msg.createdAt,
      unreadCount: 0,
    });
    await refreshSessions();
  };

  const handleReprobeStun = () => {
    if (!engineRef.current || probingStun) return;
    setProbingStun(true);
    void engineRef.current.probeStunServers();
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#161513]">
      {/* Brand Header (respects top status bar safe area; 5s long press unlocks Developer Mode) */}
      <div className="pt-safe-top shrink-0 border-b border-[#FFF5E1]/8">
        <div className="flex h-14 items-center justify-between px-4">
        <button
          type="button"
          onPointerDown={startTitleLongPress}
          onPointerUp={cancelTitleLongPress}
          onPointerLeave={cancelTitleLongPress}
          onPointerCancel={cancelTitleLongPress}
          className="relative flex select-none items-center gap-2.5 py-1 text-left focus:outline-none"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#FFD580]/25 bg-[#2C2415]">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none">
              <rect
                x="3"
                y="4"
                width="18"
                height="16"
                rx="5"
                stroke="#FFD580"
                strokeWidth="2"
              />
              <circle cx="9.2" cy="12" r="2" fill="#FFD580" />
              <circle cx="14.8" cy="12" r="2" fill="#FFD580" />
              <path d="M11.2 12H12.8" stroke="#FFD580" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </span>
          <span className="font-semibold tracking-tight text-[#F5F2EC] whitespace-nowrap">
            直连信使
          </span>
          {longPressProgress > 0 && (
            <span
              className="absolute right-0 bottom-0 left-0 h-0.5 origin-left rounded-full bg-[#FFD580]"
              style={{transform: `scaleX(${longPressProgress})`}}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="关闭侧栏"
          className="flex h-10 w-10 items-center justify-center rounded-full text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC] lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
        </div>
      </div>

      {/* Role-aware Key Card: AI View shows permanent fixed API Key; Chat View shows Saved AI Key Picker */}
      <div className="shrink-0 space-y-3 border-b border-[#FFF5E1]/8 p-4">
        {isAiView ? (
          <div className="rounded-2xl border border-[#FFD580]/20 bg-[#1E1D1A] p-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#FFD580]">
                <KeyRound className="h-3.5 w-3.5" />
                <span>本机固定 AI 密钥</span>
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => setRevealSidebarToken((v) => !v)}
                  aria-label={revealSidebarToken ? '隐藏密钥' : '显示完整密钥'}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC]"
                >
                  {revealSidebarToken ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRegenerateMyToken()}
                  title={confirmRegenPending ? '再次点击确认重置' : '重新生成密钥'}
                  aria-label="重新生成密钥"
                  className={`flex h-7 items-center justify-center rounded-lg px-1.5 text-[10px] ${
                    confirmRegenPending
                      ? 'bg-[#F87171]/15 text-[#F87171]'
                      : 'text-[#A6A095] hover:bg-white/6 hover:text-[#FFD580]'
                  }`}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-2 flex items-center gap-2">
              <span className="min-w-0 flex-1 select-all truncate font-mono text-xs text-[#F5F2EC]">
                {identity
                  ? revealSidebarToken
                    ? identity.shortId
                    : maskApiToken(identity.shortId)
                  : '正在初始化…'}
              </span>
              <motion.button
                type="button"
                whileTap={{scale: 0.94}}
                onClick={() => void handleCopyMyToken()}
                className="flex h-8 items-center gap-1 rounded-xl bg-[#FFD580] px-2.5 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0] whitespace-nowrap shrink-0"
              >
                {sidebarCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{sidebarCopied ? '已复制' : '复制'}</span>
              </motion.button>
            </div>

            <div className="mt-2 flex items-center justify-between text-[11px] text-[#A6A095]">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#4ADE80]" />
                <span>自动监听中 · 对方填入即连</span>
              </span>
              {status !== 'disconnected' && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="text-[#F87171] hover:underline"
                >
                  断开
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Saved AI Key Picker Card */}
            <div className="rounded-2xl border border-[#FFF5E1]/8 bg-[#1E1D1A] p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#A6A095]">
                  <Sparkles className="h-3.5 w-3.5 text-[#FFD580]" />
                  <span>AI 连接密钥</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setEndpointModalOpen(true);
                  }}
                  className="text-[11px] font-medium text-[#FFD580] hover:underline"
                >
                  管理 ({savedEndpoints.length})
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setEndpointModalOpen(true);
                }}
                className="mt-2 flex min-h-[42px] w-full items-center justify-between gap-2 rounded-xl border border-[#FFF5E1]/10 bg-[#141312] px-3 py-2 text-left transition-colors hover:border-[#FFD580]/40"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-[#F5F2EC]">
                    {activeEndpoint
                      ? activeEndpoint.label
                      : activePeerId
                      ? maskApiToken(activePeerId)
                      : '选择或添加 AI 密钥'}
                  </div>
                  {activeEndpoint && (
                    <div className="truncate font-mono text-[10.5px] text-[#A6A095]">
                      {maskApiToken(activeEndpoint.apiKey)}
                    </div>
                  )}
                </div>
                <ChevronDown className="h-4 w-4 shrink-0 text-[#A6A095]" />
              </button>
            </div>

            {/* Quick Paste Connect Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const liveVal = sidebarKeyInputRef.current?.value ?? peerInput;
                void handleConnectPeer(liveVal);
              }}
              className="space-y-2"
            >
              <input
                ref={sidebarKeyInputRef}
                type="text"
                value={peerInput}
                onChange={(e) => setPeerInput(e.target.value)}
                onInput={(e) => setPeerInput(e.currentTarget.value)}
                placeholder="粘贴新 AI 密钥 (dl-live-...)"
                className="min-h-[42px] w-full rounded-2xl border border-[#FFF5E1]/10 bg-[#121110] px-3.5 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/55 focus:outline-none"
              />
              <div className="flex gap-2">
                <motion.button
                  type="submit"
                  whileTap={{scale: 0.97}}
                  className="min-h-[40px] flex-1 rounded-2xl bg-[#FFD580] px-4 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0]"
                >
                  {status === 'connecting' ? '正在呼叫…' : '保存并连接'}
                </motion.button>
                {status !== 'disconnected' && (
                  <motion.button
                    type="button"
                    whileTap={{scale: 0.95}}
                    onClick={handleDisconnect}
                    aria-label="断开连接"
                    className="flex min-h-[40px] w-11 items-center justify-center rounded-2xl border border-[#FFF5E1]/10 bg-[#23221F] text-[#A6A095] transition-colors hover:bg-[#2E2C28] hover:text-[#F87171]"
                  >
                    <Unplug className="h-4 w-4" />
                  </motion.button>
                )}
              </div>
            </form>
          </>
        )}
      </div>

      {/* Recent Local Conversations (IndexedDB) */}
      <div className="m3-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y px-3 py-3">
        <div className="px-2 pb-2 text-xs font-medium text-[#736E66]">
          {isAiView ? '近期接入的对话' : '本地历史对话'}
        </div>
        {sessions.length === 0 ? (
          <div className="px-2 py-6 text-center text-xs text-[#736E66]">
            {isAiView ? '尚无接入记录，复制上方固定密钥给对方即可' : '尚无对话记录，填入 AI 密钥即可开始'}
          </div>
        ) : (
          <div className="space-y-1">
            {sessions.map((s) => {
              const active = s.peerId === activePeerId;
              const customName = endpointLabelMap.get(s.peerId);
              return (
                <motion.div
                  key={s.peerId}
                  layout
                  onClick={() => void handleSelectSession(s.peerId)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      void handleSelectSession(s.peerId);
                    }
                  }}
                  className={`group flex min-h-[54px] cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors ${
                    active
                      ? 'bg-[#2C2415] text-[#F5F2EC]'
                      : 'text-[#CFC8BC] hover:bg-white/5'
                  }`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      active ? 'bg-[#FFD580]/15 text-[#FFD580]' : 'bg-[#23221F] text-[#A6A095]'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-[#F5F2EC]">
                      {customName || maskApiToken(s.peerId)}
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-[#A6A095]">
                      {s.lastMessagePreview}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => void handleDeleteSession(s.peerId, e)}
                    aria-label="删除会话"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#736E66] opacity-100 transition-opacity hover:bg-[#F87171]/15 hover:text-[#F87171] sm:opacity-0 sm:group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="shrink-0 space-y-2 border-t border-[#FFF5E1]/8 p-3.5">
        <PWAInstallButton />

        {devSettings.unlocked && (
          <motion.button
            type="button"
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            whileTap={{scale: 0.97}}
            onClick={() => {
              setMobileMenuOpen(false);
              setDevSheetOpen(true);
            }}
            className="flex min-h-[42px] w-full items-center justify-between rounded-2xl border border-[#FFD580]/25 bg-[#241E14] px-3.5 text-xs font-medium text-[#FFD580] transition-colors hover:bg-[#2F2719]"
          >
            <span className="flex items-center gap-2">
              <Sliders className="h-3.5 w-3.5" />
              <span>开发者设置</span>
            </span>
            <span className="text-[11px] text-[#CFC8BC]">
              {devSettings.viewRole === 'ai' ? 'AI 端' : '用户端'}
            </span>
          </motion.button>
        )}

        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setAboutOpen(true);
          }}
          className="flex min-h-[42px] w-full items-center gap-2.5 rounded-2xl px-3.5 text-xs font-medium text-[#A6A095] transition-colors hover:bg-white/5 hover:text-[#F5F2EC]"
        >
          <Info className="h-4 w-4" />
          <span>基本设置与关于</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[100dvh] w-full overflow-hidden bg-[#111110] text-[#F5F2EC]">
      {/* Damped Gravity-Reactive Dynamic Light & Shadow Overlay (isolated GPU layer) */}
      <AmbientLightLayer
        enabled={tiltPref.ambientLightEnabled}
        subscribeMotion={subscribeMotion}
      />

      {/* Desktop Left Sidebar */}
      <aside className="hidden w-[300px] shrink-0 border-r border-[#FFF5E1]/8 lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{opacity: 0}}
            animate={{opacity: 1}}
            exit={{opacity: 0}}
            transition={{duration: 0.18}}
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm lg:hidden"
          >
            <motion.aside
              initial={{x: '-100%'}}
              animate={{x: 0}}
              exit={{x: '-100%'}}
              transition={{duration: 0.25, ease: [0.16, 1, 0.3, 1]}}
              onClick={(e) => e.stopPropagation()}
              className="h-full w-[82vw] max-w-[320px] border-r border-[#FFF5E1]/10 shadow-2xl"
            >
              {renderSidebarContent()}
            </motion.aside>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Chat Column */}
      <main className="flex min-w-0 flex-1 flex-col">
        {/* Top App Bar with safe top inset below status bar / notch */}
        <header className="pt-safe-top shrink-0 border-b border-[#FFF5E1]/8 bg-[#141312]/90 backdrop-blur-md">
          <div className="flex h-14 items-center justify-between gap-3 px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="打开菜单"
              className="flex h-11 w-11 items-center justify-center rounded-2xl text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC] lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Mobile Title (also supports 5s long-press unlock) */}
            <button
              type="button"
              onPointerDown={startTitleLongPress}
              onPointerUp={cancelTitleLongPress}
              onPointerLeave={cancelTitleLongPress}
              onPointerCancel={cancelTitleLongPress}
              className="relative flex min-w-0 select-none items-center gap-2 py-1 text-left focus:outline-none lg:hidden"
            >
              <span className="truncate text-base font-semibold text-[#F5F2EC]">直连信使</span>
              {longPressProgress > 0 && (
                <span
                  className="absolute right-0 bottom-0 left-0 h-0.5 origin-left rounded-full bg-[#FFD580]"
                  style={{transform: `scaleX(${longPressProgress})`}}
                />
              )}
            </button>

            {/* Desktop Active Endpoint Selector / AI View Title */}
            <div className="hidden min-w-0 items-center gap-2.5 lg:flex">
              {isAiView ? (
                <>
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[#FFD580]">
                    <Sparkles className="h-4 w-4" />
                    <span>AI 端待命</span>
                  </span>
                  {activePeerId && (
                    <span className="truncate font-mono text-xs text-[#A6A095]">
                      · 当前对话 {maskApiToken(activePeerId)}
                    </span>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setEndpointModalOpen(true)}
                  className="flex min-h-[36px] items-center gap-2 rounded-xl border border-[#FFF5E1]/10 bg-[#1B1A17] px-3 text-xs font-semibold text-[#F5F2EC] transition-colors hover:border-[#FFD580]/40"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#FFD580]" />
                  <span className="max-w-[200px] truncate">
                    {activeEndpoint
                      ? activeEndpoint.label
                      : activePeerId
                      ? maskApiToken(activePeerId)
                      : '选择 AI 密钥'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-[#A6A095]" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <StatusIndicator status={status} />

            {/* Quick Dev Switch button ONLY visible after unlocking */}
            {devSettings.unlocked && (
              <motion.button
                type="button"
                whileTap={{scale: 0.94}}
                onClick={() => setDevSheetOpen(true)}
                aria-label="开发者设置"
                className="flex h-10 w-10 items-center justify-center rounded-2xl text-[#FFD580] transition-colors hover:bg-[#2C2415]"
              >
                <Sliders className="h-4.5 w-4.5" />
              </motion.button>
            )}

            <button
              type="button"
              onClick={() => setAboutOpen(true)}
              aria-label="基本设置与关于"
              className="flex h-10 w-10 items-center justify-center rounded-2xl text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC] lg:hidden"
            >
              <Info className="h-4.5 w-4.5" />
            </button>
          </div>
          </div>
        </header>

        {/* Mobile Compact Bar: AI View shows fixed key copy; Chat View shows Saved Key Switcher or Quick Paste */}
        {isAiView ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#FFF5E1]/8 bg-[#161513] px-3 py-2 lg:hidden">
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#4ADE80]" />
              <span className="truncate font-mono text-xs text-[#CFC8BC]">
                {identity ? maskApiToken(identity.shortId) : '初始化中…'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyMyToken()}
                className="flex min-h-[34px] items-center gap-1 rounded-xl bg-[#FFD580] px-3 text-xs font-semibold text-[#1C1504] whitespace-nowrap"
              >
                {sidebarCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{sidebarCopied ? '已复制' : '复制 AI 密钥'}</span>
              </button>
              {status !== 'disconnected' && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  aria-label="断开"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#23221F] text-[#A6A095] hover:text-[#F87171]"
                >
                  <Unplug className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ) : savedEndpoints.length > 0 ? (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#FFF5E1]/8 bg-[#161513] px-3 py-2 lg:hidden">
            <button
              type="button"
              onClick={() => setEndpointModalOpen(true)}
              className="flex min-h-[38px] min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-[#FFF5E1]/10 bg-[#111110] px-3 text-left"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FFD580]" />
                <span className="truncate text-xs font-medium text-[#F5F2EC]">
                  {activeEndpoint
                    ? activeEndpoint.label
                    : activePeerId
                    ? maskApiToken(activePeerId)
                    : '选择已保存的 AI 密钥'}
                </span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-[#A6A095]" />
            </button>
            <button
              type="button"
              onClick={() => setEndpointModalOpen(true)}
              aria-label="管理或添加 AI 密钥"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#2C2415] text-[#FFD580]"
            >
              <Plus className="h-4 w-4" />
            </button>
            {status !== 'disconnected' && (
              <button
                type="button"
                onClick={handleDisconnect}
                aria-label="断开"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#23221F] text-[#A6A095] hover:text-[#F87171]"
              >
                <Unplug className="h-4 w-4" />
              </button>
            )}
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const liveVal = mobileKeyInputRef.current?.value ?? peerInput;
              void handleConnectPeer(liveVal);
            }}
            className="flex shrink-0 items-center gap-2 border-b border-[#FFF5E1]/8 bg-[#161513] px-3 py-2 lg:hidden"
          >
            <input
              ref={mobileKeyInputRef}
              type="text"
              value={peerInput}
              onChange={(e) => setPeerInput(e.target.value)}
              onInput={(e) => setPeerInput(e.currentTarget.value)}
              placeholder="粘贴 AI 密钥 (dl-live-...)"
              className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-[#FFF5E1]/10 bg-[#111110] px-3 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/55 focus:outline-none"
            />
            <motion.button
              type="submit"
              whileTap={{scale: 0.95}}
              className="min-h-[40px] rounded-xl bg-[#FFD580] px-4 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0] whitespace-nowrap shrink-0"
            >
              连接
            </motion.button>
          </form>
        )}

        <OfflineIndicator />

        <ChatWorkspace
          identity={identity}
          activePeerId={activePeerId}
          status={status}
          friendlyError={friendlyError}
          firewallWarning={firewallWarning}
          viewRole={isAiView ? 'ai' : 'user'}
          messages={messages}
          savedEndpoints={savedEndpoints}
          activeEndpoint={activeEndpoint}
          confirmRegenPending={confirmRegenPending}
          userParams={userParams}
          remoteChatParams={remoteChatParams}
          remoteParamsPulseKey={remoteParamsPulseKey}
          remotePlaceholder={remotePlaceholder}
          lastSentPlaceholder={lastSentPlaceholder}
          onSendText={(c, cap) => void handleSendText(c, cap)}
          onSendFootnote={(c) => void handleSendFootnote(c)}
          onSendPlaceholder={handleSendPlaceholder}
          onSendFile={(f) => void handleSendFile(f)}
          onTogglePauseFile={(id) => engineRef.current?.togglePauseFile(id)}
          onOpenUserParams={() => setParamsOpen(true)}
          onOpenEndpointManager={() => setEndpointModalOpen(true)}
          onSelectEndpoint={(key) => void handleConnectPeer(key)}
          onCopyMyToken={() => void handleCopyMyToken()}
          onRegenerateMyToken={() => void handleRegenerateMyToken()}
          peerInputValue={peerInput}
          onPeerInputChange={setPeerInput}
          onQuickConnect={(liveVal) => void handleConnectPeer(liveVal)}
        />
      </main>

      {/* Modals & Bottom Sheets */}
      <EndpointManagerModal
        open={endpointModalOpen}
        onClose={() => setEndpointModalOpen(false)}
        endpoints={savedEndpoints}
        activePeerId={activePeerId}
        status={status}
        ownKey={identity?.shortId}
        onSelectEndpoint={(key) => void handleConnectPeer(key)}
        onAddEndpoint={handleAddEndpoint}
        onRenameEndpoint={handleRenameEndpoint}
        onDeleteEndpoint={handleDeleteEndpoint}
      />

      <AboutSheet
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        identity={identity}
        devUnlocked={devSettings.unlocked}
        onUnlockDev={unlockDeveloperMode}
        onOpenDevSettings={() => setDevSheetOpen(true)}
        uiScale={uiScale}
        onChangeUiScale={(next) => {
          setUiScale(next);
          showToast(`界面缩放已设为 ${Math.round(next * 100)}%`);
        }}
        tiltPref={tiltPref}
        onChangeTiltPref={setTiltPref}
        tiltSensorSource={tiltSensorSource}
        needsGyroPermission={needsGyroPermission}
        onRequestGyroPermission={() => {
          void requestGyroPermission().then((ok) => {
            showToast(ok ? '已启用设备陀螺仪动态光影' : '未获得陀螺仪权限，继续使用视角响应');
          });
        }}
        onRecalibrateTilt={() => {
          recalibrateTilt();
          showToast('已重新校准当前握持基准角度');
        }}
      />

      <DevSettingsSheet
        open={devSheetOpen}
        onClose={() => setDevSheetOpen(false)}
        settings={devSettings}
        onUpdateSettings={setDevSettings}
        logs={logs}
        onClearLogs={() => setLogs([])}
        stunSummary={stunSummary}
        onReprobeStun={handleReprobeStun}
        probingStun={probingStun}
      />

      <ChatParamsPopover
        open={paramsOpen}
        onClose={() => setParamsOpen(false)}
        params={userParams}
        onChange={handleUserParamsChange}
      />

      {/* Material 3 Toast Feedback */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{opacity: 0, y: 16, scale: 0.96}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 12, scale: 0.96}}
            transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
            className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-2xl border border-[#FFD580]/30 bg-[#23201B] px-4 py-2.5 text-xs font-medium text-[#F5F2EC] shadow-2xl whitespace-nowrap"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
