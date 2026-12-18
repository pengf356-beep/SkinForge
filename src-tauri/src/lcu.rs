use std::collections::HashMap;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use fs_err as fs;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::config::AppConfig;
use crate::error::{AppError, AppResult};

const LOCKFILES: [&str; 3] = [
    "LeagueClientUx.lockfile",
    "lockfile",
    "LeagueClient/lockfile",
];
const SESSION: &str = "/lol-champ-select/v1/session";
const GAMEFLOW_PHASE: &str = "/lol-gameflow/v1/gameflow-phase";
const READY_CHECK: &str = "/lol-matchmaking/v1/ready-check";
const READY_CHECK_ACCEPT: &str = "/lol-matchmaking/v1/ready-check/accept";
const PERKS_PAGES: &str = "/lol-perks/v1/pages";
const PERKS_INVENTORY: &str = "/lol-perks/v1/inventory";
const PERKS_CURRENT_PAGE: &str = "/lol-perks/v1/currentpage";
const CURRENT_SUMMONER: &str = "/lol-summoner/v1/current-summoner";
const SKINFORGE_RUNE_PREFIX: &str = "[SkinForge]";

#[derive(Debug, Clone)]
pub struct Endpoint {
    pub port: u16,
    pub password: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Selection {
    pub champion_id: u32,
    pub skin_id: u32,
    /// True once the player locked their champion (or in modes like ARAM without lock actions).
    pub is_locked: bool,
    /// Normalized lane slug ("top" | "jungle" | "mid" | "adc" | "support") if assigned.
    pub assigned_position: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuneApplyRequest {
    pub name: String,
    pub primary_style_id: u32,
    pub sub_style_id: u32,
    pub selected_perk_ids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuneApplyResult {
    pub page_id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSetBlockInput {
    pub title: String,
    pub items: Vec<u32>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSetApplyRequest {
    pub champion_id: u32,
    pub champion_name: String,
    pub lane_label: String,
    pub source_label: String,
    pub blocks: Vec<ItemSetBlockInput>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSetApplyResult {
    pub uid: String,
    pub title: String,
    pub block_count: usize,
}

pub fn endpoint(config: &AppConfig) -> Option<Endpoint> {
    if let Some(path) = config.league_path.as_ref() {
        let mut roots = vec![path.clone()];
        if let Some(parent) = path.parent() {
            roots.push(parent.to_path_buf());
        }
        for root in roots {
            for name in LOCKFILES {
                let candidate = root.join(name);
                if let Ok(text) = fs::read_to_string(&candidate) {
                    if let Some(ep) = parse_lockfile(&text) {
                        return Some(ep);
                    }
                }
            }
        }
    }
    endpoint_from_process()
}

fn process_cache() -> &'static Mutex<Option<(u32, Endpoint)>> {
    static CACHE: OnceLock<Mutex<Option<(u32, Endpoint)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn invalidate_process_cache() {
    *process_cache().lock() = None;
}

fn parse_command_line(cmd: &str) -> Option<Endpoint> {
    let mut port: Option<u16> = None;
    let mut password: Option<String> = None;
    for raw in cmd.split_whitespace() {
        let token = raw.trim_matches('"');
        if let Some(value) = token.strip_prefix("--app-port=") {
            port = value.trim_matches('"').parse().ok();
        } else if let Some(value) = token.strip_prefix("--remoting-auth-token=") {
            let trimmed = value.trim_matches('"');
            if !trimmed.is_empty() {
                password = Some(trimmed.to_owned());
            }
        }
    }
    Some(Endpoint {
        port: port?,
        password: password?,
    })
}

#[cfg(windows)]
fn endpoint_from_process() -> Option<Endpoint> {
    let pid = find_client_ux_pid()?;
    if let Some((cached_pid, ep)) = process_cache().lock().as_ref() {
        if *cached_pid == pid {
            return Some(ep.clone());
        }
    }
    let cmd = read_process_command_line(pid)?;
    let ep = parse_command_line(&cmd)?;
    tracing::info!(pid, port = ep.port, "LCU connected via LeagueClientUx.exe");
    *process_cache().lock() = Some((pid, ep.clone()));
    Some(ep)
}

#[cfg(not(windows))]
fn endpoint_from_process() -> Option<Endpoint> {
    None
}

#[cfg(windows)]
fn find_client_ux_pid() -> Option<u32> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE || snapshot.is_null() {
            return None;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = None;
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                let end = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                if name.eq_ignore_ascii_case("LeagueClientUx.exe") {
                    found = Some(entry.th32ProcessID);
                    break;
                }
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
        found
    }
}

#[cfg(windows)]
fn read_process_command_line(pid: u32) -> Option<String> {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};

    const PROCESS_COMMAND_LINE_INFORMATION: u32 = 60;

    #[repr(C)]
    struct UnicodeString {
        length: u16,
        maximum_length: u16,
        buffer: *const u16,
    }

    #[link(name = "ntdll")]
    extern "system" {
        fn NtQueryInformationProcess(
            process_handle: HANDLE,
            process_information_class: u32,
            process_information: *mut u8,
            process_information_length: u32,
            return_length: *mut u32,
        ) -> i32;
    }

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut capacity: u32 = 4096;
        let mut buf: Vec<u8> = vec![0u8; capacity as usize];
        let mut needed: u32 = 0;

        let mut status = NtQueryInformationProcess(
            handle,
            PROCESS_COMMAND_LINE_INFORMATION,
            buf.as_mut_ptr(),
            capacity,
            &mut needed,
        );
        if status < 0 && needed > capacity && needed <= 1024 * 1024 {
            capacity = needed + 64;
            buf.resize(capacity as usize, 0);
            status = NtQueryInformationProcess(
                handle,
                PROCESS_COMMAND_LINE_INFORMATION,
                buf.as_mut_ptr(),
                capacity,
                &mut needed,
            );
        }
        CloseHandle(handle);

        if status < 0 || buf.len() < std::mem::size_of::<UnicodeString>() {
            return None;
        }
        let us = &*(buf.as_ptr() as *const UnicodeString);
        if us.buffer.is_null() || us.length == 0 {
            return None;
        }
        let start = buf.as_ptr() as usize;
        let end = start + buf.len();
        let ptr = us.buffer as usize;
        let byte_len = us.length as usize;
        if ptr < start || ptr.saturating_add(byte_len) > end {
            return None;
        }
        let units = std::slice::from_raw_parts(us.buffer, byte_len / 2);
        Some(String::from_utf16_lossy(units))
    }
}

fn parse_lockfile(text: &str) -> Option<Endpoint> {
    let mut fields = text.trim().split(':');
    fields.next()?;
    fields.next()?;
    let port = fields.next()?.parse().ok()?;
    let fourth = fields.next()?;
    let fifth = fields.next()?;
    let is_proto = |f: &str| f.eq_ignore_ascii_case("http") || f.eq_ignore_ascii_case("https");
    let password = if is_proto(fifth) {
        fourth
    } else if is_proto(fourth) {
        fifth
    } else {
        fourth
    };
    if password.is_empty() {
        return None;
    }
    Some(Endpoint {
        port,
        password: password.to_owned(),
    })
}

fn http_client() -> Option<&'static reqwest::blocking::Client> {
    static CLIENT: OnceLock<Option<reqwest::blocking::Client>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::blocking::Client::builder()
                .no_proxy()
                .danger_accept_invalid_certs(true)
                .timeout(Duration::from_secs(4))
                .build()
                .ok()
        })
        .as_ref()
}

