import React, {useState} from 'react';
import {CheckCircle2, Download, FileText, Pause, Play, AlertCircle} from 'lucide-react';
import {motion} from 'motion/react';
import {FileMetadata} from '../types';
import {formatBytes} from '../services/crypto';
import {getFileBlob} from '../services/storage';
import {TiltSurface} from './TiltSurface';

interface FileTransferCardProps {
  file: FileMetadata;
  direction: 'in' | 'out';
  onTogglePause: (fileId: string) => void;
}

export const FileTransferCard: React.FC<FileTransferCardProps> = ({
  file,
  direction,
  onTogglePause,
}) => {
  const [downloading, setDownloading] = useState(false);

  const ratio =
    file.totalChunks > 0 ? Math.min(1, file.transferredChunks / file.totalChunks) : 0;
  const percent = Math.round(ratio * 100);

  const handleDownload = async () => {
    if (!file.blobKey || downloading) return;
    setDownloading(true);
    try {
      const record = await getFileBlob(file.blobKey);
      if (!record) return;
      const url = URL.createObjectURL(record.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = record.name || file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    } finally {
      setDownloading(false);
    }
  };

  const statusText = (() => {
    switch (file.status) {
      case 'completed':
        return direction === 'out' ? '已发送' : '已接收';
      case 'paused':
        return '已暂停';
      case 'failed':
        return '传输中断';
      case 'transferring':
        return direction === 'out' ? '发送中' : '接收中';
      default:
        return '等待传输';
    }
  })();

  return (
    <TiltSurface maxDeg={6} shiftPx={2.5} className="w-full max-w-sm rounded-2xl">
      <motion.div
        layout
        initial={{opacity: 0, y: 8, scale: 0.98}}
        animate={{opacity: 1, y: 0, scale: 1}}
        transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
        className="w-full rounded-2xl border border-[#FFF5E1]/10 bg-[#1F1E1B] p-3.5"
      >
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2C2415] text-[#FFD580]">
          {file.status === 'completed' ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : file.status === 'failed' ? (
            <AlertCircle className="h-5 w-5 text-[#F87171]" />
          ) : (
            <FileText className="h-5 w-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-[#F5F2EC]" title={file.name}>
            {file.name}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#A6A095] tabular-nums">
            <span>{formatBytes(file.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{statusText}</span>
            {file.status !== 'completed' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#FFD580]">{percent}%</span>
              </>
            )}
          </div>
        </div>

        <div className="shrink-0">
          {file.status === 'completed' && file.blobKey ? (
            <motion.button
              type="button"
              whileTap={{scale: 0.92}}
              onClick={handleDownload}
              disabled={downloading}
              aria-label="保存文件"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFD580] text-[#1C1504] transition-colors hover:bg-[#FFE0A0] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
            </motion.button>
          ) : file.status === 'transferring' || file.status === 'paused' ? (
            <motion.button
              type="button"
              whileTap={{scale: 0.92}}
              onClick={() => onTogglePause(file.fileId)}
              aria-label={file.status === 'paused' ? '继续传输' : '暂停传输'}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2D2B27] text-[#F5F2EC] transition-colors hover:bg-[#383530]"
            >
              {file.status === 'paused' ? (
                <Play className="h-4 w-4 text-[#FFD580]" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
            </motion.button>
          ) : null}
        </div>
      </div>

      {/* Compositor-only scaleX smooth progress bar */}
      {file.status !== 'completed' && (
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/8">
          <motion.div
            className={`h-full w-full origin-left rounded-full ${
              file.status === 'failed'
                ? 'bg-[#F87171]'
                : file.status === 'paused'
                ? 'bg-[#A6A095]'
                : 'bg-[#FFD580]'
            }`}
            initial={{scaleX: 0}}
            animate={{scaleX: ratio}}
            transition={{duration: 0.18, ease: 'easeOut'}}
          />
        </div>
      )}
      </motion.div>
    </TiltSurface>
  );
};
