import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Swords,
  X,
} from "lucide-react";

import {
  api,
  LANE_LABEL,
  LANE_LIST,
  type CnHero,
  type TierEntry,
  type TierListData,
} from "../types";
import { LaneIcon } from "./HextechIcons";

interface TierListViewProps {
  heroes: CnHero[];
  opggRegion: string;
  onChangeRegion: (region: string) => Promise<void>;
  onOpenBuild: (heroId: number, lane: string) => void;
  onOpenSkins: (heroId: number) => void;
  onClose: () => void;
  onNotify: (msg: string, kind?: "info" | "ok" | "err") => void;
}

type SortKey = "rank" | "winRate" | "pickRate" | "banRate" | "play";

const TIER_BADGE: Record<number, { label: string; cls: string }> = {
  0: { label: "OP", cls: "border-white/55 bg-white/25 text-white" },
  1: { label: "T1", cls: "border-amber-200/45 bg-amber-300/20 text-amber-100" },
  2: { label: "T2", cls: "border-cyan-200/45 bg-cyan-300/20 text-cyan-100" },
  3: { label: "T3", cls: "border-emerald-200/40 bg-emerald-300/18 text-emerald-100" },
  4: { label: "T4", cls: "border-white/20 bg-white/10 text-white/80" },
  5: { label: "T5", cls: "border-white/12 bg-white/5 text-white/60" },
};

function fmtPct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