fn lcu_request(
    endpoint: &Endpoint,
    method: reqwest::Method,
    path: &str,
    body: Option<&Value>,
) -> AppResult<(u16, String)> {
    let client = http_client().ok_or_else(|| AppError::msg("无法初始化 LCU HTTP 客户端"))?;
    let url = format!("https://127.0.0.1:{}{}", endpoint.port, path);
    let mut req = client
        .request(method, &url)
        .basic_auth("riot", Some(&endpoint.password));
    if let Some(payload) = body {
        let serialized = serde_json::to_string(payload)?;
        req = req
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .body(serialized);
    }
    let resp = match req.send() {
        Ok(r) => r,
        Err(e) => {
            invalidate_process_cache();
            return Err(AppError::msg(format!("连接英雄联盟客户端失败: {e}")));
        }
    };
    let status = resp.status().as_u16();
    let text = resp.text().unwrap_or_default();
    Ok((status, text))
}

fn lcu_get_json(endpoint: &Endpoint, path: &str) -> AppResult<Value> {
    let (status, text) = lcu_request(endpoint, reqwest::Method::GET, path, None)?;
    if !(200..300).contains(&status) {
        return Err(AppError::msg(format!(
            "LCU GET {path} 返回状态 {status}: {}",
            text.chars().take(160).collect::<String>()
        )));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text).map_err(AppError::from)
}

