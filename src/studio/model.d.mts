import type { api, WatchStatus, CnHero, CnSkin, ChampionBuild, TierListData, AppConfig } from "../types";
export interface Services {
  api: typeof api;
  demo: boolean;
  storage: Storage;
  listen: (handler: (watch: WatchStatus) => void) => Promise<() => void>;
  chooseDir: () => Promise<string | null>;
}
export interface Snapshot {
  hero: CnHero | null;
  skin: CnSkin | null;
  config: AppConfig | null;
  build: ChampionBuild | null;
  tiers: TierListData | null;
  page: "gallery" | "tier" | "build" | "settings";
  picker: boolean;
  compact: boolean;
  pure: boolean;
}
export interface Studio {
  get(): Snapshot;
  subscribe(fn: () => void): () => void;
  init(): Promise<void>;
  close(): void;
}
export function createStudio(services: Services): Studio;
