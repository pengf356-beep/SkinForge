import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { QUALITY_BADGE } from "../App";
import type { CnHero, CnSkin } from "../types";
import { RarityGemIcon } from "./HextechIcons";

interface SkinGalleryModalProps {
  hero: CnHero;
  baseSkin: CnSkin;
  chromas: CnSkin[];
  initialSkin: CnSkin;
  appliedSkinId: number | null;
  applying: boolean;
  onApply: (skin: CnSkin) => Promise<void>;
  onClose: () => void;
}

export function SkinGalleryModal({
  hero,
  baseSkin,
  chromas,
  initialSkin,
  appliedSkinId,
  applying,
  onApply,
  onClose,
}: SkinGalleryModalProps) {
  const variants: CnSkin[] = [baseSkin, ...chromas];
  const initialIdx = Math.max(
    0,
    variants.findIndex((v) => v.skinId === initialSkin.skinId),
  );
  const [index, setIndex] = useState(initialIdx);
  const [zoomed, setZoomed] = useState(false);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);

  const selected = variants[index] ?? baseSkin;
  const isSelectedApplied = appliedSkinId === selected.skinId;
  const badge = QUALITY_BADGE[baseSkin.quality];

  useEffect(() => {
    setZoomed(false);
    activeThumbRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft") {
        setIndex((i) => (i - 1 + variants.length) % variants.length);
      } else if (e.key === "ArrowRight") {
        setIndex((i) => (i + 1) % variants.length);
      } else if (e.key === "Enter" && !applying && !isSelectedApplied) {
        void onApply(selected);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, variants.length, applying, isSelectedApplied, onApply, selected]);

  const step = (delta: number) => {
    setIndex((i) => (i + delta + variants.length) % variants.length);
  };

  const ambientBackdrop = selected.artUrl ?? baseSkin.artUrl;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/82 p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-vinci-modal flex h-[min(690px,91vh)] w-[min(960px,95vw)] flex-col overflow-hidden rounded-2xl border border-[#c89b3c]/35 bg-[#090d16] shadow-[0_28px_80px_-12px_rgba(0,0,0,0.92),0_0_40px_-12px_rgba(200,155,60,0.22)]">
        {/* Top Theater Header */}
        <div className="relative z-10 flex items-center justify-between border-b border-white/[0.07] bg-[#0d1320]/95 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#e2c278]" />
            {badge && (
              <span
                className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${badge.cls}`}
              >
                <RarityGemIcon className={`h-2.5 w-2.5 ${badge.dot}`} />
                {badge.label}
              </span>
            )}
            <div className="min-w-0 truncate">
              <span className="font-display text-sm font-bold text-[#fbf6ea]">
                {selected.name}
              </span>
              <span className="ml-2.5 text-xs text-slate-400">
                {hero.name} · {selected.isChroma ? "炫彩高清立绘" : "官方原画壁纸"}
              </span>
            </div>
            <span className="font-mono-num shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-[#e2c278]">
              {index + 1} / {variants.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                zoomed
                  ? "border-[#c89b3c]/55 bg-[#c89b3c]/20 text-[#fbf3db]"
                  : "border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:text-white"
              }`}
              title="点击切换原画缩放"
            >
              {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
              {zoomed ? "100%" : "放大细节"}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-transparent p-1.5 text-slate-400 transition hover:border-white/10 hover:bg-white/[0.05] hover:text-white"
              title="关闭 (ESC)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Ambient Stage */}
        <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-[#06090f] p-6">
          {/* Ambient Blurred Color Bleed */}
          {ambientBackdrop && (
            <img
              src={ambientBackdrop}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-115 object-cover opacity-28 blur-3xl transition-all duration-500"
            />
          )}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_18%,rgba(6,9,15,0.86)_85%)]" />

          {variants.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => step(-1)}
                className="absolute left-4 z-20 rounded-full border border-white/15 bg-[#090d16]/85 p-2.5 text-slate-200 shadow-xl backdrop-blur-md transition hover:scale-105 hover:border-[#d4af5f] hover:text-[#fbf3db]"
                title="上一个 (←)"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={() => step(1)}
                className="absolute right-4 z-20 rounded-full border border-white/15 bg-[#090d16]/85 p-2.5 text-slate-200 shadow-xl backdrop-blur-md transition hover:scale-105 hover:border-[#d4af5f] hover:text-[#fbf3db]"
                title="下一个 (→)"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}

          {selected.artUrl ? (
            <img
              key={selected.skinId}
              src={selected.artUrl}
              alt={selected.name}
              onClick={() => setZoomed((z) => !z)}
              className={`relative z-10 max-h-full max-w-full select-none rounded-xl object-contain drop-shadow-[0_22px_50px_rgba(0,0,0,0.88)] transition-transform duration-300 ease-out ${
                selected.isChroma
                  ? "h-[400px]"
                  : "max-h-[465px] ring-1 ring-white/12"
              } ${zoomed ? "scale-[1.58] cursor-zoom-out" : "scale-100 cursor-zoom-in"}`}
            />
          ) : (
            <div className="relative z-10 text-sm text-slate-500">该皮肤暂无官方预览原画</div>
          )}

          <div className="pointer-events-none absolute bottom-3.5 left-4 z-20 flex items-center gap-2 rounded-lg border border-white/10 bg-[#06090f]/75 px-3 py-1 text-[11px] text-slate-300 backdrop-blur-md">
            <span>← / → 切换分支</span>
            <span className="text-slate-600">·</span>
            <span>点击画面放大</span>
            <span className="text-slate-600">·</span>
            <span>Enter 快速套用</span>
          </div>
        </div>

        {/* Bottom Filmstrip Carousel & Forged Apply CTA */}
        <div className="relative z-10 flex flex-col gap-3 border-t border-white/[0.07] bg-[#0d1320]/95 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
            {variants.map((item, idx) => {
              const active = idx === index;
              const isApplied = item.skinId === appliedSkinId;
              const shortLabel = item.isChroma
                ? item.name.replace(baseSkin.name, "").trim() || item.name
                : "基础原画";

              return (
                <button
                  key={item.skinId}
                  ref={active ? activeThumbRef : null}
                  type="button"
                  onClick={() => setIndex(idx)}
                  className={`flex shrink-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-left transition-all ${
                    active
                      ? "border-[#d4af5f] bg-gradient-to-b from-[#c89b3c]/24 to-[#c89b3c]/10 text-[#fbf3db] shadow-[0_0_16px_-4px_rgba(200,155,60,0.4)]"
                      : "border-white/10 bg-[#070a10]/80 text-slate-300 hover:border-white/25 hover:bg-white/[0.05]"
                  }`}
                  title={item.name}
                >
                  {item.artUrl ? (
                    <img
                      src={item.artUrl}
                      alt={item.name}
                      className="h-9 w-9 rounded-lg border border-white/10 bg-[#05070b] object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-[10px]">
                      {item.isChroma ? "炫彩" : "原皮"}
                    </div>
                  )}
                  <div className="max-w-28">
                    <div className="truncate text-xs font-semibold">{shortLabel}</div>
                    <div className="text-[10px] text-slate-500">
                      {item.isChroma ? `炫彩 #${idx}` : "主皮肤"}
                    </div>
                  </div>
                  {isApplied && (
                    <span
                      className="ml-0.5 h-2 w-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                      title="当前已武装"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={applying || isSelectedApplied}
            onClick={() => void onApply(selected)}
            className={`flex shrink-0 items-center justify-center gap-2 rounded-xl px-6 py-2.5 text-sm font-bold tracking-wide transition ${
              isSelectedApplied
                ? "cursor-default border border-emerald-400/45 bg-emerald-500/15 text-emerald-300"
                : "hex-btn-gold disabled:opacity-55"
            }`}
          >
            {applying ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                正在写入换肤...
              </>
            ) : isSelectedApplied ? (
              <>
                <Check className="h-4 w-4 stroke-[2.5]" />
                当前已武装
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                套用此{selected.isChroma ? "炫彩" : "皮肤"}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
