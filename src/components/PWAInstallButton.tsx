import React, {useState} from 'react';
import {Download, Share, WifiOff, X} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({compact = false}) => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <motion.button
        type="button"
        whileTap={{scale: 0.96}}
        onClick={() => void install()}
        className={`flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[#FFD580]/25 bg-[#2C2415] text-xs font-medium text-[#FFD580] transition-colors hover:bg-[#3A2F1B] whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2' : 'w-full px-4 py-2.5'
        }`}
      >
        <Download className="h-3.5 w-3.5" />
        <span>安装到桌面</span>
      </motion.button>
    );
  }

  if (isIOS) {
    return (
      <>
        <motion.button
          type="button"
          whileTap={{scale: 0.96}}
          onClick={() => setShowIOSGuide(true)}
          className={`flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-[#FFF5E1]/10 bg-[#23221F] text-xs font-medium text-[#F5F2EC] transition-colors hover:bg-[#2D2B27] whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-2' : 'w-full px-4 py-2.5'
          }`}
        >
          <Share className="h-3.5 w-3.5 text-[#FFD580]" />
          <span>添加到主屏幕</span>
        </motion.button>

        <AnimatePresence>
          {showIOSGuide && (
            <motion.div
              initial={{opacity: 0}}
              animate={{opacity: 1}}
              exit={{opacity: 0}}
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-4 backdrop-blur-sm sm:items-center"
              onClick={() => setShowIOSGuide(false)}
            >
              <motion.div
                initial={{opacity: 0, y: 24, scale: 0.97}}
                animate={{opacity: 1, y: 0, scale: 1}}
                exit={{opacity: 0, y: 20, scale: 0.97}}
                transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-3xl border border-[#FFF5E1]/10 bg-[#1E1D1A] p-6 shadow-2xl"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-[#F5F2EC]">安装直连信使</h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-[#A6A095] hover:bg-white/6 hover:text-[#F5F2EC]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <ol className="mt-4 space-y-2.5 text-sm leading-relaxed text-[#CFC8BC]">
                  <li>1. 点击 Safari 底部工具栏的「分享」图标。</li>
                  <li>2. 向下滑动并选择「添加到主屏幕」。</li>
                  <li>3. 点击右上角「添加」，即可全屏启动并离线查阅历史消息。</li>
                </ol>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-5 w-full min-h-[44px] rounded-2xl bg-[#FFD580] text-sm font-semibold text-[#1C1504] transition-colors hover:bg-[#FFE0A0]"
                >
                  我知道了
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          initial={{opacity: 0, y: -12}}
          animate={{opacity: 1, y: 0}}
          exit={{opacity: 0, y: -12}}
          transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
          className="flex items-center justify-center gap-2 border-b border-[#FFD580]/20 bg-[#2C2415] px-4 py-2 text-xs text-[#FFD580]"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>当前处于离线状态，仍可浏览本地聊天记录</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