pub fn normalize_lane(raw: &str) -> Option<String> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "top" => Some("top".to_owned()),
        "jungle" | "jg" | "jug" => Some("jungle".to_owned()),
        "mid" | "middle" => Some("mid".to_owned()),
        "adc" | "bottom" | "bot" => Some("adc".to_owned()),
        "support" | "utility" | "sup" => Some("support".to_owned()),
        _ => None,
    }
}

pub fn gameflow_phase(endpoint: &Endpoint) -> Option<String> {
    let val = lcu_get_json(endpoint, GAMEFLOW_PHASE).ok()?;
    val.as_str().map(str::to_owned)
}

pub fn ready_check_player_response(endpoint: &Endpoint) -> Option<String> {
    let val = lcu_get_json(endpoint, READY_CHECK).ok()?;
    val.get("playerResponse")
        .and_then(Value::as_str)
        .map(str::to_owned)
}

pub fn accept_ready_check(endpoint: &Endpoint) -> AppResult<()> {
    let (status, text) = lcu_request(endpoint, reqwest::Method::POST, READY_CHECK_ACCEPT, None)?;
    if !(200..300).contains(&status) {
        return Err(AppError::msg(format!(
            "自动接受对局失败 ({status}): {}",
            text.chars().take(120).collect::<String>()
        )));
    }
    Ok(())
}

pub fn apply_rune_page(endpoint: &Endpoint, req: &RuneApplyRequest) -> AppResult<RuneApplyResult> {
    if req.primary_style_id == 0 || req.sub_style_id == 0 || req.selected_perk_ids.len() != 9 {
        return Err(AppError::msg(format!(
            "符文数据不完整（需要 9 个符文 ID，当前 {} 个）",
            req.selected_perk_ids.len()
        )));
    }

    let pages_val = lcu_get_json(endpoint, PERKS_PAGES)?;
    let pages = pages_val
        .as_array()
        .ok_or_else(|| AppError::msg("客户端返回的符文页格式异常"))?;

    let owned_page_count = lcu_get_json(endpoint, PERKS_INVENTORY)
        .ok()
        .and_then(|v| v.get("ownedPageCount").and_then(Value::as_u64))
        .unwrap_or(2) as usize;

    let deletable_pages: Vec<&Value> = pages
        .iter()
        .filter(|p| p.get("isDeletable").and_then(Value::as_bool) == Some(true))
        .collect();

    // Reuse our dedicated [SkinForge] slot first; otherwise if slots are full, replace current/last deletable page.
    let page_to_delete = deletable_pages
        .iter()
        .find(|p| {
            p.get("name")
                .and_then(Value::as_str)
                .is_some_and(|n| n.starts_with(SKINFORGE_RUNE_PREFIX))
        })
        .copied()
        .or_else(|| {
            if deletable_pages.len() >= owned_page_count.max(1) {
                deletable_pages
                    .iter()
                    .find(|p| p.get("current").and_then(Value::as_bool) == Some(true))
                    .or_else(|| deletable_pages.last())
                    .copied()
            } else {
                None
            }
        });

    if let Some(target) = page_to_delete {
        if let Some(id) = target.get("id").and_then(Value::as_i64) {
            let del_path = format!("{PERKS_PAGES}/{id}");
            let _ = lcu_request(endpoint, reqwest::Method::DELETE, &del_path, None);
        }
    }

    let final_name = if req.name.starts_with(SKINFORGE_RUNE_PREFIX) {
        req.name.clone()
    } else {
        format!("{SKINFORGE_RUNE_PREFIX} {}", req.name)
    };

    let payload = json!({
        "name": final_name,
        "primaryStyleId": req.primary_style_id,
        "subStyleId": req.sub_style_id,
        "selectedPerkIds": req.selected_perk_ids,
        "current": true
    });

    let (status, text) = lcu_request(endpoint, reqwest::Method::POST, PERKS_PAGES, Some(&payload))?;
    if !(200..300).contains(&status) {
        return Err(AppError::msg(format!(
            "写入符文页失败 ({status})：请确认未处于无法编辑符文的状态。详情: {}",
            text.chars().take(160).collect::<String>()
        )));
    }

    let created: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let page_id = created.get("id").and_then(Value::as_i64).unwrap_or(0);
    if page_id > 0 {
        let cur_payload = Value::from(page_id);
        let _ = lcu_request(
            endpoint,
            reqwest::Method::PUT,
            PERKS_CURRENT_PAGE,
            Some(&cur_payload),
        );
    }

    Ok(RuneApplyResult {
        page_id,
        name: final_name,
    })
}

