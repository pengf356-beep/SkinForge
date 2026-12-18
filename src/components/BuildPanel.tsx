import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Coins,
  Loader2,
  PackageCheck,
  RefreshCw,
  Swords,
  X,
  Zap,
} from "lucide-react";

import {
  api,
  LANE_LABEL,
  LANE_LIST,
  type ChampionBuild,
  type CnHero,
  type ItemSetBlockInput,
  type RuneBuild,
  type StaticMetaAssets,
} from "../types";
import { LaneIcon } from "./HextechIcons";

interface BuildPanelProps {
  hero: CnHero;
  heroes: CnHero[];
  staticMeta: StaticMetaAssets | null;
  preferredLane: string | null;
  opggRegion: string;
  lcuConnected: boolean;
  onNotify: (msg: string, kind?: "info" | "ok" | "err") => void;
  onSelectHero: (heroId: number, lane?: string) => void;
  onClose: () => void;
}

const TIER_LABEL: Record<number, string> = {
  0: "OP",
  1: "T1",
  2: "T2",
  3: "T3",
  4: "T4",
  5: "T5",
};

const SKILL_CELL: Record<string, string> = {
  Q: "border-sky-300/65 bg-sky-400/30 text-white shadow-[0_0_10px_-2px_rgba(56,189,248,0.55)]",
  W: "border-emerald-300/65 bg-emerald-400/30 text-white shadow-[0_0_10px_-2px_rgba(52,211,153,0.55)]",
  E: "border-amber-200/70 bg-amber-400/30 text-white shadow-[0_0_10px_-2px_rgba(251,191,36,0.55)]",
  R: "border-rose-300/75 bg-rose-500/40 text-white shadow-[0_0_12px_-2px_rgba(244,63,94,0.65)]",
};

export function fmtPct(v: number): string {
  if (!Number.isFinite(v) || v <= 0) return "-";
  return `${(v * 100).toFixed(1)}%`;
}

export function composeItemSetBlocks(
  build: ChampionBuild,
  selectedCoreIdx = 0,
): ItemSetBlockInput[] {
  const blocks: ItemSetBlockInput[] = [];

  if (build.starterItems.length > 0) {
    const merged: number[] = [];
    for (const s of build.starterItems.slice(0, 2)) {
      merged.push(...s.ids);
    }
    blocks.push({ title: "出门装（主推）", items: merged });
  }

  if (build.boots.length > 0) {
    const bootIds = build.boots.flatMap((b) => b.ids);
    blocks.push({ title: "鞋子选择", items: bootIds });
  }

  const chosenCore = build.coreItems[selectedCoreIdx] ?? build.coreItems[0];
  if (chosenCore) {
    blocks.push({
      title: `核心三件套（胜率 ${fmtPct(chosenCore.winRate)}）`,
      items: chosenCore.ids,
    });
  }

  const altCores = build.coreItems
    .filter((_, idx) => idx !== selectedCoreIdx)
    .flatMap((c) => c.ids);
  const lateIds = build.lastItems.flatMap((l) => l.ids);
  const situational = Array.from(new Set([...lateIds, ...altCores])).filter(
    (id) => !(chosenCore?.ids.includes(id) ?? false),
  );
  if (situational.length > 0) {
    blocks.push({ title: "后期 / 局势备选装", items: situational.slice(0, 10) });
  }

  return blocks;
}

