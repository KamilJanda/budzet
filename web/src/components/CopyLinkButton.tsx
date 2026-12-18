import { useState } from "react";
import { Check, Link2 } from "lucide-react";

interface CopyLinkButtonProps {
  url?: string;
  label?: string;
  compact?: boolean;
  title?: string;
}

export function CopyLinkButton({
  url,
  label = "Kopiuj link",
  compact = false,
  title = "Skopiuj bezpośredni link do tego widoku",
}: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const target = url ?? window.location.href;
    try {
      await navigator.clipboard.writeText(target);
      setCopied(true);
    } catch {
      // Fallback for file:// or restricted clipboard contexts
      const ta = document.createElement("textarea");
      ta.value = target;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopied(true);
      } finally {
        document.body.removeChild(ta);
      }
    }
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-lg border font-medium transition ${
        compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs shadow-xs"
      } ${
        copied
          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
          : "border-slate-200 bg-white text-slate-700 hover:border-sky-300 hover:text-sky-700"
      }`}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
      <span>{copied ? "Skopiowano!" : label}</span>
    </button>
  );
}
