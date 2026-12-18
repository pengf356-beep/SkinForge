import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Settings,
  Sparkles,
  Swords,
  Trophy,
  X,
  Zap,
} from "lucide-react";

import { BuildPanel, composeItemSetBlocks, fmtPct } from "./components/BuildPanel";
import { HeroSpotlightModal } from "./components/HeroSpotlightModal";
import { RarityGemIcon } from "./components/HextechIcons";
import { SettingsModal } from "./components/SettingsModal";
import { TierListView } from "./components/TierListView";
import {
  api,
  LANE_LABEL,
  type AppConfig,
  type ChampionBuild,
  type ChampionSwap,
  type CnHero,
  type CnSkin,
  type PatcherStatus,
  type SkinCardGroup,
  type StaticMetaAssets,
  type WatchStatus,
} from "./types";

type OverlaySheet = "none" | "build" | "tier";

const QUALITY_FILTERS: { id: string; label: string }[] = [
  { id: "", label: "全部" },
  { id: "exalted", label: "圣堂" },
  { id: "ultimate", label: "终极" },
  { id: "prestige", label: "至臻" },
  { id: "mythic", label: "神话" },
  { id: "legend", label: "传说" },
  { id: "epic", label: "史诗" },
  { id: "limited", label: "限定" },
];

export const QUALITY_BADGE: Record<
  string,
  { label: string; cls: string; dot: string; pillActive: string }
> = {
  exalted: {
    label: "圣堂",
    cls: "border-fuchsia-200/55 bg-fuchsia-400/25 text-fuchsia-50",
    dot: "text-fuchsia-200",
    pillActive: "border-fuchsia-200/60 bg-fuchsia-400/30 text-white",
  },
  ultimate: {
    label: "终极",
    cls: "border-amber-200/55 bg-amber-400/25 text-amber-50",
    dot: "text-amber-200",
    pillActive: "border-amber-200/60 bg-amber-400/30 text-white",
  },
  prestige: {
    label: "至臻",
    cls: "border-yellow-100/65 bg-yellow-300/25 text-yellow-50",
    dot: "text-yellow-100",
    pillActive: "border-yellow-100/70 bg-yellow-300/30 text-white",
  },
  mythic: {
    label: "神话",
    cls: "border-purple-200/55 bg-purple-400/25 text-purple-50",
    dot: "text-purple-200",
    pillActive: "border-purple-200/60 bg-purple-400/30 text-white",
  },
  legend: {
    label: "传说",
    cls: "border-rose-200/55 bg-rose-400/25 text-rose-50",
    dot: "text-rose-200",
    pillActive: "border-rose-200/60 bg-rose-400/30 text-white",
  },
  epic: {
    label: "史诗",
    cls: "border-sky-200/55 bg-sky-400/25 text-sky-50",
    dot: "text-sky-200",
    pillActive: "border-sky-200/60 bg-sky-400/30 text-white",
  },
  limited: {
    label: "限定",
    cls: "border-teal-200/55 bg-teal-400/25 text-teal-50",
    dot: "text-teal-200",
    pillActive: "border-teal-200/60 bg-teal-400/30 text-white",
  },
};

function groupSkins(skins: CnSkin[]): SkinCardGroup[] {
  const parents: CnSkin[] = [];
  const chromaMap = new Map<number, CnSkin[]>();

  for (const s of skins) {
    if (s.isChroma) {
      const list = chromaMap.get(s.parentId) ?? [];
      list.push(s);
      chromaMap.set(s.parentId, list);
    } else {
      parents.push(s);
    }
  }

  return parents.map((skin) => ({
    skin,
    chromas: chromaMap.get(skin.skinId) ?? [],
  }));
}

