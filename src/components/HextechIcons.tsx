import type { SVGProps } from "react";

export function SkinForgeCrestIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true" {...props}>
      <defs>
        <linearGradient id="skinforge-gold-grad" x1="4" y1="2" x2="24" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FBF3DB" />
          <stop offset="48%" stopColor="#D4AF5F" />
          <stop offset="100%" stopColor="#8F6B23" />
        </linearGradient>
        <linearGradient id="skinforge-cyan-grad" x1="9" y1="7" x2="19" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B6F6FC" />
          <stop offset="100%" stopColor="#0AC8B9" />
        </linearGradient>
      </defs>
      {/* Outer Hextech Shield */}
      <path
        d="M14 2L24.5 7.2V16.6C24.5 21.4 19.9 24.9 14 26.5C8.1 24.9 3.5 21.4 3.5 16.6V7.2L14 2Z"
        fill="#0B111D"
        stroke="url(#skinforge-gold-grad)"
        strokeWidth="1.5"
      />
      {/* Inner Bevel Chevron */}
      <path
        d="M14 5.2L21.3 8.8V16C21.3 19.4 18.1 22.1 14 23.4C9.9 22.1 6.7 19.4 6.7 16V8.8L14 5.2Z"
        stroke="url(#skinforge-gold-grad)"
        strokeOpacity="0.45"
        strokeWidth="0.9"
      />
      {/* Arcane Hextech Crystal Core */}
      <path
        d="M14 8.2L18.2 13.8L14 19.8L9.8 13.8L14 8.2Z"
        fill="url(#skinforge-cyan-grad)"
        fillOpacity="0.24"
        stroke="url(#skinforge-cyan-grad)"
        strokeWidth="1.25"
      />
      <circle cx="14" cy="13.9" r="1.55" fill="#CCFBF1" />
    </svg>
  );
}

export function LaneIcon({
  lane,
  className = "h-3.5 w-3.5",
}: {
  lane: string;
  className?: string;
}) {
  switch (lane) {
    case "top":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path d="M2.5 2.5H13.5L11.2 4.8H4.8V11.2L2.5 13.5V2.5Z" fill="currentColor" />
          <path
            d="M13.5 13.5H4.8L6.8 11.5H11.5V6.8L13.5 4.8V13.5Z"
            fill="currentColor"
            fillOpacity="0.26"
          />
          <rect x="6.6" y="6.6" width="2.8" height="2.8" fill="currentColor" fillOpacity="0.3" />
        </svg>
      );
    case "jungle":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M3.2 13.2C3.5 8.8 5.4 5.4 8 2.4C7.6 6.2 8.7 9.4 10.6 12.2L8 13.6L5.4 12.2C4.6 12.7 3.9 13 3.2 13.2Z"
            fill="currentColor"
          />
          <path
            d="M12.8 13.2C12.5 9.5 11.2 6.6 9.5 4.3C9.8 6.8 9.4 8.9 8.5 10.6L11 12.8L12.8 13.2Z"
            fill="currentColor"
            fillOpacity="0.45"
          />
        </svg>
      );
    case "mid":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 2.5H10.2L8.3 4.4H4.4V8.3L2.5 10.2V2.5Z"
            fill="currentColor"
            fillOpacity="0.26"
          />
          <path
            d="M13.5 13.5H5.8L7.7 11.6H11.6V7.7L13.5 5.8V13.5Z"
            fill="currentColor"
            fillOpacity="0.26"
          />
          <path d="M11.9 2.5H13.5V4.1L4.1 13.5H2.5V11.9L11.9 2.5Z" fill="currentColor" />
        </svg>
      );
    case "adc":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M2.5 2.5H11.2L9.2 4.5H4.5V9.2L2.5 11.2V2.5Z"
            fill="currentColor"
            fillOpacity="0.26"
          />
          <path d="M13.5 13.5H2.5L4.8 11.2H11.2V4.8L13.5 2.5V13.5Z" fill="currentColor" />
          <rect x="6.6" y="6.6" width="2.8" height="2.8" fill="currentColor" fillOpacity="0.3" />
        </svg>
      );
    case "support":
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M8 2.4L10.3 5.2L14 4.4L11.8 8.2L13 11.2L9.8 10.4L8 13.6L6.2 10.4L3 11.2L4.2 8.2L2 4.4L5.7 5.2L8 2.4Z"
            fill="currentColor"
          />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
          <path
            d="M8 1.8L14.2 8L8 14.2L1.8 8L8 1.8ZM8 4.6L4.6 8L8 11.4L11.4 8L8 4.6Z"
            fill="currentColor"
          />
        </svg>
      );
  }
}

export function RarityGemIcon({ className = "h-2.5 w-2.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 12 12" fill="none" className={className} aria-hidden="true">
      <path d="M6 1L10.6 6L6 11L1.4 6L6 1Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="6" cy="6" r="1.35" fill="currentColor" />
    </svg>
  );
}

export function HexSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  accent?: "gold" | "cyan";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full border transition-all duration-200 ${
        checked
          ? "border-white/55 bg-gradient-to-r from-emerald-400/65 to-cyan-400/65 shadow-[inset_0_1px_1px_rgba(255,255,255,0.6),0_0_14px_-2px_rgba(52,211,153,0.55)]"
          : "border-white/20 bg-black/30 shadow-inner hover:border-white/35"
      }`}
    >
      <span
        className={`inline-block h-[18px] w-[18px] rounded-full transition-transform duration-200 ${
          checked
            ? "translate-x-[20px] bg-white shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
            : "translate-x-[2px] bg-white/65"
        }`}
      />
    </button>
  );
}