fn compact_item_counts(ids: &[u32]) -> Vec<Value> {
    let mut order: Vec<u32> = Vec::new();
    let mut counts: HashMap<u32, u32> = HashMap::new();
    for &id in ids {
        if id == 0 {
            continue;
        }
        if let Some(c) = counts.get_mut(&id) {
            *c += 1;
        } else {
            order.push(id);
            counts.insert(id, 1);
        }
    }
    order
        .into_iter()
        .map(|id| {
            json!({
                "id": id.to_string(),
                "count": counts[&id]
            })
        })
        .collect()
}

pub fn apply_item_set(
    endpoint: &Endpoint,
    req: &ItemSetApplyRequest,
) -> AppResult<ItemSetApplyResult> {
    if req.champion_id == 0 || req.blocks.is_empty() {
        return Err(AppError::msg("装备方案为空，无法同步"));
    }

    let summoner = lcu_get_json(endpoint, CURRENT_SUMMONER)?;
    let summoner_id = summoner
        .get("summonerId")
        .and_then(Value::as_u64)
        .ok_or_else(|| AppError::msg("无法读取当前召唤师 ID，请确认已登录英雄联盟客户端"))?;
    let account_id = summoner
        .get("accountId")
        .and_then(Value::as_u64)
        .unwrap_or(0);

    let sets_path = format!("/lol-item-sets/v1/item-sets/{summoner_id}/sets");
    let mut container = lcu_get_json(endpoint, &sets_path).unwrap_or_else(|_| {
        json!({
            "accountId": account_id,
            "itemSets": [],
            "timestamp": 0
        })
    });

    let uid = format!("skinforge-itemset-{}", req.champion_id);
    let title = format!(
        "[SkinForge] {} · {} ({})",
        req.champion_name, req.lane_label, req.source_label
    );

    let blocks_json: Vec<Value> = req
        .blocks
        .iter()
        .filter_map(|b| {
            let items = compact_item_counts(&b.items);
            if items.is_empty() {
                None
            } else {
                Some(json!({
                    "type": b.title,
                    "hideIfSummonerSpell": "",
                    "showIfSummonerSpell": "",
                    "items": items
                }))
            }
        })
        .collect();

    if blocks_json.is_empty() {
        return Err(AppError::msg("没有有效的装备条目可同步"));
    }
    let block_count = blocks_json.len();

    let new_set = json!({
        "uid": uid,
        "title": title,
        "type": "custom",
        "map": "SR",
        "mode": "any",
        "sortrank": 0,
        "startedFrom": "blank",
        "associatedChampions": [req.champion_id],
        "associatedMaps": [11],
        "preferredItemSlots": [],
        "blocks": blocks_json
    });

    let mut existing: Vec<Value> = container
        .get("itemSets")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    existing.retain(|s| s.get("uid").and_then(Value::as_str) != Some(uid.as_str()));
    existing.insert(0, new_set);

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    if let Some(obj) = container.as_object_mut() {
        if account_id > 0 && obj.get("accountId").and_then(Value::as_u64).unwrap_or(0) == 0 {
            obj.insert("accountId".to_owned(), json!(account_id));
        }
        obj.insert("itemSets".to_owned(), Value::Array(existing));
        obj.insert("timestamp".to_owned(), json!(now_ms));
    }

    let (status, text) = lcu_request(
        endpoint,
        reqwest::Method::PUT,
        &sets_path,
        Some(&container),
    )?;
    if !(200..300).contains(&status) {
        return Err(AppError::msg(format!(
            "同步装备方案失败 ({status}): {}",
            text.chars().take(160).collect::<String>()
        )));
    }

    Ok(ItemSetApplyResult {
        uid,
        title,
        block_count,
    })
}

