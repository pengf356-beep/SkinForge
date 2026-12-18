use std::path::{Path, PathBuf};

use fs_err as fs;
use parking_lot::RwLock;
use serde::{Deserialize, Serialize};

use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub league_path: Option<PathBuf>,
    #[serde(default = "default_true")]
    pub auto_inject_enabled: bool,
    #[serde(default = "default_true")]
    pub auto_swap_enabled: bool,
    #[serde(default = "default_true")]
    pub auto_focus_on_pick: bool,
    #[serde(default = "default_true")]
    pub compact_on_pick: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default)]
    pub verbose_logging: bool,
    #[serde(default)]
    pub auto_accept_enabled: bool,
    #[serde(default = "default_auto_accept_delay_ms")]
    pub auto_accept_delay_ms: u64,
    #[serde(default = "default_opgg_region")]
    pub opgg_region: String,
}

fn default_true() -> bool {
    true
}

fn default_auto_accept_delay_ms() -> u64 {
    1500
}

fn default_opgg_region() -> String {
    "kr".to_owned()
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            league_path: detect_league_path(),
            auto_inject_enabled: true,
            auto_swap_enabled: true,
            auto_focus_on_pick: true,
            compact_on_pick: true,
            minimize_to_tray: true,
            verbose_logging: false,
            auto_accept_enabled: false,
            auto_accept_delay_ms: default_auto_accept_delay_ms(),
            opgg_region: default_opgg_region(),
        }
    }
}

pub struct ConfigState {
    path: PathBuf,
    inner: RwLock<AppConfig>,
}

impl ConfigState {
    pub fn load(app_data_dir: &Path) -> Self {
        let path = app_data_dir.join("settings.json");
        let mut config = fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str::<AppConfig>(&s).ok())
            .unwrap_or_default();

        if config
            .league_path
            .as_deref()
            .and_then(resolve_game_dir)
            .is_none()
        {
            if let Some(detected) = detect_league_path() {
                config.league_path = Some(detected);
            }
        }

        let state = Self {
            path,
            inner: RwLock::new(config),
        };
        let _ = state.persist();
        state
    }

    pub fn get(&self) -> AppConfig {
        self.inner.read().clone()
    }

    pub fn update(&self, next: AppConfig) -> AppResult<AppConfig> {
        *self.inner.write() = next.clone();
        self.persist()?;
        Ok(next)
    }

    fn persist(&self) -> AppResult<()> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(&*self.inner.read())?;
        fs::write(&self.path, json)?;
        Ok(())
    }
}

/// Given either the LoL install root or its `Game` folder, return the `Game` directory
/// containing `DATA/FINAL/Champions`.
pub fn resolve_game_dir(path: &Path) -> Option<PathBuf> {
    let direct = path.join("DATA").join("FINAL").join("Champions");
    if direct.is_dir() {
        return Some(path.to_path_buf());
    }
    let nested = path.join("Game");
    if nested.join("DATA").join("FINAL").join("Champions").is_dir() {
        return Some(nested);
    }
    None
}

pub fn require_game_dir(config: &AppConfig) -> AppResult<PathBuf> {
    let raw = config
        .league_path
        .as_deref()
        .ok_or_else(|| AppError::msg("未设置英雄联盟游戏路径，请先在设置中选择 Game 目录"))?;
    resolve_game_dir(raw).ok_or_else(|| {
        AppError::msg(format!(
            "游戏路径无效（未找到 DATA/FINAL/Champions）: {}",
            raw.display()
        ))
    })
}

pub fn detect_league_path() -> Option<PathBuf> {
    // 1. Reuse existing VinciSkin settings if present on this machine.
    if let Ok(appdata) = std::env::var("APPDATA") {
        let old = PathBuf::from(&appdata)
            .join("com.vinciskin.app")
            .join("settings.json");
        if let Ok(text) = fs::read_to_string(old) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&text) {
                if let Some(p) = val
                    .get("leaguePath")
                    .or_else(|| val.get("league_path"))
                    .and_then(|v| v.as_str())
                {
                    if let Some(game) = resolve_game_dir(Path::new(p)) {
                        return Some(game);
                    }
                }
            }
        }
    }

    // 2. Check Windows registry for Tencent CN LoL.
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;

        let reg_checks = [
            (HKEY_CURRENT_USER, r"SOFTWARE\Tencent\LOL", "InstallPath"),
            (
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\WOW6432Node\Tencent\LOL",
                "InstallPath",
            ),
            (HKEY_LOCAL_MACHINE, r"SOFTWARE\Tencent\LOL", "InstallPath"),
        ];
        for (hive, subkey, value) in reg_checks {
            if let Ok(key) = RegKey::predef(hive).open_subkey(subkey) {
                if let Ok(path_str) = key.get_value::<String, _>(value) {
                    if let Some(game) = resolve_game_dir(Path::new(&path_str)) {
                        return Some(game);
                    }
                }
            }
        }
    }

    // 3. Common CN WeGame / Tencent installation roots.
    for drive in ['C', 'D', 'E', 'F', 'G'] {
        for suffix in [
            r"WeGameApps\英雄联盟",
            r"WeGameApps\英雄联盟\Game",
            r"Program Files\Tencent\英雄联盟",
            r"Program Files (x86)\Tencent\英雄联盟",
            r"Games\英雄联盟",
            r"英雄联盟",
        ] {
            let candidate = PathBuf::from(format!(r"{drive}:\{suffix}"));
            if let Some(game) = resolve_game_dir(&candidate) {
                return Some(game);
            }
        }
    }

    None
}
