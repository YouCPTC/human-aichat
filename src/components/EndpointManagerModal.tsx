import React, {useRef, useState} from 'react';
import {Check, KeyRound, Pencil, Plus, Sparkles, Trash2, X} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {ConnectionStatus, SavedEndpoint} from '../types';
import {isValidShortId, maskApiToken, normalizeShortId} from '../services/crypto';

interface EndpointManagerModalProps {
  open: boolean;
  onClose: () => void;
  endpoints: SavedEndpoint[];
  activePeerId: string | null;
  status: ConnectionStatus;
  ownKey?: string;
  onSelectEndpoint: (apiKey: string) => void;
  onAddEndpoint: (apiKey: string, label: string) => void;
  onRenameEndpoint: (apiKey: string, label: string) => void;
  onDeleteEndpoint: (apiKey: string) => void;
}

export const EndpointManagerModal: React.FC<EndpointManagerModalProps> = ({
  open,
  onClose,
  endpoints,
  activePeerId,
  status,
  ownKey,
  onSelectEndpoint,
  onAddEndpoint,
  onRenameEndpoint,
  onDeleteEndpoint,
}) => {
  const [newKey, setNewKey] = useState('');
  const [newLabel, setNewLabel] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const newKeyInputRef = useRef<HTMLInputElement | null>(null);

  const handleSubmitNew = (e: React.FormEvent) => {
    e.preventDefault();
    const liveKey = newKeyInputRef.current?.value ?? newKey;
    const normalized = normalizeShortId(liveKey);
    if (!normalized || !isValidShortId(normalized)) {
      setFormError('请输入有效的 AI 密钥（如 dl-live-...）');
      return;
    }
    if (ownKey && normalized === ownKey) {
      setFormError('不能添加本机自己的密钥，请粘贴 AI 端的固定密钥');
      return;
    }
    setFormError(null);
    const label = newLabel.trim() || `AI 助手 #${endpoints.length + 1}`;
    onAddEndpoint(normalized, label);
    setNewKey('');
    setNewLabel('');
    onClose();
  };

  const startRename = (ep: SavedEndpoint, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingKey(ep.apiKey);
    setEditDraft(ep.label);
  };

  const commitRename = (apiKey: string, e: React.MouseEvent | React.FormEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const trimmed = editDraft.trim();
    if (trimmed) {
      onRenameEndpoint(apiKey, trimmed);
    }
    setEditingKey(null);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.18}}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{opacity: 0, y: 24, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 18, scale: 0.98}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#FFF5E1]/10 bg-[#191816] shadow-2xl sm:rounded-3xl"
          >
            {/* Fixed Header */}
            <div className="flex shrink-0 items-center justify-between border-b border-[#FFF5E1]/8 px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-2xl border border-[#FFD580]/25 bg-[#2C2415] text-[#FFD580]">
                  <KeyRound className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#F5F2EC]">AI 连接密钥管理</h2>
                  <p className="text-[11px] text-[#A6A095]">保存后可随时一键切换连接，无需对方回填</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭密钥管理"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="m3-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain touch-pan-y px-5 py-4 pb-6">
              {/* Add New AI Key Form */}
              <form
                onSubmit={handleSubmitNew}
                className="space-y-2.5 rounded-2xl border border-[#FFF5E1]/10 bg-[#141312] p-3.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-[#FFD580]">
                  <Plus className="h-3.5 w-3.5" />
                  <span>添加新的 AI 密钥</span>
                </div>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => setNewLabel(e.target.value)}
                  placeholder="备注名称（可选，如：主力助手、代码专家）"
                  className="min-h-[40px] w-full rounded-xl border border-[#FFF5E1]/10 bg-[#1E1D1A] px-3 text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/55 focus:outline-none"
                />
                <input
                  ref={newKeyInputRef}
                  type="text"
                  value={newKey}
                  onChange={(e) => {
                    setNewKey(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  onInput={(e) => {
                    setNewKey(e.currentTarget.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="粘贴 AI 端的固定密钥 (dl-live-...)"
                  className="min-h-[42px] w-full rounded-xl border border-[#FFF5E1]/10 bg-[#1E1D1A] px-3 font-mono text-xs text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/55 focus:outline-none"
                />
                {formError && <p className="text-[11px] text-[#F87171]">{formError}</p>}
                <motion.button
                  type="submit"
                  whileTap={{scale: 0.97}}
                  className="min-h-[42px] w-full rounded-xl bg-[#FFD580] px-4 text-xs font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0]"
                >
                  保存并立即连接
                </motion.button>
              </form>

              {/* Saved AI Keys List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-[#A6A095]">
                    已保存的 AI 密钥 ({endpoints.length})
                  </span>
                </div>

                {endpoints.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#FFF5E1]/10 px-4 py-7 text-center text-xs text-[#736E66]">
                    还没有保存过 AI 密钥，在上方粘贴即可长期复用
                  </div>
                ) : (
                  <div className="space-y-2">
                    {endpoints.map((ep) => {
                      const isActive = activePeerId === ep.apiKey;
                      const isEditing = editingKey === ep.apiKey;
                      return (
                        <div
                          key={ep.apiKey}
                          onClick={() => {
                            if (isEditing) return;
                            onSelectEndpoint(ep.apiKey);
                            onClose();
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (!isEditing && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              onSelectEndpoint(ep.apiKey);
                              onClose();
                            }
                          }}
                          className={`group flex items-center gap-3 rounded-2xl border p-3 transition-colors ${
                            isActive
                              ? 'border-[#FFD580]/45 bg-[#2C2415]'
                              : 'border-[#FFF5E1]/8 bg-[#22211E] hover:border-[#FFF5E1]/20'
                          }`}
                        >
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              isActive
                                ? 'bg-[#FFD580]/20 text-[#FFD580]'
                                : 'bg-[#181715] text-[#A6A095]'
                            }`}
                          >
                            <Sparkles className="h-4 w-4" />
                          </div>

                          <div className="min-w-0 flex-1">
                            {isEditing ? (
                              <form
                                onSubmit={(e) => commitRename(ep.apiKey, e)}
                                onClick={(e) => e.stopPropagation()}
                                className="flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  className="min-h-[30px] min-w-0 flex-1 rounded-lg border border-[#FFD580]/45 bg-[#141312] px-2 text-xs text-[#F5F2EC] focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  aria-label="保存名称"
                                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#FFD580] text-[#1C1504]"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              </form>
                            ) : (
                              <>
                                <div className="flex items-center gap-2">
                                  <span className="truncate text-xs font-semibold text-[#F5F2EC]">
                                    {ep.label}
                                  </span>
                                  {isActive && (
                                    <span
                                      className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                        status === 'connected'
                                          ? 'bg-[#4ADE80]'
                                          : status === 'connecting'
                                          ? 'animate-pulse bg-[#FFD580]'
                                          : 'bg-[#736E66]'
                                      }`}
                                    />
                                  )}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[11px] text-[#A6A095]">
                                  {maskApiToken(ep.apiKey)}
                                </div>
                              </>
                            )}
                          </div>

                          {!isEditing && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => startRename(ep, e)}
                                aria-label="重命名"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] transition-colors hover:bg-white/8 hover:text-[#FFD580]"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteEndpoint(ep.apiKey);
                                }}
                                aria-label="删除密钥"
                                className="flex h-8 w-8 items-center justify-center rounded-lg text-[#A6A095] transition-colors hover:bg-[#F87171]/15 hover:text-[#F87171]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
