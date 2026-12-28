import React from 'react';
import {SlidersHorizontal, X} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {ModelPreset, UserChatParams, VerbosityLevel} from '../types';
import {TiltSurface} from './TiltSurface';

export const MODEL_PRESET_LABELS: Record<ModelPreset, {name: string; desc: string}> = {
  standard: {name: '均衡模式', desc: '兼顾速度与条理'},
  thinking: {name: '深度思考', desc: '分步推理与严谨分析'},
  fast: {name: '极速响应', desc: '直接给出核心答案'},
  creative: {name: '创意写作', desc: '更具灵感与表达力'},
};

export const VERBOSITY_LABELS: Record<VerbosityLevel, string> = {
  concise: '简明',
  balanced: '适中',
  detailed: '详尽',
};

interface ChatParamsPopoverProps {
  open: boolean;
  onClose: () => void;
  params: UserChatParams;
  onChange: (next: UserChatParams) => void;
}

export const ChatParamsPopover: React.FC<ChatParamsPopoverProps> = ({
  open,
  onClose,
  params,
  onChange,
}) => {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          exit={{opacity: 0}}
          transition={{duration: 0.16}}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <motion.div
            initial={{opacity: 0, y: 32, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 24, scale: 0.98}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#FFF5E1]/10 bg-[#1B1A17] shadow-2xl sm:rounded-3xl"
          >
            {/* Fixed Modal Header */}
            <div className="shrink-0 border-b border-[#FFF5E1]/8 px-5 pt-4 pb-3.5 sm:px-6">
              <div className="mx-auto mb-3.5 h-1.5 w-10 rounded-full bg-white/15 sm:hidden" />

              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2C2415] text-[#FFD580]">
                    <SlidersHorizontal className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-[#F5F2EC]">对话参数设置</h3>
                    <p className="text-xs text-[#A6A095]">调整你的偏好，将实时同步至本次对话</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="关闭对话参数"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Scrollable Parameter Body */}
            <div className="m3-scroll min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain touch-pan-y px-5 py-4 pb-8 sm:px-6 sm:pb-6">
              {/* Model Preset */}
              <div>
                <label className="block text-xs font-medium text-[#A6A095]">响应风格</label>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {(Object.keys(MODEL_PRESET_LABELS) as ModelPreset[]).map((key, idx) => {
                    const active = params.modelPreset === key;
                    const depth = 0.9 + (idx % 2) * 0.22 + (idx >= 2 ? 0.14 : 0);
                    return (
                      <TiltSurface
                        key={key}
                        maxDeg={8.5}
                        shiftPx={3}
                        depth={depth}
                        className="rounded-2xl"
                      >
                        <motion.button
                          type="button"
                          whileTap={{scale: 0.97}}
                          onClick={() => onChange({...params, modelPreset: key})}
                          className={`h-full w-full rounded-2xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-[#FFD580]/55 bg-[#2C2415]'
                              : 'border-[#FFF5E1]/8 bg-[#23221F] hover:bg-[#2B2925]'
                          }`}
                        >
                          <div
                            className={`text-xs font-semibold ${
                              active ? 'text-[#FFD580]' : 'text-[#F5F2EC]'
                            }`}
                          >
                            {MODEL_PRESET_LABELS[key].name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#A6A095]">
                            {MODEL_PRESET_LABELS[key].desc}
                          </div>
                        </motion.button>
                      </TiltSurface>
                    );
                  })}
                </div>
              </div>

              {/* Temperature Slider */}
              <div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#A6A095]">创意度 (Temperature)</span>
                  <span className="font-mono font-medium text-[#FFD580] tabular-nums">
                    {params.temperature.toFixed(1)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1.5}
                  step={0.1}
                  value={params.temperature}
                  onChange={(e) => onChange({...params, temperature: parseFloat(e.target.value)})}
                  className="mt-2.5 w-full cursor-pointer accent-[#FFD580]"
                />
                <div className="mt-1 flex justify-between text-[11px] text-[#736E66]">
                  <span>严谨确定 (0.0)</span>
                  <span>平衡 (0.7)</span>
                  <span>发散创意 (1.5)</span>
                </div>
              </div>

              {/* Verbosity */}
              <div>
                <label className="block text-xs font-medium text-[#A6A095]">期望篇幅</label>
                <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-2xl bg-[#23221F] p-1">
                  {(['concise', 'balanced', 'detailed'] as VerbosityLevel[]).map((level) => {
                    const active = params.verbosity === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => onChange({...params, verbosity: level})}
                        className={`relative min-h-[38px] rounded-xl text-xs font-medium transition-colors ${
                          active ? 'text-[#1C1504]' : 'text-[#A6A095] hover:text-[#F5F2EC]'
                        }`}
                      >
                        {active && (
                          <motion.span
                            layoutId="verbosity-pill"
                            transition={{type: 'spring', stiffness: 460, damping: 34}}
                            className="absolute inset-0 rounded-xl bg-[#FFD580]"
                          />
                        )}
                        <span className="relative z-10">{VERBOSITY_LABELS[level]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChange({...params, deepThink: !params.deepThink})}
                  className={`flex min-h-[44px] items-center justify-between rounded-2xl border px-3.5 text-xs font-medium transition-colors ${
                    params.deepThink
                      ? 'border-[#FFD580]/50 bg-[#2C2415] text-[#FFD580]'
                      : 'border-[#FFF5E1]/8 bg-[#23221F] text-[#CFC8BC]'
                  }`}
                >
                  <span>深度思考</span>
                  <span className="font-mono text-[11px]">{params.deepThink ? 'ON' : 'OFF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChange({...params, preferCode: !params.preferCode})}
                  className={`flex min-h-[44px] items-center justify-between rounded-2xl border px-3.5 text-xs font-medium transition-colors ${
                    params.preferCode
                      ? 'border-[#FFD580]/50 bg-[#2C2415] text-[#FFD580]'
                      : 'border-[#FFF5E1]/8 bg-[#23221F] text-[#CFC8BC]'
                  }`}
                >
                  <span>偏好代码示例</span>
                  <span className="font-mono text-[11px]">{params.preferCode ? 'ON' : 'OFF'}</span>
                </button>
              </div>

              {/* Custom System Prompt */}
              <div>
                <label className="block text-xs font-medium text-[#A6A095]">
                  系统提示词（可选）
                </label>
                <textarea
                  rows={3}
                  value={params.systemPrompt}
                  onChange={(e) => onChange({...params, systemPrompt: e.target.value})}
                  placeholder="例如：请用通俗简洁的语气回答，关键结论分点列出…"
                  className="m3-scroll mt-1.5 max-h-40 min-h-[76px] w-full resize-none overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-[#FFF5E1]/10 bg-[#141311] px-3.5 py-2.5 text-xs leading-relaxed text-[#F5F2EC] placeholder:text-[#736E66] focus:border-[#FFD580]/50 focus:outline-none"
                />
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
