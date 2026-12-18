use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use fs_err as fs;
use parking_lot::Mutex;
use serde::Serialize;

use crate::error::{AppError, AppResult};

pub const LOADER_EXE_NAME: &str = "skinforge-inj.exe";
pub const LOADER_DLL_NAME: &str = "cslol-dll-legacy.dll";
const LEGACY_LOADER_EXE_NAME: &str = "cslol-inj.exe";

const EMBEDDED_LOADER_EXE: &[u8] = include_bytes!("../resources/skinforge-inj.exe");
const EMBEDDED_LOADER_DLL: &[u8] = include_bytes!("../resources/cslol-dll-legacy.dll");

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PatcherStatus {
    pub running: bool,
    pub state: Option<String>,
    pub error: Option<String>,
    pub log_path: Option<String>,
    pub game_running: bool,
}

#[derive(Clone, Copy)]
struct Handle {
    process: isize,
    job: isize,
}
unsafe impl Send for Handle {}

#[cfg(windows)]
mod elevated {
    use super::{AppError, AppResult, Handle, LOADER_EXE_NAME};
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, TerminateProcess, WaitForSingleObject,
    };
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };

    const STILL_ACTIVE: u32 = 259;
    const ERROR_CANCELLED: i32 = 1223;

    fn wide(text: &str) -> Vec<u16> {
        std::ffi::OsStr::new(text)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    pub fn spawn_runas(exe: &str, args: &str) -> AppResult<Handle> {
        let verb = wide("runas");
        let file = wide(exe);
        let params = wide(args);
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ptr();
        info.nShow = 0;

        let ok = unsafe { ShellExecuteExW(&mut info) };
        if ok == 0 {
            let err = std::io::Error::last_os_error();
            if err.raw_os_error() == Some(ERROR_CANCELLED) {
                return Err(AppError::msg("管理员权限确认被取消，无法启动注入服务"));
            }
            return Err(AppError::msg(format!(
                "启动 {LOADER_EXE_NAME} 失败: {err}"
            )));
        }
        if info.hProcess.is_null() {
            return Err(AppError::msg("注入服务已启动但未返回进程句柄"));
        }

        let job = unsafe {
            let j = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if j.is_null() {
                std::ptr::null_mut()
            } else {
                let mut limit: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let ok = SetInformationJobObject(
                    j,
                    JobObjectExtendedLimitInformation,
                    &limit as *const _ as *const _,
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                ) != 0
                    && AssignProcessToJobObject(j, info.hProcess as HANDLE) != 0;
                if ok {
                    j
                } else {
                    CloseHandle(j);
                    std::ptr::null_mut()
                }
            }
        };

        Ok(Handle {
            process: info.hProcess as isize,
            job: job as isize,
        })
    }

    pub fn run_and_wait(exe: &str, args: &str) -> AppResult<()> {
        let verb = wide("runas");
        let file = wide(exe);
        let params = wide(args);
        let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
        info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
        info.fMask = SEE_MASK_NOCLOSEPROCESS;
        info.lpVerb = verb.as_ptr();
        info.lpFile = file.as_ptr();
        info.lpParameters = params.as_ptr();
        info.nShow = 0;

        if unsafe { ShellExecuteExW(&mut info) } == 0 {
            return Err(AppError::msg("无法提权停止注入服务"));
        }
        if !info.hProcess.is_null() {
            unsafe {
                WaitForSingleObject(info.hProcess, 8_000);
                CloseHandle(info.hProcess);
            }
        }
        Ok(())
    }

    pub fn alive(handle: Handle) -> bool {
        let mut code = 0u32;
        let ok = unsafe { GetExitCodeProcess(handle.process as HANDLE, &mut code) };
        ok != 0 && code == STILL_ACTIVE
    }

    pub fn kill(handle: Handle) {
        unsafe {
            if handle.job != 0 {
                TerminateJobObject(handle.job as HANDLE, 0);
                CloseHandle(handle.job as HANDLE);
            } else {
                TerminateProcess(handle.process as HANDLE, 0);
            }
            CloseHandle(handle.process as HANDLE);
        }
    }
}