export function BuildPanel({
  hero,
  heroes,
  staticMeta,
  preferredLane,
  opggRegion,
  lcuConnected,
  onNotify,
  onSelectHero,
  onClose,
}: BuildPanelProps) {
  const [lane, setLane] = useState<string | null>(preferredLane);
  const [build, setBuild] = useState<ChampionBuild | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedRuneIdx, setSelectedRuneIdx] = useState(0);
  const [selectedCoreIdx, setSelectedCoreIdx] = useState(0);

  const [applyingRune, setApplyingRune] = useState(false);
  const [applyingItem, setApplyingItem] = useState(false);
  const [applyingAll, setApplyingAll] = useState(false);
  const [runeDone, setRuneDone] = useState(false);
  const [itemDone, setItemDone] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    setLane(preferredLane);
    setSelectedRuneIdx(0);
    setSelectedCoreIdx(0);
    setRuneDone(false);
    setItemDone(false);
  }, [hero.id, preferredLane]);

  const fetchBuild = useCallback(
    async (targetLane: string | null, force = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getChampionBuild(hero.id, targetLane, opggRegion, force);
        setBuild(res);
        setSelectedRuneIdx(0);
        setSelectedCoreIdx(0);
        setRuneDone(false);
        setItemDone(false);
        if (force) onNotify(`已刷新 ${hero.name} 最新 OP.GG 配装`, "ok");
      } catch (e) {
        setBuild(null);
        setError(typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [hero.id, hero.name, opggRegion, onNotify],
  );

  useEffect(() => {
    void fetchBuild(lane, false);
  }, [fetchBuild, lane]);

  const heroMap = useMemo(() => {
    const map = new Map<number, CnHero>();
    for (const h of heroes) map.set(h.id, h);
    return map;
  }, [heroes]);

  const activeRune: RuneBuild | null = build?.runes[selectedRuneIdx] ?? build?.runes[0] ?? null;
  const runeInfo = (id: number) => staticMeta?.runes[String(id)];
  const itemInfo = (id: number) => staticMeta?.items[String(id)];

  const sourceLabel = build
    ? build.source === "opgg"
      ? `OP.GG ${build.region === "global" ? "全球" : "KR"}`
      : "101 攻略源"
    : "OP.GG";

  const laneLabel = build ? (LANE_LABEL[build.position] ?? build.position) : "";

  const doApplyRunes = async (): Promise<boolean> => {
    if (!build || !activeRune) {
      onNotify("暂无可应用的符文数据", "err");
      return false;
    }
    const selectedPerkIds = [
      ...activeRune.primaryRuneIds,
      ...activeRune.secondaryRuneIds,
      ...activeRune.statModIds,
    ];
    const keystoneName = runeInfo(activeRune.primaryRuneIds[0])?.name ?? "推荐符文";
    const pageName = `[SkinForge] ${hero.name}·${laneLabel} (${keystoneName})`;
    const res = await api.applyRunePage({
      name: pageName,
      primaryStyleId: activeRune.primaryStyleId,
      subStyleId: activeRune.subStyleId,
      selectedPerkIds,
    });
    setRuneDone(true);
    onNotify(`符文已写入：${res.name}`, "ok");
    return true;
  };

  const doApplyItems = async (): Promise<boolean> => {
    if (!build) {
      onNotify("暂无可同步的装备数据", "err");
      return false;
    }
    const blocks = composeItemSetBlocks(build, selectedCoreIdx);
    if (blocks.length === 0) {
      onNotify("当前英雄暂无装备方案可同步", "err");
      return false;
    }
    const res = await api.applyItemSet({
      championId: hero.id,
      championName: hero.name,
      laneLabel,
      sourceLabel,
      blocks,
    });
    setItemDone(true);
    onNotify(`装备已写入商店：${res.title}`, "ok");
    return true;
  };

  const handleApplyRunes = async () => {
    setApplyingRune(true);
    try {
      await doApplyRunes();
    } catch (e) {
      onNotify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setApplyingRune(false);
    }
  };

  const handleApplyItems = async () => {
    setApplyingItem(true);
    try {
      await doApplyItems();
    } catch (e) {
      onNotify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setApplyingItem(false);
    }
  };

  const handleApplyBoth = async () => {
    setApplyingAll(true);
    try {
      await doApplyRunes();
      await doApplyItems();
      onNotify(`已全套写入 ${hero.name} 符文 + 商店出装`, "ok");
    } catch (e) {
      onNotify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setApplyingAll(false);
    }
  };

  const activeLane = build?.position ?? lane ?? "mid";
  const normalizedSkills = useMemo(
    () => (build ? build.skillOrder.slice(0, 15).map((s) => s.trim().toUpperCase()) : []),
    [build],
  );
  const canRenderSkillMatrix =
    normalizedSkills.length > 0 &&
    normalizedSkills.every((k) => k === "Q" || k === "W" || k === "E" || k === "R");

  return (
    <div
      className="fixed inset-0 z-30 flex justify-end p-3.5 pb-20 sm:p-4 sm:pb-20"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="animate-lg-drawer lg-sheet flex h-full w-full max-w-[650px] flex-col overflow-hidden rounded-[30px]">
        {/* Top Floating Drawer Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            {hero.portraitUrl && (
              <img
                src={hero.portraitUrl}
                alt={hero.name}
                className="h-10 w-10 rounded-[13px] border border-white/35 object-cover shadow"
              />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white">{hero.name}</h2>
                {build && (build.summary.tier > 0 || build.summary.rank > 0) && (
                  <span className="font-mono-num rounded-full border border-white/30 bg-white/15 px-2 py-0.5 text-[10px] font-bold text-white">
                    {TIER_LABEL[build.summary.tier] ?? "T1"}
                    {build.summary.rank ? ` #${build.summary.rank}` : ""}
                  </span>
                )}
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/75">
                  {sourceLabel}
                </span>
              </div>

              <div className="font-mono-num mt-0.5 flex flex-wrap items-center gap-2.5 text-[11px] text-white/70">
                {build && build.summary.winRate > 0 ? (
                  <>
                    <span>
                      胜率 <strong className="text-emerald-200">{fmtPct(build.summary.winRate)}</strong>
                    </span>
                    <span>登场 {fmtPct(build.summary.pickRate)}</span>
                    {build.summary.banRate > 0 && <span>禁用 {fmtPct(build.summary.banRate)}</span>}
                    {build.summary.play > 0 && (
                      <span className="text-white/50">{build.summary.play.toLocaleString()} 场</span>
                    )}
                  </>
                ) : (
                  <span>不改动召唤师技能 · 一键写入客户端</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => void fetchBuild(activeLane, true)}
              className="lg-tile flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white disabled:opacity-40"
              title="刷新最新 OP.GG 数据"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="lg-tile flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
              title="收起抽屉 (ESC)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Lane Selector + One-Click Sync Capsules */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/12 px-5 py-2.5">
          <div className="lg-well flex items-center gap-0.5 rounded-full p-1">
            {LANE_LIST.map((item) => {
              const isSelected = activeLane === item.id;
              const isRecommended = build?.availablePositions.includes(item.id) ?? false;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setLane(item.id)}
                  className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                    isSelected
                      ? "bg-white/25 text-white shadow"
                      : "text-white/65 hover:text-white"
                  }`}
                >
                  <LaneIcon lane={item.id} className="h-3 w-3" />
                  <span>{item.label}</span>
                  {isRecommended && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={loading || !activeRune || applyingRune || applyingAll}
              onClick={() => void handleApplyRunes()}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                runeDone ? "lg-armed text-emerald-100" : "lg-tile text-white hover:bg-white/15"
              }`}
              title={lcuConnected ? "仅写入符文页" : "请先登录 LOL 客户端"}
            >
              {applyingRune ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : runeDone ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              符文
            </button>

            <button
              type="button"
              disabled={loading || !build || applyingItem || applyingAll}
              onClick={() => void handleApplyItems()}
              className={`flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                itemDone ? "lg-armed text-emerald-100" : "lg-tile text-white hover:bg-white/15"
              }`}
              title={lcuConnected ? "仅写入商店出装" : "请先登录 LOL 客户端"}
            >
              {applyingItem ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : itemDone ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <PackageCheck className="h-3.5 w-3.5" />
              )}
              出装
            </button>

            <button
              type="button"
              disabled={loading || !activeRune || applyingAll || applyingRune || applyingItem}
              onClick={() => void handleApplyBoth()}
              className="lg-cta flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold disabled:opacity-40"
            >
              {applyingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Swords className="h-3.5 w-3.5" />
              )}
              全套写入
            </button>
          </div>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
          {loading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-xs text-white/75">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
              <span>正在同步 {hero.name} 的符文与出装方案...</span>
            </div>
          ) : error || !build ? (
            <div className="lg-tile rounded-3xl p-5 text-center text-xs text-rose-100">
              <p className="font-semibold">未能获取该分路的配装数据</p>
              {error && <p className="mt-1 break-all text-white/65">{error}</p>}
              <button
                type="button"
                onClick={() => void fetchBuild(activeLane, true)}
                className="lg-cta mt-3 rounded-full px-4 py-1.5 text-xs font-semibold"
              >
                重试
              </button>
            </div>
          ) : (
            <>
              {/* Tile 1: Runes */}
              <section className="lg-tile rounded-[24px] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">推荐符文组合</span>
                  {build.runes.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {build.runes.map((r, idx) => {
                        const ks = runeInfo(r.primaryRuneIds[0]);
                        const active = idx === selectedRuneIdx;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setSelectedRuneIdx(idx);
                              setRuneDone(false);
                            }}
                            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] transition ${
                              active
                                ? "lg-cta font-semibold"
                                : "lg-well text-white/70 hover:text-white"
                            }`}
                          >
                            {ks?.icon && (
                              <img src={ks.icon} alt={ks.name} className="h-4 w-4 rounded-full" />
                            )}
                            <span>方案 {idx + 1}</span>
                            <span className="font-mono-num text-emerald-200">
                              {fmtPct(r.winRate)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {activeRune ? (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {/* Primary Tree */}
                    <div className="lg-well space-y-2 rounded-2xl p-3">
                      <div className="flex items-center justify-between text-[11px] text-white/80">
                        <span className="font-semibold">
                          主系 · {runeInfo(activeRune.primaryStyleId)?.name ?? activeRune.primaryStyleId}
                        </span>
                        <span className="font-mono-num text-emerald-200">
                          {fmtPct(activeRune.winRate)}
                        </span>
                      </div>
                      {activeRune.primaryRuneIds.map((id, i) => {
                        const info = runeInfo(id);
                        return (
                          <div
                            key={id}
                            title={info?.shortDesc || info?.name}
                            className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 ${
                              i === 0 ? "bg-white/12 ring-1 ring-white/25" : "bg-white/[0.04]"
                            }`}
                          >
                            {info?.icon && (
                              <img
                                src={info.icon}
                                alt={info.name}
                                className={
                                  i === 0
                                    ? "h-8 w-8 rounded-full border border-white/45 bg-black/40 p-0.5"
                                    : "h-6 w-6 rounded-full bg-black/40"
                                }
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-xs font-medium text-white">
                                {info?.name ?? `#${id}`}
                              </div>
                              {info?.shortDesc && (
                                <div className="truncate text-[10px] text-white/55">
                                  {info.shortDesc}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Secondary + Shards */}
                    <div className="space-y-2.5">
                      <div className="lg-well space-y-2 rounded-2xl p-3">
                        <div className="text-[11px] font-semibold text-white/80">
                          副系 · {runeInfo(activeRune.subStyleId)?.name ?? activeRune.subStyleId}
                        </div>
                        {activeRune.secondaryRuneIds.map((id) => {
                          const info = runeInfo(id);
                          return (
                            <div
                              key={id}
                              title={info?.shortDesc || info?.name}
                              className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-2 py-1.5"
                            >
                              {info?.icon && (
                                <img
                                  src={info.icon}
                                  alt={info.name}
                                  className="h-6 w-6 rounded-full bg-black/40"
                                />
                              )}
                              <div className="min-w-0 flex-1 truncate text-xs text-white/95">
                                {info?.name ?? `#${id}`}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="lg-well rounded-2xl p-3">
                        <div className="mb-2 text-[11px] font-semibold text-white/80">属性碎片</div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeRune.statModIds.map((id, i) => {
                            const info = runeInfo(id);
                            return (
                              <div
                                key={`${id}-${i}`}
                                title={info?.shortDesc || info?.name}
                                className="flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] text-white/90"
                              >
                                {info?.icon && (
                                  <img
                                    src={info.icon}
                                    alt={info.name}
                                    className="h-4 w-4 rounded-full bg-black/40"
                                  />
                                )}
                                <span className="max-w-24 truncate">{info?.name ?? `#${id}`}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>

              {/* Tile 2: Core Items + Starter/Boots/Situational */}
              <section className="lg-tile space-y-3 rounded-[24px] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">核心三件套与装备路线</span>
                  <span className="text-[10px] text-white/55">点选切换同步主路线</span>
                </div>

                <div className="space-y-2">
                  {build.coreItems.map((c, idx) => {
                    const selected = idx === selectedCoreIdx;
                    const totalGold = c.ids.reduce(
                      (acc, id) => acc + (itemInfo(id)?.totalPrice ?? 0),
                      0,
                    );
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSelectedCoreIdx(idx);
                          setItemDone(false);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left transition ${
                          selected
                            ? "border border-white/50 bg-white/18 shadow-md"
                            : "lg-well hover:border-white/30"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          {c.ids.map((id, i) => {
                            const info = itemInfo(id);
                            return (
                              <div key={`${id}-${i}`} className="flex items-center gap-1">
                                {i > 0 && <span className="text-xs text-white/50">→</span>}
                                <img
                                  src={info?.icon}
                                  alt={info?.name ?? String(id)}
                                  title={
                                    info
                                      ? `${info.name} (${info.totalPrice}g)\n${info.desc}`
                                      : `#${id}`
                                  }
                                  className="h-9 w-9 rounded-xl border border-white/25 bg-black/40 object-cover"
                                />
                              </div>
                            );
                          })}
                          {totalGold > 0 && (
                            <span className="font-mono-num ml-1.5 hidden items-center gap-0.5 text-[11px] text-amber-200/90 sm:flex">
                              <Coins className="h-3 w-3" />
                              {totalGold.toLocaleString()}g
                            </span>
                          )}
                        </div>

                        <div className="font-mono-num text-right text-[11px]">
                          <div className="font-bold text-emerald-200">
                            胜率 {fmtPct(c.winRate)}
                          </div>
                          <div className="text-[10px] text-white/60">
                            登场 {fmtPct(c.pickRate)} · {c.play.toLocaleString()}场
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Compact Starter + Boots + Situational Strip */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="lg-well rounded-2xl p-2.5">
                    <div className="mb-1.5 text-[11px] font-semibold text-white/75">出门装 & 鞋靴</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {build.starterItems[0]?.ids.map((id, i) => {
                        const info = itemInfo(id);
                        return (
                          <img
                            key={`st-${id}-${i}`}
                            src={info?.icon}
                            alt={info?.name ?? ""}
                            title={info ? `${info.name} (${info.totalPrice}g)` : ""}
                            className="h-7 w-7 rounded-lg border border-white/20 bg-black/40"
                          />
                        );
                      })}
                      {build.boots.length > 0 && <span className="mx-1 text-white/30">|</span>}
                      {build.boots.slice(0, 2).map((b, i) => {
                        const info = itemInfo(b.ids[0]);
                        return (
                          <img
                            key={`bt-${i}`}
                            src={info?.icon}
                            alt={info?.name ?? ""}
                            title={info ? `${info.name} · 胜率 ${fmtPct(b.winRate)}` : ""}
                            className="h-7 w-7 rounded-lg border border-white/20 bg-black/40"
                          />
                        );
                      })}
                    </div>
                  </div>

                  {build.lastItems.length > 0 && (
                    <div className="lg-well rounded-2xl p-2.5">
                      <div className="mb-1.5 text-[11px] font-semibold text-white/75">后期备选装</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {build.lastItems.slice(0, 6).map((it, i) => {
                          const info = itemInfo(it.ids[0]);
                          return (
                            <img
                              key={`lt-${i}`}
                              src={info?.icon}
                              alt={info?.name ?? ""}
                              title={
                                info
                                  ? `${info.name} (${info.totalPrice}g) · 胜率 ${fmtPct(it.winRate)}`
                                  : ""
                              }
                              className="h-7 w-7 rounded-lg border border-white/20 bg-black/40"
                            />
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Tile 3: 4x15 Skill Matrix & Matchups */}
              {(build.skillOrder.length > 0 || build.counters.length > 0) && (
                <section className="lg-tile space-y-3 rounded-[24px] p-4">
                  {canRenderSkillMatrix && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-white">技能加点矩阵</span>
                        {build.skillMasteries.length > 0 && (
                          <span className="text-[11px] font-semibold text-white/80">
                            主升：{build.skillMasteries.join(" > ")}
                          </span>
                        )}
                      </div>
                      <div className="lg-well overflow-x-auto rounded-2xl p-2.5">
                        <div className="min-w-[360px] space-y-1">
                          {(["Q", "W", "E", "R"] as const).map((rowKey) => (
                            <div
                              key={rowKey}
                              className="grid grid-cols-[22px_repeat(15,minmax(0,1fr))] items-center gap-1"
                            >
                              <span className="text-center text-[11px] font-bold text-white/80">
                                {rowKey}
                              </span>
                              {normalizedSkills.map((picked, lvlIdx) => {
                                const active = picked === rowKey;
                                return (
                                  <div
                                    key={lvlIdx}
                                    className={`flex h-5 items-center justify-center rounded-md border text-[9px] font-bold ${
                                      active
                                        ? SKILL_CELL[rowKey]
                                        : "border-white/[0.06] bg-white/[0.02] text-white/25"
                                    }`}
                                  >
                                    {active ? lvlIdx + 1 : ""}
                                  </div>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {build.counters.length > 0 && (
                    <div>
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-xs font-bold text-white">同分路对位参考</span>
                        <span className="text-[10px] text-white/55">点击切换英雄</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {build.counters.slice(0, 6).map((c) => {
                          const opp = heroMap.get(c.championId);
                          return (
                            <button
                              key={c.championId}
                              type="button"
                              onClick={() => onSelectHero(c.championId, activeLane)}
                              className="lg-well flex items-center gap-2 rounded-xl px-2 py-1.5 text-left transition hover:border-white/35"
                            >
                              {opp?.portraitUrl && (
                                <img
                                  src={opp.portraitUrl}
                                  alt={opp.name}
                                  className="h-7 w-7 rounded-lg object-cover"
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[11px] font-medium text-white">
                                  {opp?.name ?? `#${c.championId}`}
                                </div>
                                <div
                                  className={`font-mono-num text-[10px] font-semibold ${
                                    c.winRate >= 0.5 ? "text-emerald-200" : "text-rose-200"
                                  }`}
                                >
                                  {fmtPct(c.winRate)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
