import { invoke } from "@tauri-apps/api/core";

export type LaneKey = "top" | "jungle" | "mid" | "adc" | "support";

export const LANE_LIST: { id: LaneKey; label: string }[] = [
  { id: "top", label: "上单" },
  { id: "jungle", label: "打野" },
  { id: "mid", label: "中单" },
  { id: "adc", label: "下路" },
  { id: "support", label: "辅助" },
];

export const LANE_LABEL: Record<string, string> = {
  top: "上单",
  jungle: "打野",
  mid: "中单",
  adc: "下路",
  support: "辅助",
};

export interface AppConfig {
  leaguePath: string | null;
  autoInjectEnabled: boolean;
  autoSwapEnabled: boolean;
  autoFocusOnPick: boolean;
  compactOnPick: boolean;
  minimizeToTray: boolean;
  verboseLogging: boolean;
  autoAcceptEnabled: boolean;
  autoAcceptDelayMs: number;
  opggRegion: string;
}

export interface CnHero {
  id: number;
  alias: string;
  name: string;
  title: string;
  keywords: string[];
  portraitUrl: string | null;
}

export interface CnHeroRoster {
  version: string;
  heroes: CnHero[];
  fromCache: boolean;
}

export interface CnSkin {
  skinId: number;
  heroId: number;
  name: string;
  isBase: boolean;
  isChroma: boolean;
  parentId: number;
  quality: string;
  emblemsName: string | null;
  artUrl: string | null;
  loadingUrl?: string | null;
}

export interface CnHeroSkins {
  version: string;
  skins: CnSkin[];
  fromCache: boolean;
}

export interface ChampionSwap {
  character: string;
  archive: string;
  skin: number | null;
  lastSkin: number | null;
  active: boolean;
}

export interface PatcherStatus {
  running: boolean;
  state: string | null;
  error: string | null;
  logPath: string | null;
  gameRunning: boolean;
}

export interface AutoAppliedInfo {
  championId: number;
  skinId: number;
  character: string;
}

export interface WatchStatus {
  lcuConnected: boolean;
  gameflowPhase: string | null;
  currentChampion: number | null;
  assignedPosition: string | null;
  isLocked: boolean;
  autoAcceptedCount: number;
  lastAutoApplied: AutoAppliedInfo | null;
}

export interface SkinCardGroup {
  skin: CnSkin;
  chromas: CnSkin[];
}

export interface StaticRuneInfo {
  id: number;
  name: string;
  icon: string;
  styleName: string;
  slotLabel: string;
  shortDesc: string;
}

export interface StaticItemInfo {
  id: number;
  name: string;
  icon: string;
  totalPrice: number;
  desc: string;
}

export interface StaticMetaAssets {
  version: string;
  runes: Record<string, StaticRuneInfo>;
  items: Record<string, StaticItemInfo>;
  fromCache: boolean;
}

export interface CounterInfo {
  championId: number;
  play: number;
  win: number;
  winRate: number;
}

export interface TierEntry {
  championId: number;
  position: string;
  tier: number;
  rank: number;
  rankPrev: number | null;
  winRate: number;
  pickRate: number;
  banRate: number;
  roleRate: number;
  kda: number;
  play: number;
  counters: CounterInfo[];
}

export interface TierListData {
  region: string;
  source: string;
  updatedAt: number;
  entries: TierEntry[];
  fromCache: boolean;
}

export interface RuneBuild {
  primaryStyleId: number;
  subStyleId: number;
  primaryRuneIds: number[];
  secondaryRuneIds: number[];
  statModIds: number[];
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
}

export interface ItemBuild {
  ids: number[];
  play: number;
  win: number;
  winRate: number;
  pickRate: number;
}

export interface BuildSummary {
  tier: number;
  rank: number;
  winRate: number;
  pickRate: number;
  banRate: number;
  kda: number;
  play: number;
}

export interface ChampionBuild {
  championId: number;
  position: string;
  availablePositions: string[];
  region: string;
  source: string;
  summary: BuildSummary;
  runes: RuneBuild[];
  starterItems: ItemBuild[];
  boots: ItemBuild[];
  coreItems: ItemBuild[];
  lastItems: ItemBuild[];
  skillOrder: string[];
  skillMasteries: string[];
  counters: CounterInfo[];
  fromCache: boolean;
}

export interface RuneApplyRequest {
  name: string;
  primaryStyleId: number;
  subStyleId: number;
  selectedPerkIds: number[];
}

export interface RuneApplyResult {
  pageId: number;
  name: string;
}

export interface ItemSetBlockInput {
  title: string;
  items: number[];
}

export interface ItemSetApplyRequest {
  championId: number;
  championName: string;
  laneLabel: string;
  sourceLabel: string;
  blocks: ItemSetBlockInput[];
}

export interface ItemSetApplyResult {
  uid: string;
  title: string;
  blockCount: number;
}

export const api = {
  getConfig: () => invoke<AppConfig>("get_config"),
  saveConfig: (next: AppConfig) => invoke<AppConfig>("save_config", { next }),
  autoDetectGame: () => invoke<string | null>("auto_detect_game"),
  getHeroes: (force = false) => invoke<CnHeroRoster>("get_heroes", { force }),
  getHeroSkins: (heroId: number, force = false) =>
    invoke<CnHeroSkins>("get_hero_skins", { heroId, force }),
  refreshCatalog: () => invoke<CnHeroRoster>("refresh_catalog"),
  listSwaps: () => invoke<ChampionSwap[]>("list_swaps"),
  applySkin: (character: string, heroId: number, skinId: number) =>
    invoke<ChampionSwap>("apply_skin", { character, heroId, skinId }),
  restoreSkin: (character: string) => invoke<ChampionSwap>("restore_skin", { character }),
  clearCache: () => invoke<number>("clear_cache"),
  startPatcher: () => invoke<PatcherStatus>("start_patcher"),
  stopPatcher: () => invoke<void>("stop_patcher"),
  getPatcherStatus: () => invoke<PatcherStatus>("get_patcher_status"),
  getWatchStatus: () => invoke<WatchStatus>("get_watch_status"),
  getStaticMeta: (force = false) => invoke<StaticMetaAssets>("get_static_meta", { force }),
  getTierList: (region?: string, force = false) =>
    invoke<TierListData>("get_tier_list", { region: region ?? null, force }),
  getChampionBuild: (
    heroId: number,
    position?: string | null,
    region?: string,
    force = false,
  ) =>
    invoke<ChampionBuild>("get_champion_build", {
      heroId,
      position: position ?? null,
      region: region ?? null,
      force,
    }),
  applyRunePage: (req: RuneApplyRequest) => invoke<RuneApplyResult>("apply_rune_page", { req }),
  applyItemSet: (req: ItemSetApplyRequest) => invoke<ItemSetApplyResult>("apply_item_set", { req }),
  setWindowMode: (compact: boolean) => invoke<void>("set_window_mode", { compact }),
};