pub fn selection(endpoint: &Endpoint) -> Option<Selection> {
    let url = format!("https://127.0.0.1:{}{}", endpoint.port, SESSION);
    let client = http_client()?;

    let resp = match client
        .get(url)
        .basic_auth("riot", Some(&endpoint.password))
        .send()
    {
        Ok(r) => r,
        Err(_) => {
            invalidate_process_cache();
            return None;
        }
    };
    let resp = resp.error_for_status().ok()?;
    let session: Value = serde_json::from_str(&resp.text().ok()?).ok()?;

    let local = session.get("localPlayerCellId")?.as_i64()?;
    let player = session
        .get("myTeam")?
        .as_array()?
        .iter()
        .find(|entry| entry.get("cellId").and_then(Value::as_i64) == Some(local))?;

    let champion_id = player.get("championId").and_then(Value::as_u64).unwrap_or(0) as u32;
    let pick_intent = player
        .get("championPickIntent")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    let skin_id = player
        .get("selectedSkinId")
        .and_then(Value::as_u64)
        .unwrap_or(0) as u32;
    let assigned_position = player
        .get("assignedPosition")
        .and_then(Value::as_str)
        .and_then(normalize_lane);

    // Determine whether the player has locked in their champion.
    let mut found_pick_action = false;
    let mut locked = false;
    if let Some(groups) = session.get("actions").and_then(Value::as_array) {
        for group in groups {
            if let Some(actions) = group.as_array() {
                for action in actions {
                    let is_me = action.get("actorCellId").and_then(Value::as_i64) == Some(local);
                    let is_pick = action.get("type").and_then(Value::as_str) == Some("pick");
                    if is_me && is_pick {
                        found_pick_action = true;
                        if action.get("completed").and_then(Value::as_bool) == Some(true) {
                            locked = true;
                        }
                    }
                }
            }
        }
    }

    // In modes without draft pick actions (e.g. ARAM / Quickplay), any non-zero championId is active.
    let effective_champion = if champion_id > 0 {
        champion_id
    } else {
        pick_intent
    };
    let is_locked = if found_pick_action {
        locked && champion_id > 0
    } else {
        champion_id > 0
    };

    Some(Selection {
        champion_id: effective_champion,
        skin_id,
        is_locked,
        assigned_position,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_cmdline() {
        let cmd = r#""C:\WeGameApps\英雄联盟\LeagueClient\LeagueClientUx.exe" "--app-port=12345" "--remoting-auth-token=tok_abc""#;
        let ep = parse_command_line(cmd).expect("parses");
        assert_eq!(ep.port, 12345);
        assert_eq!(ep.password, "tok_abc");
    }
}