#[cfg(windows)]
mod probe {
    use super::{LEGACY_LOADER_EXE_NAME, LOADER_EXE_NAME};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, TerminateProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE,
    };

    const STILL_ACTIVE: u32 = 259;

    pub fn game_pid() -> Option<u32> {
        find_alive("League of Legends.exe")
    }

    pub fn loader_pid() -> Option<u32> {
        find_alive(LOADER_EXE_NAME).or_else(|| find_alive(LEGACY_LOADER_EXE_NAME))
    }

    pub fn kill_loader() -> bool {
        let Some(pid) = loader_pid() else {
            return false;
        };
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if h.is_null() {
                return false;
            }
            let ok = TerminateProcess(h, 0) != 0;
            CloseHandle(h);
            ok
        }
    }

    fn find_alive(name: &str) -> Option<u32> {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE || snap.is_null() {
                return None;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut found = None;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let end = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let listed = String::from_utf16_lossy(&entry.szExeFile[..end]);
                    if listed.eq_ignore_ascii_case(name) {
                        let pid = entry.th32ProcessID;
                        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
                        if !h.is_null() {
                            let mut code = 0u32;
                            let active =
                                GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE;
                            CloseHandle(h);
                            if active {
                                found = Some(pid);
                                break;
                            }
                        } else {
                            // Elevated process we can't query without elevation -> still running
                            found = Some(pid);
                            break;
                        }
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            found
        }
    }
}

#[derive(Default)]
struct Inner {
    handle: Option<Handle>,
    status: PatcherStatus,
    log_path: Option<PathBuf>,
    log_offset: u64,
    log_pending: String,
    saw_attached: bool,
    saw_injected: bool,
}

#[derive(Default)]
pub struct PatcherState {
    inner: Arc<Mutex<Inner>>,
}

impl PatcherState {
    pub fn start(
        &self,
        app_data_dir: &Path,
        overlay_dir: &Path,
        verbose: bool,
    ) -> AppResult<PatcherStatus> {
        let mut inner = self.inner.lock();
        if inner.handle.is_some_and(elevated::alive) || probe::loader_pid().is_some() {
            return Ok(self.compute_status(&mut inner));
        }

        let loader_dir = app_data_dir.join("loader");
        let host = unpack_loader(&loader_dir)?;
        let dll = loader_dir.join(LOADER_DLL_NAME);
        let logs_dir = app_data_dir.join("logs");
        fs::create_dir_all(&logs_dir)?;
        fs::create_dir_all(overlay_dir)?;

        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
        let log_path = logs_dir.join(format!("loader-{stamp}.log"));
        let cmd_path = loader_dir.join("loader-run.cmd");

        let esc = |p: &Path| p.to_string_lossy().replace('%', "%%");
        let verbose_arg = if verbose { " --verbose" } else { "" };
        let script = format!(
            "@echo off\r\n\"{}\" --dll \"{}\" --overlay \"{}\"{} > \"{}\" 2>&1\r\nexit /b\r\n",
            esc(&host),
            esc(&dll),
            esc(overlay_dir),
            verbose_arg,
            esc(&log_path)
        );
        write_oem_script(&cmd_path, &script)?;

        let comspec = std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into());
        let args = format!("/c call \"{}\"", cmd_path.display());
        let handle = elevated::spawn_runas(&comspec, &args)?;

        inner.handle = Some(handle);
        inner.log_path = Some(log_path.clone());
        inner.log_offset = 0;
        inner.log_pending.clear();
        inner.saw_attached = false;
        inner.saw_injected = false;
        inner.status = PatcherStatus {
            running: true,
            state: Some("scanning".into()),
            error: None,
            log_path: Some(log_path.display().to_string()),
            game_running: probe::game_pid().is_some(),
        };

