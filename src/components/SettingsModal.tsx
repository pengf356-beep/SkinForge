import { useEffect } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  CheckCircle2,
  FolderOpen,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";

import { api, type AppConfig } from "../types";
import { HexSwitch } from "./HextechIcons";

interface SettingsModalProps {
  config: AppConfig;
  patchVersion: string;
  compact: boolean;
  onUpdate: (next: AppConfig) => Promise<void>;
  onClearCache: () => Promise<void>;
  onRefreshCatalog: () => Promise<void>;
  onClose: () => void;
}

const DELAY_OPTIONS: { ms: number; label: string }[] = [
  { ms: 0, label: "0s" },
  { ms: 1000, label: "1s" },
  { ms: 1500, label: "1.5s" },
  { ms: 2000, label: "2s" },
  { ms: 3000, label: "3s" },
  { ms: 5000, label: "5s" },
];

export function SettingsModal({
  config,
  patchVersion,
  compact,
  onUpdate,
  onClearCache,
  onRefreshCatalog,
  onClose,
}: SettingsModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const patch = (partial: Partial<AppConfig>) => {
    void onUpdate({ ...config, ...partial });
  };

  const pickDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "选择英雄联盟安装目录或 Game 目录",
    });
    if (typeof selected === "string" && selected) {
      patch({ leaguePath: selected });
    }
  };

  const autoDetect = async () => {
    const found = await api.autoDetectGame();
    if (found) {
      patch({ leaguePath: found });
    }
  };

  const hasPath = Boolean(config.leaguePath && config.leaguePath.trim().length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`animate-lg-pop lg-sheet mt-12 flex max-h-[calc(100vh-72px)] flex-col overflow-hidden rounded-[28px] ${
          compact ? "w-full" : "w-[390px]"
        }`}
      >
        {/* Popover Header */}
        <div className="flex items-center justify-between border-b border-white/15 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold tracking-wide text-white">控制中心</span>
            {patchVersion && (
              <span className="font-mono-num rounded-full bg-white/12 px-2 py-0.5 text-[10px] text-white/75">
                v{patchVersion}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="lg-tile flex h-7 w-7 items-center justify-center rounded-full text-white/75 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-3 overflow-y-auto p-4 text-xs">
          {/* Tile 1: Silent Automation Daemons */}
          <div className="lg-tile space-y-2.5 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-white/65">静默自动化（实时保存）</div>

            <ControlSwitchRow
              label="启动时自动开启换肤注入"
              desc="打开软件即在后台自动守护，无需手动点击"
              checked={config.autoInjectEnabled}
              onChange={(v) => patch({ autoInjectEnabled: v })}
            />
            <ControlSwitchRow
              label="选定英雄自动弹到前台"
              desc="排位锁人或大乱斗随到英雄时自动唤起窗口"
              checked={config.autoFocusOnPick}
              onChange={(v) => patch({ autoFocusOnPick: v })}
            />
            <ControlSwitchRow
              label="选人弹出时自动切为灵动微窗"
              desc="以小巧竖卡贴在 LOL 旁，不遮挡聊天与符文框"
              checked={config.compactOnPick}
              onChange={(v) => patch({ compactOnPick: v })}
            />
            <ControlSwitchRow
              label="跟随客户端所选皮肤自动同步"
              desc="客户端内选非原皮时自动写入本地换肤"
              checked={config.autoSwapEnabled}
              onChange={(v) => patch({ autoSwapEnabled: v })}
            />
          </div>

          {/* Tile 2: Matchmaking & OP.GG Source */}
          <div className="lg-tile space-y-2.5 rounded-2xl p-3.5">
            <div className="text-[11px] font-semibold text-white/65">对局助手与数据源</div>

            <ControlSwitchRow
              label="自动接受匹配对局"
              desc="弹出对局确认框时按延迟秒数自动点接受"
              checked={config.autoAcceptEnabled}
              onChange={(v) => patch({ autoAcceptEnabled: v })}
            />

            {config.autoAcceptEnabled && (
              <div className="lg-well flex items-center justify-between gap-1 rounded-full p-1">
                {DELAY_OPTIONS.map((opt) => {
                  const active = config.autoAcceptDelayMs === opt.ms;
                  return (
                    <button
                      key={opt.ms}
                      type="button"
                      onClick={() => patch({ autoAcceptDelayMs: opt.ms })}
                      className={`font-mono-num flex-1 rounded-full py-1 text-[11px] font-medium transition ${
                        active ? "bg-white/25 text-white shadow" : "text-white/65 hover:text-white"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-white/85">OP.GG 排位大区</span>
              <div className="lg-well flex items-center gap-1 rounded-full p-0.5">
                {[
                  { id: "kr", label: "韩服 KR" },
                  { id: "global", label: "全球" },
                ].map((r) => {
                  const active = config.opggRegion === r.id;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => patch({ opggRegion: r.id })}
                      className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                        active ? "bg-white/25 text-white shadow" : "text-white/65 hover:text-white"
                      }`}
                    >
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Tile 3: Game Directory & Low-Frequency Maintenance */}
          <div className="lg-tile space-y-2.5 rounded-2xl p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-white/65">游戏目录与低频维护</span>
              <span
                className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  hasPath
                    ? "bg-emerald-400/20 text-emerald-200"
                    : "bg-amber-400/25 text-amber-100"
                }`}
              >
                <CheckCircle2 className="h-3 w-3" />
                {hasPath ? "已就绪" : "需指定目录"}
              </span>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={config.leaguePath ?? ""}
                onChange={(e) => patch({ leaguePath: e.target.value || null })}
                placeholder="C:\WeGameApps\英雄联盟\Game"
                className="font-mono-num lg-well min-w-0 flex-1 rounded-full px-3 py-1.5 text-[11px] text-white placeholder:text-white/40 outline-none focus:border-white/45"
              />
              <button
                type="button"
                onClick={() => void autoDetect()}
                className="lg-pill lg-pill-hover flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px]"
                title="自动探测路径"
              >
                <Search className="h-3 w-3" />
                探测
              </button>
              <button
                type="button"
                onClick={() => void pickDir()}
                className="lg-pill lg-pill-hover flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px]"
                title="浏览目录"
              >
                <FolderOpen className="h-3 w-3" />
              </button>
            </div>

            <ControlSwitchRow
              label="点关闭时隐藏到托盘"
              desc="保持后台自动注入与选人监听常驻"
              checked={config.minimizeToTray}
              onChange={(v) => patch({ minimizeToTray: v })}
            />

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void onClearCache()}
                className="lg-well flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] text-white/85 transition hover:bg-white/12 hover:text-white"
              >
                <Trash2 className="h-3 w-3" />
                清理旧缓存
              </button>
              <button
                type="button"
                onClick={() => void onRefreshCatalog()}
                className="lg-well flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[11px] text-white/85 transition hover:bg-white/12 hover:text-white"
              >
                <RefreshCw className="h-3 w-3" />
                刷新皮肤库
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ControlSwitchRow({
  label,
  desc,
  checked,
  onChange,
}: {
  label: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div
      onClick={() => onChange(!checked)}
      className="flex cursor-pointer items-center justify-between gap-3 select-none"
    >
      <div className="min-w-0">
        <div className="font-medium text-white/95">{label}</div>
        <div className="text-[10px] leading-snug text-white/55">{desc}</div>
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        <HexSwitch checked={checked} onChange={onChange} />
      </div>
    </div>
  );
}
