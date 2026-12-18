use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use crate::catalog;
use crate::config::ConfigState;
use crate::lcu;
use crate::swap;

const POLL_IDLE: Duration = Duration::from_millis(800);
const POLL_ACTIVE: Duration = Duration::from_millis(450);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchStatus {
    pub lcu_connected: bool,
    pub gameflow_phase: Option<String>,
    pub current_champion: Option<u32>,
    pub assigned_position: Option<String>,
    pub is_locked: bool,
    pub auto_accepted_count: u32,
    pub last_auto_applied: Option<AutoAppliedInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoAppliedInfo {
    pub champion_id: u32,
    pub skin_id: u32,
    pub character: String,
}

pub struct WatcherState {
    running: Arc<AtomicBool>,
    status: Arc<Mutex<WatchStatus>>,
}

impl WatcherState {
    pub fn start(app_handle: AppHandle, app_data_dir: std::path::PathBuf) -> Self {
        let running = Arc::new(AtomicBool::new(true));
        let status = Arc::new(Mutex::new(WatchStatus::default()));

        let r = Arc::clone(&running);
        let s = Arc::clone(&status);
        std::thread::spawn(move || watch_loop(&app_handle, &app_data_dir, r, s));

        Self { running, status }
    }

    pub fn status(&self) -> WatchStatus {
        self.status.lock().clone()
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }
}

fn watch_loop(
    app_handle: &AppHandle,
    app_data_dir: &std::path::Path,
    running: Arc<AtomicBool>,
    status: Arc<Mutex<WatchStatus>>,
) {
    let mut last_applied_key: Option<(u32, u32)> = None;
    let mut last_popup_champ: Option<u32> = None;
    let mut ready_check_started: Option<Instant> = None;
    let mut handled_ready_check = false;
    let mut auto_accepted_count: u32 = 0;
    let mut last_emitted: Option<(bool, Option<String>, Option<u32>, Option<String>, bool, u32)> =
        None;

    while running.load(Ordering::SeqCst) {
        let config = app_handle.state::<ConfigState>().get();
        let ep = lcu::endpoint(&config);
        let lcu_connected = ep.is_some();

        let phase = ep.as_ref().and_then(lcu::gameflow_phase);

        // Auto-accept queue when ReadyCheck is active.
        if phase.as_deref() == Some("ReadyCheck") {
            let started = *ready_check_started.get_or_insert_with(Instant::now);
            if config.auto_accept_enabled && !handled_ready_check {
                let delay = Duration::from_millis(config.auto_accept_delay_ms.min(9000));
                if started.elapsed() >= delay {
                    if let Some(endpoint) = ep.as_ref() {
                        match lcu::ready_check_player_response(endpoint).as_deref() {
                            Some("None") | None => match lcu::accept_ready_check(endpoint) {
                                Ok(()) => {
                                    handled_ready_check = true;
                                    auto_accepted_count = auto_accepted_count.saturating_add(1);
                                    tracing::info!(
                                        delay_ms = config.auto_accept_delay_ms,
                                        "Auto-accepted ReadyCheck"
                                    );
                                }
                                Err(e) => {
                                    tracing::warn!("Auto-accept failed: {e}");
                                }
                            },
                            Some("Accepted") | Some("Declined") => {
                                handled_ready_check = true;
                            }
                            _ => {}
                        }
                    }
                }
            }
        } else {
            ready_check_started = None;
            handled_ready_check = false;
        }

        let sel = if phase.as_deref() == Some("ChampSelect") || phase.is_none() {
            ep.as_ref().and_then(lcu::selection)
        } else {
            None
        };

        match sel {
            None => {
                last_applied_key = None;
                last_popup_champ = None;
                {
                    let mut st = status.lock();
                    st.lcu_connected = lcu_connected;
                    st.gameflow_phase = phase.clone();
                    st.current_champion = None;
                    st.assigned_position = None;
                    st.is_locked = false;
                    st.auto_accepted_count = auto_accepted_count;
                }
                let sig = (
                    lcu_connected,
                    phase.clone(),
                    None,
                    None,
                    false,
                    auto_accepted_count,
                );
                if last_emitted.as_ref() != Some(&sig) {
                    last_emitted = Some(sig);
                    let _ = app_handle.emit("lcu-status", status.lock().clone());
                }
            }
            Some(sel) => {
                let current_champ = (sel.champion_id > 0).then_some(sel.champion_id);

                // 1. Auto bring window to foreground when champion is locked / picked!
                if config.auto_focus_on_pick
                    && sel.is_locked
                    && sel.champion_id > 0
                    && last_popup_champ != Some(sel.champion_id)
                {
                    last_popup_champ = Some(sel.champion_id);
                    bring_main_window_to_front(app_handle);
                    tracing::info!(
                        champion_id = sel.champion_id,
                        "Brought window to foreground on champion pick"
                    );
                }

                // 2. Auto-apply non-base client skin selection if enabled
                let mut applied_info = None;
                if config.auto_swap_enabled && sel.champion_id > 0 && sel.skin_id > 0 {
                    let base = sel.champion_id.saturating_mul(1000);
                    if sel.skin_id != base {
                        let key = (sel.champion_id, sel.skin_id);
                        if last_applied_key != Some(key) {
                            if let Ok(roster) = catalog::get_heroes(app_data_dir, false) {
                                if let Some(hero) =
                                    roster.heroes.iter().find(|h| h.id == sel.champion_id)
                                {
                                    match swap::overlay_apply(
                                        &config,
                                        app_data_dir,
                                        &hero.alias,
                                        sel.champion_id,
                                        sel.skin_id,
                                    ) {
                                        Ok(_) => {
                                            last_applied_key = Some(key);
                                            applied_info = Some(AutoAppliedInfo {
                                                champion_id: sel.champion_id,
                                                skin_id: sel.skin_id,
                                                character: hero.alias.to_ascii_lowercase(),
                                            });
                                        }
                                        Err(e) => {
                                            tracing::warn!("Auto-swap failed: {e}");
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                {
                    let mut st = status.lock();
                    st.lcu_connected = true;
                    st.gameflow_phase = phase.clone();
                    st.current_champion = current_champ;
                    st.assigned_position = sel.assigned_position.clone();
                    st.is_locked = sel.is_locked;
                    st.auto_accepted_count = auto_accepted_count;
                    if let Some(info) = applied_info.clone() {
                        st.last_auto_applied = Some(info);
                    }
                }

                let sig = (
                    true,
                    phase.clone(),
                    current_champ,
                    sel.assigned_position.clone(),
                    sel.is_locked,
                    auto_accepted_count,
                );
                if last_emitted.as_ref() != Some(&sig) || applied_info.is_some() {
                    last_emitted = Some(sig);
                    let _ = app_handle.emit("lcu-status", status.lock().clone());
                }
            }
        }

        let sleep_dur = match phase.as_deref() {
            Some("ReadyCheck") | Some("ChampSelect") => POLL_ACTIVE,
            _ => POLL_IDLE,
        };
        std::thread::sleep(sleep_dur);
    }
}

/// Reliably bring the main window in front of LeagueClientUx.exe on Windows.
pub fn bring_main_window_to_front(app_handle: &AppHandle) {
    let Some(win) = app_handle.get_webview_window("main") else {
        return;
    };
    let _ = win.unminimize();
    let _ = win.show();
    let _ = win.set_always_on_top(true);
    let _ = win.set_focus();

    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        force_foreground_win32(hwnd.0 as isize);
    }

    let _ = win.set_always_on_top(false);
}

#[cfg(windows)]
fn force_foreground_win32(hwnd: isize) {
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow,
        ShowWindow, SW_RESTORE, SW_SHOW,
    };

    unsafe {
        let target = hwnd as HWND;
        let fg = GetForegroundWindow();
        let fg_tid = if fg.is_null() {
            0
        } else {
            GetWindowThreadProcessId(fg, std::ptr::null_mut())
        };
        let cur_tid = GetCurrentThreadId();

        let attached = fg_tid != 0 && fg_tid != cur_tid && AttachThreadInput(fg_tid, cur_tid, 1) != 0;
        ShowWindow(target, SW_RESTORE);
        ShowWindow(target, SW_SHOW);
        BringWindowToTop(target);
        SetForegroundWindow(target);
        if attached {
            AttachThreadInput(fg_tid, cur_tid, 0);
        }
    }
}