export function TierListView({
  heroes,
  opggRegion,
  onChangeRegion,
  onOpenBuild,
  onOpenSkins,
  onClose,
  onNotify,
}: TierListViewProps) {
  const [data, setData] = useState<TierListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [laneFilter, setLaneFilter] = useState<string>("all");
  const [tierFilter, setTierFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [sortAsc, setSortAsc] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const load = useCallback(
    async (force = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getTierList(opggRegion, force);
        setData(res);
        if (force) onNotify("已同步 OP.GG 最新排位梯度", "ok");
      } catch (e) {
        setError(typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [opggRegion, onNotify],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const heroMap = useMemo(() => {
    const map = new Map<number, CnHero>();
    for (const h of heroes) map.set(h.id, h);
    return map;
  }, [heroes]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((a) => !a);
    } else {
      setSortKey(key);
      setSortAsc(key === "rank");
    }
  };

  const rows = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.entries.filter((entry) => {
      if (laneFilter !== "all" && entry.position !== laneFilter) return false;
      if (tierFilter === "top" && entry.tier > 1) return false;
      if (tierFilter === "t2" && entry.tier !== 2) return false;
      if (tierFilter === "t3plus" && entry.tier < 3) return false;
      if (!q) return true;
      const hero = heroMap.get(entry.championId);
      if (!hero) return false;
      return (
        hero.name.toLowerCase().includes(q) ||
        hero.title.toLowerCase().includes(q) ||
        hero.alias.toLowerCase().includes(q) ||
        hero.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });

    list.sort((a: TierEntry, b: TierEntry) => {
      let diff = 0;
      if (sortKey === "rank") {
        diff = a.tier - b.tier || a.rank - b.rank || b.winRate - a.winRate;
      } else {
        diff = a[sortKey] - b[sortKey];
      }
      return sortAsc ? diff : -diff;
    });
    return list;
  }, [data, laneFilter, tierFilter, search, heroMap, sortKey, sortAsc]);

  return (
    <div
      className="fixed inset-0 z-30 flex items-stretch justify-center p-3.5 pb-20 sm:p-5 sm:pb-20"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-lg-pop lg-sheet flex w-full max-w-[1120px] flex-col overflow-hidden rounded-[30px]">
        {/* Floating Glass Filter Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/15 px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="lg-well flex items-center gap-0.5 rounded-full p-1">
              <button
                type="button"
                onClick={() => setLaneFilter("all")}
                className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium transition ${
                  laneFilter === "all"
                    ? "bg-white/25 text-white shadow"
                    : "text-white/65 hover:text-white"
                }`}
              >
                全部
              </button>
              {LANE_LIST.map((l) => {
                const active = laneFilter === l.id;
                return (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => setLaneFilter(l.id)}
                    className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      active ? "bg-white/25 text-white shadow" : "text-white/65 hover:text-white"
                    }`}
                  >
                    <LaneIcon lane={l.id} className="h-3 w-3" />
                    {l.label}
                  </button>
                );
              })}
            </div>

            <div className="lg-well hidden items-center gap-0.5 rounded-full p-1 text-xs md:flex">
              {[
                { id: "all", label: "全部" },
                { id: "top", label: "OP / T1" },
                { id: "t2", label: "T2" },
                { id: "t3plus", label: "T3+" },
              ].map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTierFilter(tf.id)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                    tierFilter === tf.id
                      ? "bg-white/25 text-white shadow"
                      : "text-white/65 hover:text-white"
                  }`}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="lg-well flex items-center gap-0.5 rounded-full p-1 text-[11px]">
              <button
                type="button"
                onClick={() => void onChangeRegion("kr")}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  opggRegion === "kr" ? "bg-white/25 text-white" : "text-white/65 hover:text-white"
                }`}
              >
                KR
              </button>
              <button
                type="button"
                onClick={() => void onChangeRegion("global")}
                className={`rounded-full px-2.5 py-1 font-medium transition ${
                  opggRegion === "global"
                    ? "bg-white/25 text-white"
                    : "text-white/65 hover:text-white"
                }`}
              >
                全球
              </button>
            </div>

            <div className="relative w-40">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/55" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜英雄..."
                className="lg-well w-full rounded-full py-1.5 pl-8 pr-7 text-xs text-white placeholder:text-white/45 outline-none focus:border-white/45"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/60 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void load(true)}
              className="lg-tile flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
              title="刷新梯度榜"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="lg-tile flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
              title="关闭 (ESC)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Transparent-Cell Table Body */}
        <div className="flex-1 overflow-y-auto px-4 py-2 sm:px-5">
          {loading ? (
            <div className="flex h-52 items-center justify-center gap-2 text-xs text-white/75">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>正在拉取 OP.GG 排位梯度...</span>
            </div>
          ) : error ? (
            <div className="mx-auto mt-10 max-w-sm rounded-3xl border border-rose-300/35 bg-rose-500/15 p-5 text-center text-xs text-rose-100">
              <p className="font-semibold">加载梯度榜失败</p>
              <p className="mt-1 break-all text-white/70">{error}</p>
              <button
                type="button"
                onClick={() => void load(true)}
                className="lg-cta mt-3 rounded-full px-4 py-1.5 text-xs font-semibold"
              >
                重试
              </button>
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-white/15 text-[11px] text-white/65">
                  <th className="w-20 bg-transparent px-3 py-2.5 font-semibold">
                    <SortBtn label="排名" active={sortKey === "rank"} asc={sortAsc} onClick={() => toggleSort("rank")} />
                  </th>
                  <th className="bg-transparent px-3 py-2.5 font-semibold">英雄</th>
                  <th className="w-20 bg-transparent px-3 py-2.5 font-semibold">分路</th>
                  <th className="w-16 bg-transparent px-3 py-2.5 font-semibold">梯度</th>
                  <th className="w-24 bg-transparent px-3 py-2.5 font-semibold">
                    <SortBtn label="胜率" active={sortKey === "winRate"} asc={sortAsc} onClick={() => toggleSort("winRate")} />
                  </th>
                  <th className="w-24 bg-transparent px-3 py-2.5 font-semibold">
                    <SortBtn label="登场率" active={sortKey === "pickRate"} asc={sortAsc} onClick={() => toggleSort("pickRate")} />
                  </th>
                  <th className="hidden w-24 bg-transparent px-3 py-2.5 font-semibold sm:table-cell">
                    <SortBtn label="禁用率" active={sortKey === "banRate"} asc={sortAsc} onClick={() => toggleSort("banRate")} />
                  </th>
                  <th className="hidden w-28 bg-transparent px-3 py-2.5 font-semibold lg:table-cell">
                    劣势对位
                  </th>
                  <th className="w-36 bg-transparent px-3 py-2.5 text-right font-semibold">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {rows.map((entry) => {
                  const hero = heroMap.get(entry.championId);
                  const badge = TIER_BADGE[entry.tier] ?? TIER_BADGE[5];
                  const delta = entry.rankPrev !== null ? entry.rankPrev - entry.rank : 0;

                  return (
                    <tr
                      key={`${entry.championId}-${entry.position}`}
                      onClick={() => onOpenSkins(entry.championId)}
                      className="cursor-pointer transition hover:bg-white/[0.06]"
                    >
                      <td className="font-mono-num bg-transparent px-3 py-2 text-white/90">
                        <div className="flex items-center gap-1">
                          <span className={entry.rank <= 3 ? "font-bold text-white" : "text-white/70"}>
                            #{entry.rank}
                          </span>
                          {delta > 0 ? (
                            <span className="flex items-center text-[10px] text-emerald-300">
                              <ArrowUp className="h-2.5 w-2.5" />
                              {delta}
                            </span>
                          ) : delta < 0 ? (
                            <span className="flex items-center text-[10px] text-rose-300">
                              <ArrowDown className="h-2.5 w-2.5" />
                              {Math.abs(delta)}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="bg-transparent px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          {hero?.portraitUrl ? (
                            <img
                              src={hero.portraitUrl}
                              alt={hero.name}
                              loading="lazy"
                              className="h-8 w-8 rounded-[10px] border border-white/25 object-cover"
                            />
                          ) : (
                            <div className="h-8 w-8 rounded-[10px] bg-white/10" />
                          )}
                          <div>
                            <div className="font-semibold text-white">
                              {hero?.name ?? `#${entry.championId}`}
                            </div>
                            <div className="text-[10px] text-white/55">{hero?.title ?? ""}</div>
                          </div>
                        </div>
                      </td>

                      <td className="bg-transparent px-3 py-2 text-white/85">
                        <span className="inline-flex items-center gap-1">
                          <LaneIcon lane={entry.position} className="h-3 w-3 text-white/70" />
                          {LANE_LABEL[entry.position] ?? entry.position}
                        </span>
                      </td>

                      <td className="bg-transparent px-3 py-2">
                        <span className={`font-mono-num rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>

                      <td
                        className={`font-mono-num bg-transparent px-3 py-2 font-bold ${
                          entry.winRate >= 0.515
                            ? "text-emerald-200"
                            : entry.winRate < 0.485
                              ? "text-rose-200"
                              : "text-white"
                        }`}
                      >
                        {fmtPct(entry.winRate)}
                      </td>

                      <td className="font-mono-num bg-transparent px-3 py-2 text-white/85">
                        {fmtPct(entry.pickRate)}
                      </td>

                      <td className="font-mono-num hidden bg-transparent px-3 py-2 text-white/65 sm:table-cell">
                        {fmtPct(entry.banRate)}
                      </td>

                      <td className="hidden bg-transparent px-3 py-2 lg:table-cell">
                        <div className="flex items-center gap-1">
                          {entry.counters.slice(0, 3).map((c) => {
                            const opp = heroMap.get(c.championId);
                            return (
                              <button
                                key={c.championId}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenBuild(c.championId, entry.position);
                                }}
                                title={`${opp?.name ?? ""} · 对阵胜率 ${fmtPct(c.winRate)}`}
                                className="h-6 w-6 overflow-hidden rounded-full border border-white/25 transition hover:scale-110"
                              >
                                {opp?.portraitUrl && (
                                  <img
                                    src={opp.portraitUrl}
                                    alt={opp.name}
                                    loading="lazy"
                                    className="h-full w-full object-cover"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </td>

                      <td className="bg-transparent px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSkins(entry.championId);
                            }}
                            className="lg-tile flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] text-white hover:bg-white/15"
                          >
                            <Sparkles className="h-3 w-3" />
                            巨幕
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenBuild(entry.championId, entry.position);
                            }}
                            className="lg-cta flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                          >
                            <Swords className="h-3 w-3" />
                            配装
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

function SortBtn({
  label,
  active,
  asc,
  onClick,
}: {
  label: string;
  active: boolean;
  asc: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 transition hover:text-white ${
        active ? "text-white" : "text-white/65"
      }`}
    >
      <span>{label}</span>
      {active ? (
        asc ? (
          <ArrowUp className="h-3 w-3" />
        ) : (
          <ArrowDown className="h-3 w-3" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-60" />
      )}
    </button>
  );
}