        Ok(inner.status.clone())
    }

    pub fn stop(&self) -> AppResult<()> {
        let mut inner = self.inner.lock();
        if probe::game_pid().is_some() {
            return Err(AppError::msg("游戏正在运行中，请在对局结束后再停止注入服务"));
        }
        if let Some(h) = inner.handle.take() {
            elevated::kill(h);
        }
        if probe::loader_pid().is_some() && !probe::kill_loader() {
            let _ = elevated::run_and_wait(
                "taskkill.exe",
                &format!("/F /IM {LOADER_EXE_NAME} /IM {LEGACY_LOADER_EXE_NAME}"),
            );
        }
        inner.status.running = false;
        inner.status.state = None;
        inner.status.error = None;
        inner.saw_attached = false;
        inner.saw_injected = false;
        Ok(())
    }

    pub fn status(&self) -> PatcherStatus {
        let mut inner = self.inner.lock();
        self.compute_status(&mut inner)
    }

    fn compute_status(&self, inner: &mut Inner) -> PatcherStatus {
        refresh_from_log(inner);
        inner.status.game_running = probe::game_pid().is_some();

        let alive = inner.handle.is_some_and(elevated::alive);
        let external = !alive && probe::loader_pid().is_some();

        if alive || external {
            inner.status.running = true;
            if inner.status.error.is_some() {
                inner.status.state = Some("failed".into());
            } else if inner.saw_injected {
                inner.status.state = Some("injected".into());
            } else if inner.saw_attached || inner.status.game_running {
                inner.status.state = Some("attached".into());
            } else {
                inner.status.state = Some("scanning".into());
            }
        } else {
            inner.handle = None;
            inner.status.running = false;
            inner.status.state = inner.status.error.as_ref().map(|_| "failed".to_string());
        }
        inner.status.clone()
    }
}

fn unpack_loader(dir: &Path) -> AppResult<PathBuf> {
    fs::create_dir_all(dir)?;
    let host = dir.join(LOADER_EXE_NAME);
    write_if_changed(&host, EMBEDDED_LOADER_EXE)?;
    write_if_changed(&dir.join(LOADER_DLL_NAME), EMBEDDED_LOADER_DLL)?;
    Ok(host)
}

fn write_if_changed(path: &Path, bytes: &[u8]) -> AppResult<()> {
    if fs::read(path).is_ok_and(|held| held == bytes) {
        return Ok(());
    }
    fs::write(path, bytes)?;
    Ok(())
}

#[cfg(windows)]
fn write_oem_script(path: &Path, script: &str) -> AppResult<()> {
    use windows_sys::Win32::Globalization::{GetOEMCP, WideCharToMultiByte};

    let wide: Vec<u16> = script.encode_utf16().collect();
    let mut bytes = vec![0u8; wide.len() * 2 + 1];
    let written = unsafe {
        WideCharToMultiByte(
            GetOEMCP(),
            0,
            wide.as_ptr(),
            wide.len() as i32,
            bytes.as_mut_ptr(),
            bytes.len() as i32,
            std::ptr::null(),
            std::ptr::null_mut(),
        )
    };
    if written <= 0 {
        fs::write(path, script)?;
        return Ok(());
    }
    bytes.truncate(written as usize);
    fs::write(path, bytes)?;
    Ok(())
}

#[cfg(not(windows))]
fn write_oem_script(path: &Path, script: &str) -> AppResult<()> {
    fs::write(path, script)?;
    Ok(())
}

fn refresh_from_log(inner: &mut Inner) {
    let Some(path) = inner.log_path.clone() else {
        return;
    };
    let Ok(mut file) = fs::File::open(&path) else {
        return;
    };
    let Ok(len) = file.metadata().map(|m| m.len()) else {
        return;
    };
    if len <= inner.log_offset {
        return;
    }
    if file.seek(SeekFrom::Start(inner.log_offset)).is_err() {
        return;
    }
    let mut chunk = Vec::new();
    if file.read_to_end(&mut chunk).is_err() {
        return;
    }
    inner.log_offset += chunk.len() as u64;

    let text = String::from_utf8_lossy(&chunk);
    inner.log_pending.push_str(&text);

    while let Some(pos) = inner.log_pending.find('\n') {
        let line = inner.log_pending[..pos].trim().to_owned();
        inner.log_pending.drain(..=pos);
        if line.is_empty() {
            continue;
        }
        if line.contains("[inj] game exited") {
            inner.saw_attached = false;
            inner.saw_injected = false;
            inner.status.error = None;
        } else if line.contains("Init done!") || line.contains("[inj] hooked") {
            inner.saw_injected = true;
            inner.status.error = None;
        } else if line.contains("[inj] found game") || line.contains("[inj] hooking") {
            inner.saw_attached = true;
        } else if line.contains("Failed to hook")
            || line.contains("[inj] error")
            || line.contains("[inj] failed")
        {
            inner.status.error = Some(line.chars().take(260).collect());
        }
    }
}
