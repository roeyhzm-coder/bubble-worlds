import { useId, useState, type ReactNode, type SyntheticEvent } from "react";
import { ViewportModal } from "./ViewportModal";

type LineKind = "heading" | "numbered" | "bullet" | "text";

function lineKind(line: string, firstInBlock: boolean): LineKind {
  if (/^\s*•/.test(line)) return "bullet";
  if (/^\s*\d+\.\s/.test(line)) return "numbered";
  return firstInBlock && /[:?]$/.test(line.trim()) ? "heading" : "text";
}

/**
 * Plain text with light structure: blank lines split blocks, a block's first line ending in
 * ":" or "?" is its heading, and "1." / "•" lines get hanging indents. Line breaks are kept.
 */
export function HelpText({ text }: { text: string }) {
  return (
    <div className="space-y-4 text-[14px] leading-relaxed text-slate-700">
      {text.split(/\n\s*\n/).map((block, blockIndex) => (
        <div key={blockIndex} className="space-y-1.5">
          {block.split("\n").map((line, index) => {
            const kind = lineKind(line, index === 0);
            const content = line.trim();
            if (kind === "heading")
              return (
                <h4 key={index} className="text-[14px] font-extrabold text-slate-900">
                  {content}
                </h4>
              );
            if (kind === "numbered" || kind === "bullet") {
              const split = content.search(/\s/);
              return (
                <div key={index} className={`flex gap-2 ${kind === "bullet" ? "ps-4" : ""}`}>
                  <span aria-hidden={kind === "bullet"} className="shrink-0 font-extrabold text-indigo-500">
                    {content.slice(0, split)}
                  </span>
                  <span className="min-w-0 break-words">{content.slice(split + 1)}</span>
                </div>
              );
            }
            return (
              <p key={index} className={`break-words ${/^\s{2,}/.test(line) ? "ps-6" : ""}`}>
                {content}
              </p>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** React events bubble out of portals: without this, a swipe in the dialog would switch tabs. */
const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * Subtle "?" button (or a labeled pill) that opens a read-only RTL dialog. Closes on outside
 * click, the X button or Esc (ViewportModal). Pass `body` for structured text or `children`.
 */
export function HelpPopover({
  title,
  body,
  children,
  label,
  ariaLabel,
  tone = "light",
}: {
  title: string;
  body?: string;
  children?: ReactNode;
  /** Shown next to the "?" as a compact pill; without it the trigger is a round icon button. */
  label?: string;
  ariaLabel?: string;
  tone?: "light" | "dark";
}) {
  const titleId = useId();
  const [open, setOpen] = useState(false);
  // Mounted on first use (then kept for the exit animation): long lists hold many triggers.
  const [used, setUsed] = useState(false);
  const mark =
    tone === "dark"
      ? "border-white/30 text-white/80 group-hover:bg-white/15"
      : "border-slate-300 bg-white text-slate-500 group-hover:border-indigo-300 group-hover:text-indigo-600";
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          setUsed(true);
          setOpen(true);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ?? (label ? undefined : `הסבר: ${title}`)}
        title={label ? undefined : "הסבר"}
        className={
          label
            ? "group inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-slate-200 bg-white ps-1.5 pe-2.5 text-[11px] font-extrabold text-slate-600 hover:bg-slate-50 active:scale-95"
            : "group grid h-9 w-8 shrink-0 place-items-center active:scale-95"
        }
      >
        <span
          aria-hidden="true"
          className={`grid h-5 w-5 place-items-center rounded-full border text-[11px] font-extrabold leading-none ${mark}`}
        >
          ?
        </span>
        {label}
      </button>
      {used && (
        <span className="contents" onClick={stop} onTouchStart={stop} onTouchEnd={stop}>
          <ViewportModal open={open} onClose={() => setOpen(false)} titleId={titleId} title={title}>
            {body !== undefined ? <HelpText text={body} /> : children}
          </ViewportModal>
        </span>
      )}
    </>
  );
}
