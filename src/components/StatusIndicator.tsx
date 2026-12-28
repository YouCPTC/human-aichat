import React from 'react';
import {AnimatePresence, motion} from 'motion/react';
import {ConnectionStatus} from '../types';

interface StatusIndicatorProps {
  status: ConnectionStatus;
}

const STATUS_META: Record<
  ConnectionStatus,
  {label: string; dotColor: string; textColor: string}
> = {
  connected: {
    label: '已连接',
    dotColor: 'bg-[#4ADE80]',
    textColor: 'text-[#D1FAE5]',
  },
  connecting: {
    label: '连接中',
    dotColor: 'bg-[#FFD580]',
    textColor: 'text-[#FFD580]',
  },
  disconnected: {
    label: '未连接',
    dotColor: 'bg-[#F87171]',
    textColor: 'text-[#A6A095]',
  },
};

export const StatusIndicator: React.FC<StatusIndicatorProps> = ({status}) => {
  const meta = STATUS_META[status];

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 whitespace-nowrap shrink-0 text-xs font-medium"
    >
      <span className="relative flex h-2.5 w-2.5 items-center justify-center">
        {status === 'connecting' && (
          <motion.span
            className="absolute inset-0 rounded-full bg-[#FFD580]"
            initial={{scale: 0.9, opacity: 0.7}}
            animate={{scale: 2.1, opacity: 0}}
            transition={{duration: 1.3, repeat: Infinity, ease: 'easeOut'}}
          />
        )}
        <motion.span
          key={status}
          initial={{scale: 0.6, opacity: 0.5}}
          animate={{scale: 1, opacity: 1}}
          transition={{duration: 0.18, ease: [0.16, 1, 0.3, 1]}}
          className={`relative h-2.5 w-2.5 rounded-full ${meta.dotColor}`}
        />
      </span>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={status}
          initial={{opacity: 0, y: -3}}
          animate={{opacity: 1, y: 0}}
          exit={{opacity: 0, y: 3}}
          transition={{duration: 0.15}}
          className={meta.textColor}
        >
          {meta.label}
        </motion.span>
      </AnimatePresence>
    </div>
  );
};
