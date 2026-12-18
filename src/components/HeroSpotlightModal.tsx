import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, Sparkles, X } from "lucide-react";

import type { ChampionSwap, CnHero } from "../types";

interface HeroSpotlightModalProps {
  heroes: CnHero[];
  pickedHeroId: number | null;
  currentChampSelectId: number | null;
  swapByChar: Map<string, ChampionSwap>;
  compact: boolean;
  onSelect: (heroId: number) => void;
  onClose: () => void;
}

export function HeroSpotlightModal({
  heroes,
  pickedHeroId,
  currentChampSelectId,
  swapByChar,
  compact,
  onSelect,
  onClose,
}: HeroSpotlightModalProps) {
  const [query, setQuery] = useState("");
  const [onlySwapped, setOnlySwapped] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const activeSwapCount = useMemo(() => {
    let n = 0;
    for (const sw of swapByChar.values()) {
      if (sw.active) n += 1;
    }
    return n;
  }, [swapByChar]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return heroes.filter((h) => {
      const sw = swapByChar.get(h.alias.toLowerCase());
      if (onlySwapped && !sw?.active) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.title.toLowerCase().includes(q) ||
        h.alias.toLowerCase().includes(q) ||
        h.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [heroes, query, onlySwapped, swapByChar]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-3 sm:p-6 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-lg-pop lg-sheet flex flex-col overflow-hidden rounded-[30px] ${
          compact
            ? "h-[min(560px,88vh)] w-full"
            : "h-[min(600px,84vh)] w-[min(860px,92vw)]"
        }`}
      >
        {/* Top Floating Search & Swapped Filter Bar */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-white/15 px-4 py-3.5 sm:px-5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/60" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && filtered.length > 0) {
                  onSelect(filtered[0].id);
                  onClose();
                }
              }}
              placeholder="搜英雄名 / 称号 / 拼音首字母（回车直达）..."
              className="lg-well w-full rounded-full py-2 pl-10 pr-8 text-xs text-white placeholder:text-white/50 outline-none transition focus:border-white/45"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlySwapped((v) => !v)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition ${
              onlySwapped ? "lg-cta" : "lg-tile text-white/80 hover:text-white"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>已换肤</span>
            <span className="font-mono-num opacity-85">{activeSwapCount}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="lg-tile flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/75 transition hover:bg-white/15 hover:text-white"
            title="关闭 (ESC)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Squircle Avatar Matrix */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
          {filtered.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center gap-2 text-xs text-white/60">
              <p>{onlySwapped ? "当前还没有已配置换肤的英雄" : "没有找到匹配的英雄"}</p>
              {(onlySwapped || query) && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlySwapped(false);
                    setQuery("");
                  }}
                  className="lg-pill rounded-full px-3.5 py-1.5 text-white hover:border-white/50"
                >
                  显示全部英雄
                </button>
              )}
            </div>
          ) : (
            <div
              className={`grid gap-2 ${
                compact
                  ? "grid-cols-3"
                  : "grid-cols-4 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8"
              }`}
            >
              {filtered.map((hero) => {
                const selected = hero.id === pickedHeroId;
                const isLivePick = currentChampSelectId === hero.id;
                const swapped = swapByChar.get(hero.alias.toLowerCase())?.active ?? false;

                return (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => {
                      onSelect(hero.id);
                      onClose();
                    }}
                    className={`group relative flex flex-col items-center gap-1.5 rounded-2xl p-2 text-center transition-all ${
                      selected
                        ? "lg-cta"
                        : isLivePick
                          ? "border border-cyan-300/60 bg-cyan-400/20 shadow-[0_0_18px_-4px_rgba(103,232,249,0.5)]"
                          : "hover:bg-white/10"
                    }`}
                  >
                    <div className="relative h-12 w-12 overflow-hidden rounded-[15px] border border-white/25 bg-black/30 shadow-md">
                      {hero.portraitUrl ? (
                        <img
                          src={hero.portraitUrl}
                          alt={hero.name}
                          loading="lazy"
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-108"
                        />
                      ) : (
                        <div className="h-full w-full bg-white/10" />
                      )}

                      {swapped && (
                        <span
                          className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400 text-[#051b14] shadow"
                          title="已换肤"
                        >
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>

                    <div className="w-full truncate text-[11px] font-medium text-white/95">
                      {hero.name}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
