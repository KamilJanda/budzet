import { useState } from "react";
import { Check, Copy, ExternalLink, Mail } from "lucide-react";

// XOR-obfuscated char codes so the raw address never appears in static HTML/JS bundles
const CONTACT_CODES = [
  68, 84, 83, 93, 91, 4, 88, 81, 67, 87, 65, 76, 68, 5, 82, 84, 72, 3, 75, 93, 107, 66, 75, 70, 65,
  69, 4, 72, 74, 75,
];

function decodeContact(): string {
  return CONTACT_CODES.map((n, i) => String.fromCharCode(n ^ (37 + (i % 7)))).join("");
}

export function Footer() {
  const [revealed, setRevealed] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleReveal = () => {
    setRevealed(decodeContact());
  };

  const handleCopy = async () => {
    if (!revealed) return;
    try {
      await navigator.clipboard.writeText(revealed);
      setCopied(true);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = revealed;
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
    <footer className="mt-10 border-t border-slate-200/90 bg-white/80">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-slate-500 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-medium text-slate-700">© 2026 Artur Stępień</span>
          <span className="text-slate-300">•</span>
          <span>
            Udostępniono na{" "}
            <a
              href="https://github.com/Muczachan/budzet/blob/main/LICENSE"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2 hover:text-sky-700 hover:decoration-sky-300"
            >
              licencji MIT
              <ExternalLink className="h-3 w-3" />
            </a>
          </span>
          <span className="text-slate-300">•</span>
          <a
            href="https://github.com/Muczachan/budzet"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-slate-600 hover:text-sky-700"
          >
            Kod źródłowy (GitHub)
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>

        <div className="flex items-center gap-2">
          {revealed ? (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700">
              <Mail className="h-3.5 w-3.5 text-sky-600" />
              <a
                href={`mai${"lto:"}${revealed}`}
                className="font-mono text-[11.5px] font-medium text-sky-700 hover:underline"
              >
                {revealed}
              </a>
              <button
                type="button"
                onClick={() => void handleCopy()}
                title="Kopiuj adres e-mail"
                className="ml-1 rounded p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleReveal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:border-sky-300 hover:text-sky-700"
              title="Kliknij, aby wyświetlić adres e-mail do kontaktu"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Kontakt (pokaż e-mail)</span>
            </button>
          )}
        </div>
      </div>
    </footer>
  );
}
