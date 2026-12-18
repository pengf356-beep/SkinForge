#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod catalog;
mod config;
mod error;
mod lcu;
mod meta;
mod patcher;
mod swap;
mod watcher;

use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, LogicalSize, Manager, Size, WindowEvent};

use catalog::{CnHeroRoster, CnHeroSkins};
use config::{AppConfig, ConfigState};
use error::{AppError, AppResult};
use patcher::{PatcherState, PatcherStatus};
use swap::ChampionSwap;
use watcher::{WatchStatus, WatcherState};

struct AppDataDir(PathBuf);

#[tauri::command]
fn get_config(state: tauri::State<'_, ConfigState>) -> AppConfig {
    state.get()
}

#[tauri::command]
fn save_config(next: AppConfig, state: tauri::State<'_, ConfigState>) -> AppResult<AppConfig> {
    state.update(next)
}

#[tauri::command]
fn auto_detect_game() -> Option<String> {
    config::detect_league_path().map(|p| p.display().to_string())
}

#[tauri::command]
async fn get_heroes(force: bool, app: AppHandle) -> AppResult<CnHeroRoster> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || catalog::get_heroes(&dir, force))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn get_hero_skins(hero_id: u32, force: bool, app: AppHandle) -> AppResult<CnHeroSkins> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || catalog::get_hero_skins(&dir, hero_id, force))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn refresh_catalog(app: AppHandle) -> AppResult<CnHeroRoster> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        catalog::clear_catalog_cache(&dir);
        catalog::get_heroes(&dir, true)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn list_swaps(app: AppHandle) -> AppResult<Vec<ChampionSwap>> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || swap::list_swaps(&dir))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn apply_skin(
    character: String,
    hero_id: u32,
    skin_id: u32,
    app: AppHandle,
) -> AppResult<ChampionSwap> {
    let cfg = app.state::<ConfigState>().get();
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        swap::overlay_apply(&cfg, &dir, &character, hero_id, skin_id)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn restore_skin(character: String, app: AppHandle) -> AppResult<ChampionSwap> {
    let cfg = app.state::<ConfigState>().get();
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || swap::overlay_restore(&cfg, &dir, &character))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn clear_cache(app: AppHandle) -> AppResult<usize> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || swap::clear_overlay_cache(&dir))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn start_patcher(app: AppHandle) -> AppResult<PatcherStatus> {
    let cfg = app.state::<ConfigState>().get();
    let dir = app.state::<AppDataDir>().0.clone();
    let overlay = swap::overlay_root(&dir);
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<PatcherState>()
            .start(&dir, &overlay, cfg.verbose_logging)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn stop_patcher(app: AppHandle) -> AppResult<()> {
    tauri::async_runtime::spawn_blocking(move || app.state::<PatcherState>().stop())
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
fn get_patcher_status(state: tauri::State<'_, PatcherState>) -> PatcherStatus {
    state.status()
}

#[tauri::command]
fn get_watch_status(state: tauri::State<'_, WatcherState>) -> WatchStatus {
    state.status()
}

#[tauri::command]
async fn get_static_meta(force: bool, app: AppHandle) -> AppResult<meta::StaticMetaAssets> {
    let dir = app.state::<AppDataDir>().0.clone();
    tauri::async_runtime::spawn_blocking(move || meta::get_static_meta(&dir, force))
        .await
        .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn get_tier_list(
    region: Option<String>,
    force: bool,
    app: AppHandle,
) -> AppResult<meta::TierListData> {
    let dir = app.state::<AppDataDir>().0.clone();
    let cfg_region = app.state::<ConfigState>().get().opgg_region;
    let effective_region = region.unwrap_or(cfg_region);
    tauri::async_runtime::spawn_blocking(move || {
        meta::get_tier_list(&dir, Some(&effective_region), force)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn get_champion_build(
    hero_id: u32,
    position: Option<String>,
    region: Option<String>,
    force: bool,
    app: AppHandle,
) -> AppResult<meta::ChampionBuild> {
    let dir = app.state::<AppDataDir>().0.clone();
    let cfg_region = app.state::<ConfigState>().get().opgg_region;
    let effective_region = region.unwrap_or(cfg_region);
    tauri::async_runtime::spawn_blocking(move || {
        meta::get_champion_build(&dir, hero_id, position.as_deref(), Some(&effective_region), force)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn apply_rune_page(
    req: lcu::RuneApplyRequest,
    app: AppHandle,
) -> AppResult<lcu::RuneApplyResult> {
    let cfg = app.state::<ConfigState>().get();
    tauri::async_runtime::spawn_blocking(move || {
        let ep = lcu::endpoint(&cfg)
            .ok_or_else(|| AppError::msg("未检测到英雄联盟客户端，请先登录游戏客户端"))?;
        lcu::apply_rune_page(&ep, &req)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
async fn apply_item_set(
    req: lcu::ItemSetApplyRequest,
    app: AppHandle,
) -> AppResult<lcu::ItemSetApplyResult> {
    let cfg = app.state::<ConfigState>().get();
    tauri::async_runtime::spawn_blocking(move || {
        let ep = lcu::endpoint(&cfg)
            .ok_or_else(|| AppError::msg("未检测到英雄联盟客户端，请先登录游戏客户端"))?;
        lcu::apply_item_set(&ep, &req)
    })
    .await
    .map_err(|e| AppError::msg(e.to_string()))?
}

#[tauri::command]
fn set_window_mode(compact: bool, app: AppHandle) -> AppResult<()> {
    let Some(win) = app.get_webview_window("main") else {
        return Ok(());
    };
    if compact {
        if win.is_maximized().unwrap_or(false) {
            let _ = win.unmaximize();
        }
        let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(280.0, 420.0))));
        let _ = win.set_size(Size::Logical(LogicalSize::new(308.0, 490.0)));
        let _ = win.center();
    } else {
        let _ = win.set_min_size(Some(Size::Logical(LogicalSize::new(880.0, 600.0))));
        if !win.is_maximized().unwrap_or(false) {
            let _ = win.set_size(Size::Logical(LogicalSize::new(1180.0, 750.0)));
            let _ = win.center();
        }
    }
    Ok(())
}

fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            watcher::bring_main_window_to_front(app);
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let _ = fs_err::create_dir_all(&data_dir);

            let cfg_state = ConfigState::load(&data_dir);
            let cfg_snapshot = cfg_state.get();

            app.manage(AppDataDir(data_dir.clone()));
            app.manage(cfg_state);
            app.manage(PatcherState::default());

            // Prune outdated overlays after LoL updates, then auto-start injector if enabled!
            let startup_dir = data_dir.clone();
            let startup_handle = app.handle().clone();
            std::thread::spawn(move || {
                swap::prune_stale_overlays(&cfg_snapshot, &startup_dir);
                if cfg_snapshot.auto_inject_enabled {
                    let overlay = swap::overlay_root(&startup_dir);
                    if let Err(e) = startup_handle.state::<PatcherState>().start(
                        &startup_dir,
                        &overlay,
                        cfg_snapshot.verbose_logging,
                    ) {
                        tracing::warn!("Auto-start patcher failed: {e}");
                    }
                }
            });

            let watcher_state = WatcherState::start(app.handle().clone(), data_dir);
            app.manage(watcher_state);

            let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "彻底退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray = TrayIconBuilder::new()
                .tooltip("VinciSkin Lite")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => watcher::bring_main_window_to_front(app),
                    "quit" => {
                        app.state::<WatcherState>().stop();
                        let _ = app.state::<PatcherState>().stop();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        watcher::bring_main_window_to_front(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            let _ = tray.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let cfg = window.app_handle().state::<ConfigState>().get();
                if cfg.minimize_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    window.app_handle().state::<WatcherState>().stop();
                    let _ = window.app_handle().state::<PatcherState>().stop();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_config,
            save_config,
            auto_detect_game,
            get_heroes,
            get_hero_skins,
            refresh_catalog,
            list_swaps,
            apply_skin,
            restore_skin,
            clear_cache,
            start_patcher,
            stop_patcher,
            get_patcher_status,
            get_watch_status,
            get_static_meta,
            get_tier_list,
            get_champion_build,
            apply_rune_page,
            apply_item_set,
            set_window_mode,
        ])
        .run(tauri::generate_context!())
        .expect("error while running VinciSkin Lite");
}