export function App() {
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [heroes, setHeroes] = useState<CnHero[]>([]);
  const [patchVersion, setPatchVersion] = useState("");
  const [heroesLoading, setHeroesLoading] = useState(true);

  const [pickedHeroId, setPickedHeroId] = useState<number | null>(null);
  const [skins, setSkins] = useState<CnSkin[]>([]);
  const [skinsLoading, setSkinsLoading] = useState(false);
  const [qualityFilter, setQualityFilter] = useState("");

  const [activeGroupSkinId, setActiveGroupSkinId] = useState<number | null>(null);
  const [activeVariantSkinId, setActiveVariantSkinId] = useState<number | null>(null);

  const [swaps, setSwaps] = useState<ChampionSwap[]>([]);
  const [applyingSkinId, setApplyingSkinId] = useState<number | null>(null);

  const [patcher, setPatcher] = useState<PatcherStatus>({
    running: false,
    state: null,
    error: null,
    logPath: null,
    gameRunning: false,
  });
  const [patcherBusy, setPatcherBusy] = useState(false);

  // Mode A (false = 1180x750 Full-Bleed Theater) vs Mode D (true = 420x652 Compact Companion Widget)
  const [compactMode, setCompactMode] = useState(false);
  const [pureView, setPureView] = useState(false);
  const [overlay, setOverlay] = useState<OverlaySheet>("none");
  const [heroVaultOpen, setHeroVaultOpen] = useState(false);
  const [controlOpen, setControlOpen] = useState(false);

  const [preferredLane, setPreferredLane] = useState<string | null>(null);
  const [staticMeta, setStaticMeta] = useState<StaticMetaAssets | null>(null);
  const [quickBuild, setQuickBuild] = useState<ChampionBuild | null>(null);
  const [quickSyncing, setQuickSyncing] = useState(false);
  const [quickSyncedKey, setQuickSyncedKey] = useState<string | null>(null);

  const [watch, setWatch] = useState<WatchStatus>({
    lcuConnected: false,
    gameflowPhase: null,
    currentChampion: null,
    assignedPosition: null,
    isLocked: false,
    autoAcceptedCount: 0,
    lastAutoApplied: null,
  });

  const [toast, setToast] = useState<{ msg: string; kind: "info" | "ok" | "err" } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const activeFilmCardRef = useRef<HTMLButtonElement | null>(null);

  const notify = useCallback((msg: string, kind: "info" | "ok" | "err" = "info") => {
    setToast({ msg, kind });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const switchWindowMode = useCallback(async (nextCompact: boolean) => {
    setCompactMode(nextCompact);
    if (nextCompact) {
      setOverlay("none");
      setPureView(false);
    }
    try {
      await api.setWindowMode(nextCompact);
    } catch {
      // ignore if browser preview
    }
  }, []);

  const refreshSwaps = useCallback(async () => {
    try {
      const list = await api.listSwaps();
      setSwaps(list);
    } catch {
      // ignore
    }
  }, []);

  const loadHeroes = useCallback(
    async (force = false) => {
      setHeroesLoading(true);
      try {
        const roster = await api.getHeroes(force);
        setHeroes(roster.heroes);
        setPatchVersion(roster.version);
        if (roster.heroes.length > 0) {
          setPickedHeroId((prev) => prev ?? roster.heroes[0].id);
        }
        if (force) notify("已同步官网最新英雄与皮肤库", "ok");
      } catch (e) {
        const msg = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
        notify(`加载英雄目录失败：${msg}`, "err");
      } finally {
        setHeroesLoading(false);
      }
    },
    [notify],
  );

  // Initial boot (Rust setup already auto-starts patcher when autoInjectEnabled is true)
  useEffect(() => {
    void (async () => {
      try {
        let cfg = await api.getConfig();
        // Ensure autoFocusOnPick is enabled if first upgrading or unconfigured
        if (!cfg.leaguePath) {
          setControlOpen(true);
        }
        setConfig(cfg);
      } catch {
        // ignore
      }
    })();
    void loadHeroes(false);
    void refreshSwaps();
    void api.getStaticMeta(false).then(setStaticMeta).catch(() => {});
    void api.getPatcherStatus().then(setPatcher).catch(() => {});
    void api.getWatchStatus().then(setWatch).catch(() => {});
  }, [loadHeroes, refreshSwaps]);

  // Poll patcher status every 1.5s
  useEffect(() => {
    const id = window.setInterval(() => {
      void api.getPatcherStatus().then(setPatcher).catch(() => {});
    }, 1500);
    return () => window.clearInterval(id);
  }, []);

  // Listen to real-time LCU champ-select & auto-accept events
  const lastSeenChampRef = useRef<number | null>(null);
  const lastAcceptedCountRef = useRef<number>(0);
  const configRef = useRef<AppConfig | null>(null);
  configRef.current = config;

  useEffect(() => {
    const unlistenPromise = listen<WatchStatus>("lcu-status", (event) => {
      const next = event.payload;
      setWatch(next);

      if (next.autoAcceptedCount > lastAcceptedCountRef.current) {
        lastAcceptedCountRef.current = next.autoAcceptedCount;
        notify("已自动接受匹配对局", "ok");
      }

      if (next.assignedPosition) {
        setPreferredLane(next.assignedPosition);
      }

      if (next.currentChampion && next.currentChampion !== lastSeenChampRef.current) {
        lastSeenChampRef.current = next.currentChampion;
        setPickedHeroId(next.currentChampion);
        setHeroVaultOpen(false);

        if (configRef.current?.compactOnPick) {
          void switchWindowMode(true);
        }

        const found = heroes.find((h) => h.id === next.currentChampion);
        if (found) {
          const laneTxt = next.assignedPosition
            ? ` · ${LANE_LABEL[next.assignedPosition] ?? next.assignedPosition}`
            : "";
          notify(`已锁定：${found.name}${laneTxt}`, "info");
        }
      }
      if (!next.currentChampion) {
        lastSeenChampRef.current = null;
      }
      if (next.lastAutoApplied) {
        void refreshSwaps();
      }
    });

    return () => {
      void unlistenPromise.then((fn) => fn()).catch(() => {});
    };
  }, [heroes, notify, refreshSwaps, switchWindowMode]);

  const pickedHero = useMemo(
    () => heroes.find((h) => h.id === pickedHeroId) ?? null,
    [heroes, pickedHeroId],
  );

  const swapByChar = useMemo(() => {
    const map = new Map<string, ChampionSwap>();
    for (const s of swaps) {
      map.set(s.character.toLowerCase(), s);
    }
    return map;
  }, [swaps]);

  const activeSwap = pickedHero ? swapByChar.get(pickedHero.alias.toLowerCase()) : undefined;
  const appliedSkinId =
    pickedHero && activeSwap?.active && activeSwap.skin !== null
      ? pickedHero.id * 1000 + activeSwap.skin
      : null;

  // Fetch hero skins when pickedHeroId changes
  useEffect(() => {
    if (!pickedHeroId) return;
    let alive = true;
    setSkinsLoading(true);
    setQualityFilter("");
    void api
      .getHeroSkins(pickedHeroId, false)
      .then((res) => {
        if (!alive) return;
        setSkins(res.skins);
      })
      .catch((e) => {
        if (alive) {
          setSkins([]);
          notify(`读取皮肤失败: ${String(e)}`, "err");
        }
      })
      .finally(() => {
        if (alive) setSkinsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [pickedHeroId, notify]);

  // Background fetch OP.GG build summary for 1-click stage sync
  useEffect(() => {
    if (!pickedHeroId) return;
    let alive = true;
    setQuickBuild(null);
    setQuickSyncedKey(null);
    void api
      .getChampionBuild(pickedHeroId, preferredLane, config?.opggRegion ?? "kr", false)
      .then((res) => {
        if (alive) setQuickBuild(res);
      })
      .catch(() => {
        if (alive) setQuickBuild(null);
      });
    return () => {
      alive = false;
    };
  }, [pickedHeroId, preferredLane, config?.opggRegion]);

  const allGroups = useMemo(() => groupSkins(skins), [skins]);

  const visibleGroups = useMemo(() => {
    if (!qualityFilter) return allGroups;
    return allGroups.filter((g) => g.skin.quality === qualityFilter);
  }, [allGroups, qualityFilter]);

  const qualityCounts = useMemo(() => {
    const counts: Record<string, number> = { "": allGroups.length };
    for (const g of allGroups) {
      counts[g.skin.quality] = (counts[g.skin.quality] ?? 0) + 1;
    }
    return counts;
  }, [allGroups]);

  // Initialize focused skin whenever skins load for a hero
  useEffect(() => {
    if (allGroups.length === 0) {
      setActiveGroupSkinId(null);
      setActiveVariantSkinId(null);
      return;
    }
    // Prefer currently applied skin/chroma if present
    if (appliedSkinId !== null) {
      for (const g of allGroups) {
        if (g.skin.skinId === appliedSkinId) {
          setActiveGroupSkinId(g.skin.skinId);
          setActiveVariantSkinId(g.skin.skinId);
          return;
        }
        const ch = g.chromas.find((c) => c.skinId === appliedSkinId);
        if (ch) {
          setActiveGroupSkinId(g.skin.skinId);
          setActiveVariantSkinId(ch.skinId);
          return;
        }
      }
    }
    // Otherwise pick the first featured skin (index 1 if available, so stage immediately shines!)
    const featured = allGroups.length > 1 ? allGroups[1] : allGroups[0];
    setActiveGroupSkinId(featured.skin.skinId);
    setActiveVariantSkinId(featured.skin.skinId);
  }, [allGroups]); // intentionally re-run only when hero's skin list loads

  // Ensure activeGroup stays valid when qualityFilter narrows visibleGroups
  useEffect(() => {
    if (visibleGroups.length === 0) return;
    if (!visibleGroups.some((g) => g.skin.skinId === activeGroupSkinId)) {
      const first = visibleGroups[0];
      setActiveGroupSkinId(first.skin.skinId);
      setActiveVariantSkinId(first.skin.skinId);
    }
  }, [visibleGroups, activeGroupSkinId]);

  const activeGroupIdx = useMemo(() => {
    const idx = visibleGroups.findIndex((g) => g.skin.skinId === activeGroupSkinId);
    return idx >= 0 ? idx : 0;
  }, [visibleGroups, activeGroupSkinId]);

  const activeGroup: SkinCardGroup | null = visibleGroups[activeGroupIdx] ?? allGroups[0] ?? null;

  const selectedSkin: CnSkin | null = useMemo(() => {
    if (!activeGroup) return null;
    if (activeVariantSkinId === activeGroup.skin.skinId) return activeGroup.skin;
    return (
      activeGroup.chromas.find((c) => c.skinId === activeVariantSkinId) ?? activeGroup.skin
    );
  }, [activeGroup, activeVariantSkinId]);

  useEffect(() => {
    activeFilmCardRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "center",
    });
  }, [activeGroupSkinId]);

  const stepGroup = useCallback(
    (delta: number) => {
      if (visibleGroups.length <= 1) return;
      const nextIdx = (activeGroupIdx + delta + visibleGroups.length) % visibleGroups.length;
      const nextGroup = visibleGroups[nextIdx];
      setActiveGroupSkinId(nextGroup.skin.skinId);
      const appliedCh = nextGroup.chromas.find((c) => c.skinId === appliedSkinId);
      setActiveVariantSkinId(appliedCh ? appliedCh.skinId : nextGroup.skin.skinId);
    },
    [visibleGroups, activeGroupIdx, appliedSkinId],
  );

  const handleApplySkin = useCallback(
    async (skin: CnSkin) => {
      if (!pickedHero) return;
      setApplyingSkinId(skin.skinId);
      try {
        await api.applySkin(pickedHero.alias, pickedHero.id, skin.skinId);
        await refreshSwaps();
        notify(`已套用：${skin.name}`, "ok");
      } catch (e) {
        notify(typeof e === "string" ? e : String(e), "err");
      } finally {
        setApplyingSkinId(null);
      }
    },
    [pickedHero, refreshSwaps, notify],
  );

  const handleRestoreSkin = async () => {
    if (!pickedHero) return;
    setApplyingSkinId(-1);
    try {
      await api.restoreSkin(pickedHero.alias);
      await refreshSwaps();
      notify(`已恢复 ${pickedHero.name} 原皮`, "ok");
    } catch (e) {
      notify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setApplyingSkinId(null);
    }
  };

  // Direct 1-click OP.GG Rune + Item Sync right from Mode A / Mode D stage!
  const handleQuickSyncBuild = async () => {
    if (!pickedHero || !quickBuild || quickBuild.runes.length === 0) {
      setOverlay("build");
      return;
    }
    setQuickSyncing(true);
    try {
      const topRune = quickBuild.runes[0];
      const laneTxt = LANE_LABEL[quickBuild.position] ?? quickBuild.position;
      const ksName =
        staticMeta?.runes[String(topRune.primaryRuneIds[0])]?.name ?? "推荐符文";
      await api.applyRunePage({
        name: `[SkinForge] ${pickedHero.name}·${laneTxt} (${ksName})`,
        primaryStyleId: topRune.primaryStyleId,
        subStyleId: topRune.subStyleId,
        selectedPerkIds: [
          ...topRune.primaryRuneIds,
          ...topRune.secondaryRuneIds,
          ...topRune.statModIds,
        ],
      });

      const blocks = composeItemSetBlocks(quickBuild, 0);
      if (blocks.length > 0) {
        await api.applyItemSet({
          championId: pickedHero.id,
          championName: pickedHero.name,
          laneLabel: laneTxt,
          sourceLabel:
            quickBuild.source === "opgg"
              ? `OP.GG ${quickBuild.region === "global" ? "全球" : "KR"}`
              : "101",
          blocks,
        });
      }
      setQuickSyncedKey(`${pickedHero.id}-${quickBuild.position}`);
      notify(`已一键写入 ${pickedHero.name}（${laneTxt}）符文与出装`, "ok");
    } catch (e) {
      notify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setQuickSyncing(false);
    }
  };

  const handleTogglePatcher = async () => {
    setPatcherBusy(true);
    try {
      if (patcher.running) {
        await api.stopPatcher();
        notify("已暂停换肤注入守护", "info");
      } else {
        const st = await api.startPatcher();
        setPatcher(st);
        await new Promise((r) => setTimeout(r, 420));
        const next = await api.getPatcherStatus();
        setPatcher(next);
        if (next.error) {
          notify(`注入启动失败：${next.error}`, "err");
        } else if (next.running) {
          notify("换肤注入已启动守护", "ok");
        }
        return;
      }
      const next = await api.getPatcherStatus();
      setPatcher(next);
    } catch (e) {
      notify(typeof e === "string" ? e : String(e), "err");
    } finally {
      setPatcherBusy(false);
    }
  };

  const handleUpdateConfig = async (next: AppConfig) => {
    const prevAutoInject = config?.autoInjectEnabled;
    const saved = await api.saveConfig(next);
    setConfig(saved);
    if (!prevAutoInject && saved.autoInjectEnabled && !patcher.running) {
      void handleTogglePatcher();
    }
  };

  const handleClearCache = async () => {
    try {
      const n = await api.clearCache();
      await refreshSwaps();
      notify(`已清理 ${n} 个旧缓存文件`, "ok");
    } catch (e) {
      notify(`清理失败: ${String(e)}`, "err");
    }
  };

  const handleRefreshCatalog = async () => {
    try {
      setHeroesLoading(true);
      const roster = await api.refreshCatalog();
      setHeroes(roster.heroes);
      setPatchVersion(roster.version);
      if (pickedHeroId) {
        const s = await api.getHeroSkins(pickedHeroId, true);
        setSkins(s.skins);
      }
      notify("已刷新官网最新皮肤目录", "ok");
    } catch (e) {
      notify(`刷新失败: ${String(e)}`, "err");
    } finally {
      setHeroesLoading(false);
    }
  };

  // Global keyboard shortcuts (← / → cycle skins, ↑ / ↓ cycle chromas, / hero spotlight, Enter apply)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (heroVaultOpen || controlOpen || overlay !== "none") return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setHeroVaultOpen(true);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepGroup(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepGroup(1);
      } else if (
        (e.key === "ArrowUp" || e.key === "ArrowDown") &&
        activeGroup &&
        activeGroup.chromas.length > 0
      ) {
        e.preventDefault();
        const variants = [activeGroup.skin, ...activeGroup.chromas];
        const cur = Math.max(
          0,
          variants.findIndex((v) => v.skinId === selectedSkin?.skinId),
        );
        const step = e.key === "ArrowDown" ? 1 : -1;
        const next = variants[(cur + step + variants.length) % variants.length];
        setActiveVariantSkinId(next.skinId);
      } else if (
        e.key === "Enter" &&
        selectedSkin &&
        applyingSkinId === null &&
        selectedSkin.skinId !== appliedSkinId
      ) {
        e.preventDefault();
        void handleApplySkin(selectedSkin);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    heroVaultOpen,
    controlOpen,
    overlay,
    stepGroup,
    activeGroup,
    selectedSkin,
    applyingSkinId,
    appliedSkinId,
    handleApplySkin,
  ]);

  const patcherDot = (() => {
    if (patcher.state === "injected") {
      return { color: "bg-cyan-300", label: "对局已注入", live: true };
    }
    if (patcher.state === "attached") {
      return { color: "bg-amber-300", label: "挂载中", live: true };
    }
    if (patcher.state === "failed" || patcher.error) {
      return { color: "bg-rose-400", label: "注入异常·点此重连", live: false };
    }
    if (patcher.running) {
      return { color: "bg-emerald-300", label: "守护中", live: true };
    }
    return { color: "bg-amber-300", label: "点此开启注入", live: false };
  })();

  const isSelectedApplied =
    selectedSkin !== null &&
    (selectedSkin.skinId === appliedSkinId ||
      (selectedSkin.isBase && !activeSwap?.active));

  const stageSplashUrl = activeGroup?.skin.artUrl ?? selectedSkin?.artUrl ?? null;
  const compactPortraitUrl = activeGroup?.skin.loadingUrl ?? null;
  const activeStageUrl = compactMode ? (compactPortraitUrl ?? stageSplashUrl) : stageSplashUrl;
  const isVerticalPortrait = compactMode && compactPortraitUrl !== null;
  const badge = activeGroup ? QUALITY_BADGE[activeGroup.skin.quality] : undefined;

  const quickKeystone =
    quickBuild && quickBuild.runes[0]
      ? staticMeta?.runes[String(quickBuild.runes[0].primaryRuneIds[0])]
      : undefined;
  const quickLaneLabel = quickBuild
    ? (LANE_LABEL[quickBuild.position] ?? quickBuild.position)
    : preferredLane
      ? (LANE_LABEL[preferredLane] ?? preferredLane)
      : "推荐";
  const isQuickSynced =
    pickedHero !== null &&
    quickBuild !== null &&
    quickSyncedKey === `${pickedHero.id}-${quickBuild.position}`;

  return (
    <div
      className="relative h-screen w-screen overflow-hidden bg-[#070b14] text-white select-none"
      onDoubleClick={(e) => {
        if (e.target === e.currentTarget && !compactMode) {
          setPureView((v) => !v);
        }
      }}
    >
      {/* ====================================================================
          LAYER 0: Full-Bleed Living Artwork Canvas (Shared by Mode A & Mode D)
         ==================================================================== */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {activeStageUrl ? (
          <img
            key={activeStageUrl}
            src={activeStageUrl}
            alt=""
            className={`animate-lg-art h-full w-full object-cover transition-all duration-500 ${
              isVerticalPortrait
                ? "object-[50%_14%]"
                : compactMode
                  ? "object-[60%_18%]"
                  : "object-[center_18%]"
            } ${selectedSkin?.isChroma ? "scale-108 opacity-50 blur-lg" : "scale-[1.015]"}`}
          />
        ) : (
          <div className="h-full w-full bg-[radial-gradient(circle_at_70%_25%,rgba(56,189,248,0.28),transparent_55%),radial-gradient(circle_at_25%_75%,rgba(168,85,247,0.22),transparent_55%)]" />
        )}

        {/* When previewing a Chroma cutout, showcase its crisp HD render floating in center! */}
        {selectedSkin?.isChroma && selectedSkin.artUrl && (
          <div
            className={`absolute inset-0 flex items-center justify-center ${
              compactMode ? "pb-32 pt-10" : "pb-28 pt-10"
            }`}
          >
            <img
              key={selectedSkin.skinId}
              src={selectedSkin.artUrl}
              alt={selectedSkin.name}
              className="animate-lg-pop max-h-full max-w-[86%] object-contain drop-shadow-[0_26px_48px_rgba(0,0,0,0.85)]"
            />
          </div>
        )}

        {/* Delicate Optical Readability Gradients (preserves vibrant art behind glass) */}
        <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/45 to-transparent" />
        <div
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent ${
            compactMode ? "h-56" : "h-64"
          }`}
        />
      </div>

      {/* ====================================================================
          MODE D: 308x490 Sleek Vertical Liquid Glass Companion Widget
         ==================================================================== */}
      {compactMode ? (
        <div className="relative z-10 flex h-full flex-col justify-between p-2.5">
          {/* Top Compact Micro Bar */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setHeroVaultOpen(true)}
              className="lg-pill lg-pill-hover flex min-w-0 items-center gap-1.5 rounded-full p-0.5 pr-2.5"
              title="点击切换英雄"
            >
              {pickedHero?.portraitUrl ? (
                <img
                  src={pickedHero.portraitUrl}
                  alt={pickedHero.name}
                  className="h-6 w-6 rounded-full border border-white/40 object-cover"
                />
              ) : (
                <div className="h-6 w-6 rounded-full bg-white/20" />
              )}
              <span className="truncate text-[11px] font-bold">{pickedHero?.name ?? "选英雄"}</span>
              <ChevronDown className="h-3 w-3 shrink-0 text-white/70" />
            </button>

            <div className="lg-pill flex shrink-0 items-center gap-0.5 rounded-full p-0.5 pl-2">
              <button
                type="button"
                disabled={patcherBusy}
                onClick={() => void handleTogglePatcher()}
                className="flex items-center gap-1 pr-1 text-[10px] font-medium text-white/90"
                title={`${patcherDot.label}（点击可暂停/重连）`}
              >
                <span className="relative flex h-1.5 w-1.5">
                  {patcherDot.live && (
                    <span
                      className={`animate-lg-halo absolute inline-flex h-full w-full rounded-full ${patcherDot.color}`}
                    />
                  )}
                  <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${patcherDot.color}`} />
                </span>
                <span className="max-w-[54px] truncate">
                  {patcher.state === "injected" ? "已注入" : patcher.running ? "守护中" : "未启动"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setControlOpen((v) => !v)}
                className="flex h-6 w-6 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
                title="控制中心"
              >
                <Settings className="h-3 w-3" />
              </button>

              <button
                type="button"
                onClick={() => void switchWindowMode(false)}
                className="lg-cta flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                title="展开为全屏无边画廊巨幕"
              >
                <Maximize2 className="h-2.5 w-2.5" />
                巨幕
              </button>
            </div>
          </div>

          {/* Center Left/Right Swipe Arrows */}
          {visibleGroups.length > 1 && (
            <div className="pointer-events-none my-auto flex items-center justify-between px-0.5">
              <button
                type="button"
                onClick={() => stepGroup(-1)}
                className="lg-pill lg-pill-hover pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => stepGroup(1)}
                className="lg-pill lg-pill-hover pointer-events-auto flex h-8 w-8 items-center justify-center rounded-full text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Bottom Floating Companion Glass Card */}
          <div className="space-y-1.5">
            {/* Floating Chroma Beads (if current skin has chromas) */}
            {activeGroup && activeGroup.chromas.length > 0 && (
              <div className="flex justify-center">
                <div className="lg-pill no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-full px-2 py-1">
                  {[activeGroup.skin, ...activeGroup.chromas].map((variant) => {
                    const active = selectedSkin?.skinId === variant.skinId;
                    return (
                      <button
                        key={variant.skinId}
                        type="button"
                        onClick={() => setActiveVariantSkinId(variant.skinId)}
                        title={variant.name}
                        className={`relative h-6 w-6 shrink-0 overflow-hidden rounded-full border transition-all ${
                          active
                            ? "scale-110 border-white ring-2 ring-white/55"
                            : "border-white/35 opacity-80 hover:opacity-100"
                        }`}
                      >
                        {variant.artUrl ? (
                          <img
                            src={variant.artUrl}
                            alt={variant.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-white/20 text-[9px]">
                            彩
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="lg-sheet space-y-2 rounded-[20px] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    {badge && (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${badge.cls}`}
                      >
                        <RarityGemIcon className={`h-2.5 w-2.5 ${badge.dot}`} />
                        {badge.label}
                      </span>
                    )}
                    <span className="font-mono-num text-[10px] text-white/65">
                      {visibleGroups.length > 0
                        ? `${activeGroupIdx + 1} / ${visibleGroups.length}`
                        : ""}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-sm font-bold text-white">
                    {selectedSkin?.name ?? pickedHero?.name ?? "加载中..."}
                  </div>
                </div>

                {activeSwap?.active && (
                  <button
                    type="button"
                    disabled={applyingSkinId !== null}
                    onClick={() => void handleRestoreSkin()}
                    className="lg-tile flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white"
                    title="恢复默认原皮"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Primary Skin Apply CTA */}
              <button
                type="button"
                disabled={!selectedSkin || applyingSkinId !== null || isSelectedApplied}
                onClick={() => selectedSkin && void handleApplySkin(selectedSkin)}
                className={`flex w-full items-center justify-center gap-1.5 rounded-full py-2 text-[11px] font-bold transition ${
                  isSelectedApplied ? "lg-armed text-emerald-50" : "lg-cta disabled:opacity-45"
                }`}
              >
                {applyingSkinId !== null ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    正在写入换肤...
                  </>
                ) : isSelectedApplied ? (
                  <>
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    {selectedSkin?.isBase ? "当前为默认原皮" : "当前皮肤已生效"}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3 w-3" />
                    套用此{selectedSkin?.isChroma ? "炫彩" : "皮肤"}
                  </>
                )}
              </button>

              {/* Secondary One-Click OP.GG Sync Row */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={quickSyncing}
                  onClick={() => void handleQuickSyncBuild()}
                  className={`flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition ${
                    isQuickSynced
                      ? "lg-armed text-emerald-50"
                      : "lg-tile text-white hover:bg-white/15"
                  }`}
                  title="一键将 OP.GG 最高登场率符文页与核心装备写入 LOL 客户端"
                >
                  {quickSyncing ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : isQuickSynced ? (
                    <Check className="h-3 w-3" />
                  ) : quickKeystone?.icon ? (
                    <img
                      src={quickKeystone.icon}
                      alt=""
                      className="h-3.5 w-3.5 rounded-full bg-black/40"
                    />
                  ) : (
                    <Zap className="h-3 w-3" />
                  )}
                  <span className="truncate">
                    {isQuickSynced
                      ? `已同步 ${quickLaneLabel} 符文&出装`
                      : `一键同步 ${quickLaneLabel} 符文&出装${
                          quickBuild && quickBuild.summary.winRate > 0
                            ? ` (${fmtPct(quickBuild.summary.winRate)})`
                            : ""
                        }`}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    void switchWindowMode(false);
                    setOverlay("build");
                  }}
                  className="lg-tile shrink-0 rounded-full px-2.5 py-1.5 text-[10px] font-medium text-white/85 hover:bg-white/15 hover:text-white"
                  title="展开查看完整符文树与出装细节"
                >
                  详情
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ==================================================================
           MODE A: 1180x750 visionOS Full-Bleed Theater + Dynamic Island Dock
           ================================================================== */
        <div className="relative z-10 flex h-full flex-col justify-between p-5">
          {/* Top Floating Capsules (Hero Switcher Left + Micro Status Right) */}
          <div className="flex items-center justify-between gap-3">
            {/* Top-Left Hero Switcher Capsule */}
            <button
              type="button"
              onClick={() => setHeroVaultOpen(true)}
              className="lg-pill lg-pill-hover flex items-center gap-2.5 rounded-full p-1.5 pr-4"
              title="点击或按 / 切换英雄"
            >
              {pickedHero?.portraitUrl ? (
                <img
                  src={pickedHero.portraitUrl}
                  alt={pickedHero.name}
                  className="h-9 w-9 rounded-full border border-white/45 object-cover shadow"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-white/15" />
              )}
              <div className="text-left">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-bold text-white">
                    {heroesLoading ? "加载中..." : (pickedHero?.name ?? "选择英雄")}
                  </span>
                  {activeSwap?.active && (
                    <span
                      className="h-2 w-2 rounded-full bg-emerald-300 shadow-[0_0_8px_#6ee7b7]"
                      title="该英雄已配置换肤"
                    />
                  )}
                </div>
                <div className="text-[11px] text-white/70">
                  {pickedHero?.title ?? "按 / 搜索全部英雄"}
                </div>
              </div>
              <kbd className="font-mono-num ml-1 rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[10px] text-white/80">
                /
              </kbd>
            </button>

            {/* Top-Right Silent Daemon Status + View & Control Capsule */}
            <div className="lg-pill flex items-center gap-1 rounded-full p-1.5 pl-3.5">
              {/* Breathing Injector Status Dot (Click to pause/restart if ever needed) */}
              <button
                type="button"
                disabled={patcherBusy}
                onClick={() => void handleTogglePatcher()}
                className="flex items-center gap-2 pr-2 text-xs font-medium text-white/95 transition hover:opacity-85"
                title="自动注入守护状态（点击可手动暂停或重新拉起）"
              >
                {patcherBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <span className="relative flex h-2.5 w-2.5">
                    {patcherDot.live && (
                      <span
                        className={`animate-lg-halo absolute inline-flex h-full w-full rounded-full ${patcherDot.color}`}
                      />
                    )}
                    <span
                      className={`relative inline-flex h-2.5 w-2.5 rounded-full ${patcherDot.color}`}
                    />
                  </span>
                )}
                <span>{patcherDot.label}</span>
              </button>

              {/* LCU Client Status */}
              <span className="text-white/25">|</span>
              <span className="px-2 text-xs text-white/80">
                {watch.gameflowPhase === "ReadyCheck"
                  ? "匹配确认中"
                  : watch.lcuConnected
                    ? watch.currentChampion
                      ? `选人中${
                          watch.assignedPosition
                            ? ` · ${LANE_LABEL[watch.assignedPosition] ?? ""}`
                            : ""
                        }`
                      : watch.gameflowPhase === "InProgress"
                        ? "对局进行中"
                        : "LOL 在线"
                    : "等待客户端"}
              </span>

              {/* Pure Wallpaper Toggle */}
              <button
                type="button"
                onClick={() => setPureView((v) => !v)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white/80 transition hover:bg-white/15 hover:text-white"
                title={pureView ? "恢复界面控件" : "纯净原画鉴赏（双击空白处亦可切换）"}
              >
                {pureView ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>

              {/* Switch to Mode D Compact Companion Widget */}
              <button
                type="button"
                onClick={() => void switchWindowMode(true)}
                className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-white/90 transition hover:bg-white/15 hover:text-white"
                title="收缩为 420×652 桌面灵动伴侣微窗"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>微窗</span>
              </button>

              {/* Folded Control Center Trigger */}
              <button
                type="button"
                onClick={() => setControlOpen((v) => !v)}
                className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                  controlOpen
                    ? "bg-white/25 text-white"
                    : "text-white/80 hover:bg-white/15 hover:text-white"
                }`}
                title="控制中心（自动接受 / 数据源 / 游戏目录 / 缓存）"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Lower Stage: Heroic Skin Callout + Chroma Droplets + CoverFlow Filmstrip */}
          {!pureView && overlay !== "tier" && (
            <div className="mt-auto space-y-3.5 pb-14">
              {/* Skin Title, Chroma Beads & Dual Action Capsules */}
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-xl space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {badge && (
                      <span
                        className={`lg-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${badge.cls}`}
                      >
                        <RarityGemIcon className={`h-3 w-3 ${badge.dot}`} />
                        {badge.label}藏品
                      </span>
                    )}
                    {visibleGroups.length > 0 && (
                      <span className="lg-pill font-mono-num rounded-full px-2.5 py-1 text-xs text-white/85">
                        {activeGroupIdx + 1} / {visibleGroups.length}
                      </span>
                    )}
                    {selectedSkin?.isChroma && (
                      <span className="lg-pill rounded-full px-2.5 py-1 text-xs text-white/90">
                        炫彩高清立绘 · 按 ↑↓ 切换
                      </span>
                    )}
                  </div>

                  <h1 className="text-shadow-hero text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                    {skinsLoading
                      ? "正在调取原画..."
                      : (selectedSkin?.name ?? pickedHero?.name ?? "")}
                  </h1>

                  {/* Floating Chroma Droplets */}
                  {activeGroup && activeGroup.chromas.length > 0 && (
                    <div className="pt-0.5">
                      <div className="lg-pill inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full p-1.5">
                        {[activeGroup.skin, ...activeGroup.chromas].map((variant, vIdx) => {
                          const active = selectedSkin?.skinId === variant.skinId;
                          const isVarApplied = variant.skinId === appliedSkinId;
                          const shortLabel = variant.isChroma
                            ? variant.name.replace(activeGroup.skin.name, "").trim() ||
                              variant.name
                            : "基础原画";
                          return (
                            <button
                              key={variant.skinId}
                              type="button"
                              onClick={() => setActiveVariantSkinId(variant.skinId)}
                              title={shortLabel}
                              className={`relative h-8 w-8 overflow-hidden rounded-full border transition-all ${
                                active
                                  ? "scale-110 border-white ring-2 ring-white/60"
                                  : "border-white/35 opacity-80 hover:scale-105 hover:opacity-100"
                              }`}
                            >
                              {variant.artUrl ? (
                                <img
                                  src={variant.artUrl}
                                  alt={shortLabel}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <span className="flex h-full w-full items-center justify-center bg-white/20 text-[10px]">
                                  {vIdx === 0 ? "原" : vIdx}
                                </span>
                              )}
                              {isVarApplied && (
                                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full border border-black/50 bg-emerald-400" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Primary & Tactical Liquid Glass Action Capsules */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={!selectedSkin || applyingSkinId !== null || isSelectedApplied}
                      onClick={() => selectedSkin && void handleApplySkin(selectedSkin)}
                      className={`flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold transition ${
                        isSelectedApplied
                          ? "lg-armed cursor-default text-emerald-50"
                          : "lg-cta disabled:opacity-45"
                      }`}
                    >
                      {applyingSkinId !== null ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          正在写入...
                        </>
                      ) : isSelectedApplied ? (
                        <>
                          <Check className="h-4 w-4 stroke-[2.5]" />
                          {selectedSkin?.isBase ? "当前默认原皮" : "当前已武装"}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          套用此{selectedSkin?.isChroma ? "炫彩" : "皮肤"}
                        </>
                      )}
                    </button>

                    {activeSwap?.active && (
                      <button
                        type="button"
                        disabled={applyingSkinId !== null}
                        onClick={() => void handleRestoreSkin()}
                        className="lg-pill lg-pill-hover flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-semibold text-white"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        恢复原皮
                      </button>
                    )}

                    {/* Direct 1-Click OP.GG Rune & Item Sync Pill right on Stage */}
                    <button
                      type="button"
                      disabled={quickSyncing}
                      onClick={() => void handleQuickSyncBuild()}
                      className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold transition ${
                        isQuickSynced
                          ? "lg-armed text-emerald-50"
                          : "lg-pill lg-pill-hover text-white"
                      }`}
                      title="无需切页，一键将 OP.GG 推荐符文与商店出装写入客户端"
                    >
                      {quickSyncing ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : isQuickSynced ? (
                        <Check className="h-4 w-4 stroke-[2.5]" />
                      ) : quickKeystone?.icon ? (
                        <img
                          src={quickKeystone.icon}
                          alt=""
                          className="h-4 w-4 rounded-full bg-black/40"
                        />
                      ) : (
                        <Zap className="h-4 w-4" />
                      )}
                      <span>
                        {isQuickSynced
                          ? `已写入 ${quickLaneLabel} 符文&出装`
                          : `${quickLaneLabel}${
                              quickBuild && quickBuild.summary.winRate > 0
                                ? ` ${fmtPct(quickBuild.summary.winRate)}`
                                : ""
                            } · 一键写入符文&出装`}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Compact Rarity Filter Chips (Only renders rarities owned by this hero!) */}
                {allGroups.length > 4 && (
                  <div className="lg-pill flex flex-wrap items-center gap-1 rounded-full p-1">
                    {QUALITY_FILTERS.filter(
                      (f) => f.id === "" || (qualityCounts[f.id] ?? 0) > 0,
                    ).map((f) => {
                      const active = qualityFilter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setQualityFilter(f.id)}
                          className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                            active
                              ? "bg-white/28 text-white shadow"
                              : "text-white/70 hover:text-white"
                          }`}
                        >
                          {f.label}
                          {f.id !== "" && (
                            <span className="font-mono-num ml-1 text-[10px] opacity-80">
                              {qualityCounts[f.id]}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Horizontal CoverFlow Liquid Glass Filmstrip */}
              {visibleGroups.length > 0 && (
                <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto py-1">
                  {visibleGroups.map((group) => {
                    const { skin, chromas } = group;
                    const focused = skin.skinId === activeGroup?.skin.skinId;
                    const appliedChroma = chromas.find((c) => c.skinId === appliedSkinId);
                    const isCardApplied =
                      skin.skinId === appliedSkinId || appliedChroma !== undefined;
                    const qBadge = QUALITY_BADGE[skin.quality];
                    const shortTitle =
                      pickedHero && skin.name !== pickedHero.name
                        ? skin.name.replace(pickedHero.name, "").trim() || skin.name
                        : skin.name;

                    return (
                      <button
                        key={skin.skinId}
                        ref={focused ? activeFilmCardRef : null}
                        type="button"
                        onClick={() => {
                          setActiveGroupSkinId(skin.skinId);
                          setActiveVariantSkinId(appliedChroma?.skinId ?? skin.skinId);
                        }}
                        onDoubleClick={() => void handleApplySkin(appliedChroma ?? skin)}
                        title={`${skin.name}（单击预览 · 双击直接套用）`}
                        className={`group relative flex w-[148px] shrink-0 flex-col overflow-hidden rounded-[20px] p-1.5 text-left transition-all duration-200 ${
                          focused
                            ? "lg-cta -translate-y-1 scale-[1.03]"
                            : "lg-pill opacity-82 hover:-translate-y-0.5 hover:opacity-100"
                        }`}
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden rounded-[14px] bg-black/30">
                          {skin.artUrl ? (
                            <img
                              src={skin.artUrl}
                              alt={skin.name}
                              loading="lazy"
                              className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-108"
                            />
                          ) : null}

                          {isCardApplied && (
                            <span className="absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-400 text-[#041d15] shadow">
                              <Check className="h-3 w-3 stroke-[3]" />
                            </span>
                          )}

                          {chromas.length > 0 && (
                            <span className="font-mono-num absolute bottom-1 right-1.5 rounded-full bg-black/55 px-1.5 py-[1px] text-[9px] text-white/90 backdrop-blur-xs">
                              +{chromas.length}
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 flex items-center justify-between gap-1 px-1 pb-0.5">
                          <span className="truncate text-xs font-semibold text-white">
                            {shortTitle}
                          </span>
                          {qBadge && (
                            <RarityGemIcon className={`h-2.5 w-2.5 shrink-0 ${qBadge.dot}`} />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Bottom-Center Floating Dynamic Island Dock */}
          {!pureView && (
            <nav className="lg-pill fixed bottom-3.5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full p-1.5">
              <DockPill
                active={overlay === "none"}
                onClick={() => setOverlay("none")}
                icon={<Sparkles className="h-3.5 w-3.5" />}
                label="皮肤画廊"
              />
              <DockPill
                active={overlay === "build"}
                onClick={() => setOverlay((o) => (o === "build" ? "none" : "build"))}
                icon={<Swords className="h-3.5 w-3.5" />}
                label="符文配装"
              />
              <DockPill
                active={overlay === "tier"}
                onClick={() => setOverlay((o) => (o === "tier" ? "none" : "tier"))}
                icon={<Trophy className="h-3.5 w-3.5" />}
                label="排位梯度"
              />
            </nav>
          )}
        </div>
      )}

      {/* ====================================================================
          FLOATING REFRACTIVE SHEETS & POPOVERS
         ==================================================================== */}

      {/* 1. Floating Right-Side Rune & Item Build Glass Drawer */}
      {!compactMode && overlay === "build" && pickedHero && (
        <BuildPanel
          hero={pickedHero}
          heroes={heroes}
          staticMeta={staticMeta}
          preferredLane={preferredLane}
          opggRegion={config?.opggRegion ?? "kr"}
          lcuConnected={watch.lcuConnected}
          onNotify={notify}
          onSelectHero={(heroId, lane) => {
            setPickedHeroId(heroId);
            setPreferredLane(lane ?? null);
          }}
          onClose={() => setOverlay("none")}
        />
      )}

      {/* 2. Floating Full-Stage Tier List Glass Sheet */}
      {!compactMode && overlay === "tier" && (
        <TierListView
          heroes={heroes}
          opggRegion={config?.opggRegion ?? "kr"}
          onChangeRegion={async (region) => {
            if (!config || config.opggRegion === region) return;
            await handleUpdateConfig({ ...config, opggRegion: region });
            notify(`数据源已切换为：${region === "global" ? "全球" : "韩服 KR"}`, "info");
          }}
          onOpenBuild={(heroId, lane) => {
            setPickedHeroId(heroId);
            setPreferredLane(lane);
            setOverlay("build");
          }}
          onOpenSkins={(heroId) => {
            setPickedHeroId(heroId);
            setOverlay("none");
          }}
          onClose={() => setOverlay("none")}
          onNotify={notify}
        />
      )}

      {/* 3. visionOS Hero Spotlight Avatar Matrix */}
      {heroVaultOpen && (
        <HeroSpotlightModal
          heroes={heroes}
          pickedHeroId={pickedHeroId}
          currentChampSelectId={watch.currentChampion}
          swapByChar={swapByChar}
          compact={compactMode}
          onSelect={(heroId) => {
            setPickedHeroId(heroId);
            if (watch.currentChampion !== heroId) {
              setPreferredLane(null);
            }
          }}
          onClose={() => setHeroVaultOpen(false)}
        />
      )}

      {/* 4. Folded Top-Right Liquid Glass Control Center Popover */}
      {controlOpen && config && (
        <SettingsModal
          config={config}
          patchVersion={patchVersion}
          compact={compactMode}
          onUpdate={handleUpdateConfig}
          onClearCache={handleClearCache}
          onRefreshCatalog={handleRefreshCatalog}
          onClose={() => setControlOpen(false)}
        />
      )}

      {/* 5. Floating Liquid Glass Toast */}
      {toast && (
        <div
          className={`animate-lg-pop lg-pill fixed left-1/2 top-16 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-white ${
            toast.kind === "ok"
              ? "border-emerald-300/60"
              : toast.kind === "err"
                ? "border-rose-300/60"
                : "border-white/40"
          }`}
        >
          {toast.kind === "ok" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
          ) : toast.kind === "err" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-300" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0 text-white" />
          )}
          <span className="truncate">{toast.msg}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-0.5 rounded-full p-0.5 text-white/65 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

function DockPill({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition-all ${
        active ? "lg-cta" : "text-white/75 hover:bg-white/10 hover:text-white"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
