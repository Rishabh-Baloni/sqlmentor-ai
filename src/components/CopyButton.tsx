'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

export default function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* clipboard blocked */ } };
  return (
    <button className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-xs text-text2 hover:text-text" onClick={copy} aria-label={`${label} SQL`}>
      {copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : label}
    </button>
  );
}
