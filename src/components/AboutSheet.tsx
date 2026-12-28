import React, {useRef, useState} from 'react';
import {ShieldCheck, Sliders, X, KeyRound} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {LocalIdentity} from '../types';

export const APP_VERSION = 'v1.0.0';

interface AboutSheetProps {
  open: boolean;
  onClose: () => void;
  identity: LocalIdentity | null;
  devUnlocked: boolean;
  onUnlockDev: () => void;
  onOpenDevSettings: () => void;
}

export const AboutSheet: React.FC<AboutSheetProps> = ({
  open,
  onClose,
  identity,
  devUnlocked,
  onUnlockDev,
  onOpenDevSettings,
}) => {
  const [tapHint, setTapHint] = useState<string | null>(null);
  const tapCountRef = useRef(0);
  const lastTapRef = useRef(0);

  const handleVersionTap = () => {
    if (devUnlocked) {
      onClose();
      onOpenDevSettings();
      return;
    }

    const now = Date.now();
    if (now - lastTapRef.current > 2200) {
      tapCountRef.current = 0;
    }
    lastTapRef.current = now;
    tapCountRef.current += 1;

    const remaining = 7 - tapCountRef.current;
    if (remaining <= 0) {
      tapCountRef.current = 0;
      setTapHint('已解锁开发者设置');
      onUnlockDev();
      window.setTimeout(() => {
        setTapHint(null);
        onClose();
        onOpenDevSettings();
      }, 360);
    } else if (tapCountRef.current >= 3) {
      setTapHint(`再点击 ${remaining} 次解锁开发者设置`);
    }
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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <motion.div
            initial={{opacity: 0, y: 36, scale: 0.98}}
            animate={{opacity: 1, y: 0, scale: 1}}
            exit={{opacity: 0, y: 28, scale: 0.98}}
            transition={{duration: 0.24, ease: [0.16, 1, 0.3, 1]}}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#FFF5E1]/10 bg-[#1A1917] shadow-2xl sm:rounded-3xl"
          >
            <div className="m3-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain touch-pan-y p-6 pb-8 sm:pb-6">
              {/* Mobile bottom sheet drag handle */}
              <div className="mx-auto mb-5 h-1.5 w-10 rounded-full bg-white/15 sm:hidden" />

            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#FFD580]/25 bg-[#2C2415]">
                  <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none">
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
                    <path d="M11.2 12H12.8" stroke="#FFD580" strokeWidth="1.6" strokeLinecap="round" />
                  </svg>
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-[#F5F2EC]">直连信使</h2>
                  <p className="mt-0.5 text-xs text-[#A6A095]">零配置端到端加密对话与文件直传</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭关于面板"
                className="flex h-10 w-10 items-center justify-center rounded-full text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#F5F2EC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-6 space-y-3">
              <div className="rounded-2xl border border-[#FFF5E1]/8 bg-[#22211E] p-4">
                <div className="flex items-center gap-2.5 text-sm font-medium text-[#F5F2EC]">
                  <ShieldCheck className="h-4 w-4 text-[#FFD580]" />
                  <span>隐私与安全承诺</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#A6A095]">
                  免注册、免登录，所有对话记录与接收文件仅保存在您的设备本地。连接建立时自动校验双方公钥指纹，传输过程全程端到端加密，私钥不以明文形式存储。
                </p>
              </div>

              {identity && (
                <div className="rounded-2xl border border-[#FFF5E1]/8 bg-[#22211E] p-4">
                  <div className="flex items-center gap-2.5 text-xs font-medium text-[#A6A095]">
                    <KeyRound className="h-3.5 w-3.5 text-[#FFD580]" />
                    <span>本机安全指纹</span>
                  </div>
                  <div className="mt-1.5 font-mono text-xs tracking-wider text-[#F5F2EC] tabular-nums">
                    {identity.fingerprint}
                  </div>
                </div>
              )}

              {/* Version tap row (7 consecutive taps unlocks Developer Mode) */}
              <motion.button
                type="button"
                whileTap={{scale: 0.985}}
                onClick={handleVersionTap}
                className="flex w-full min-h-[52px] items-center justify-between rounded-2xl border border-[#FFF5E1]/8 bg-[#22211E] px-4 py-3 text-left transition-colors hover:bg-[#2A2824]"
              >
                <span className="text-sm text-[#A6A095]">版本号</span>
                <div className="flex items-center gap-2">
                  <AnimatePresence mode="wait">
                    {tapHint && (
                      <motion.span
                        key={tapHint}
                        initial={{opacity: 0, x: 6}}
                        animate={{opacity: 1, x: 0}}
                        exit={{opacity: 0, x: -6}}
                        className="text-xs text-[#FFD580]"
                      >
                        {tapHint}
                      </motion.span>
                    )}
                  </AnimatePresence>
                  <span className="font-mono text-sm font-medium text-[#F5F2EC] tabular-nums">
                    {APP_VERSION}
                  </span>
                </div>
              </motion.button>

              {devUnlocked && (
                <motion.button
                  type="button"
                  initial={{opacity: 0, y: 6}}
                  animate={{opacity: 1, y: 0}}
                  whileTap={{scale: 0.98}}
                  onClick={() => {
                    onClose();
                    onOpenDevSettings();
                  }}
                  className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#FFD580] px-4 py-3 text-sm font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0]"
                >
                  <Sliders className="h-4 w-4" />
                  <span>打开开发者设置</span>
                </motion.button>
              )}
            </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
