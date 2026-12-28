import React, {useState} from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {Check, Copy} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';

interface MarkdownMessageProps {
  content: string;
}

const CodeBlock: React.FC<{className?: string; children: React.ReactNode}> = ({
  className,
  children,
}) => {
  const [copied, setCopied] = useState(false);
  const match = /language-([\w+-]+)/.exec(className || '');
  const language = match ? match[1] : 'code';
  const rawCode = String(children).replace(/\n$/, '');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-2xl border border-[#FFF5E1]/10 bg-[#141311]">
      <div className="flex items-center justify-between border-b border-[#FFF5E1]/8 bg-[#1C1B18] px-3.5 py-2">
        <span className="font-mono text-xs text-[#A6A095]">{language}</span>
        <motion.button
          type="button"
          whileTap={{scale: 0.94}}
          onClick={handleCopy}
          className="flex min-h-[28px] items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[#A6A095] transition-colors hover:bg-white/6 hover:text-[#FFD580] whitespace-nowrap shrink-0"
        >
          <AnimatePresence mode="wait" initial={false}>
            {copied ? (
              <motion.span
                key="copied"
                initial={{opacity: 0, scale: 0.85}}
                animate={{opacity: 1, scale: 1}}
                exit={{opacity: 0, scale: 0.85}}
                transition={{duration: 0.14}}
                className="flex items-center gap-1 text-[#FFD580]"
              >
                <Check className="h-3.5 w-3.5" />
                已复制
              </motion.span>
            ) : (
              <motion.span
                key="copy"
                initial={{opacity: 0, scale: 0.85}}
                animate={{opacity: 1, scale: 1}}
                exit={{opacity: 0, scale: 0.85}}
                transition={{duration: 0.14}}
                className="flex items-center gap-1"
              >
                <Copy className="h-3.5 w-3.5" />
                复制
              </motion.span>
            )}
          </AnimatePresence>
        </motion.button>
      </div>
      <div className="m3-scroll overflow-x-auto p-3.5">
        <pre className="m-0 font-mono text-[13px] leading-relaxed text-[#EFECE6]">
          <code>{rawCode}</code>
        </pre>
      </div>
    </div>
  );
};

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({content}) => {
  return (
    <div className="md-prose text-[#F5F2EC]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({href, children}) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          pre: ({children}) => <>{children}</>,
          code: ({className, children, ...props}) => {
            const text = String(children);
            const isBlock = Boolean(className) || text.includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};
