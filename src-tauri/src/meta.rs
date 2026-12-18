use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use crate::catalog::studio_cache as cache;
#[cfg(test)]
use fs_err as fs;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};
use crate::lcu::normalize_lane;

const RUNE_LIST_URL: &str = "https://game.gtimg.cn/images/lol/act/img/js/runeList/rune_list.js";
const ITEMS_URL: &str = "https://game.gtimg.cn/images/lol/act/img/js/items/items.js";
const OPGG_BASE: &str = "https://lol-api-champion.op.gg/api";
const TENCENT_101_BASE: &str = "https://lol.qq.com/act/lbp/common/guides/champDetail";
const BROWSER_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const STATIC_MEM_TTL: Duration = Duration::from_secs(30 * 60);
const STATIC_DISK_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const META_MEM_TTL: Duration = Duration::from_secs(20 * 60);
const META_DISK_TTL: Duration = Duration::from_secs(4 * 60 * 60);

const ALL_LANES: [&str; 5] = ["top", "jungle", "mid", "adc", "support"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticRuneInfo {
    pub id: u32,
    pub name: String,
    pub icon: String,
    pub style_name: String,
    pub slot_label: String,
    pub short_desc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticItemInfo {
    pub id: u32,
    pub name: String,
    pub icon: String,
    pub total_price: u32,
    pub desc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StaticMetaAssets {
    pub version: String,
    pub runes: HashMap<u32, StaticRuneInfo>,
    pub items: HashMap<u32, StaticItemInfo>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CounterInfo {
    pub champion_id: u32,
    pub play: u64,
    pub win: u64,
    pub win_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TierEntry {
    pub champion_id: u32,
    pub position: String,
    pub tier: u8,
    pub rank: u32,
    pub rank_prev: Option<u32>,
    pub win_rate: f64,
    pub pick_rate: f64,
    pub ban_rate: f64,
    pub role_rate: f64,
    pub kda: f64,
    pub play: u64,
    pub counters: Vec<CounterInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TierListData {
    pub region: String,
    pub source: String,
    pub updated_at: u64,
    pub entries: Vec<TierEntry>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuneBuild {
    pub primary_style_id: u32,
    pub sub_style_id: u32,
    pub primary_rune_ids: Vec<u32>,
    pub secondary_rune_ids: Vec<u32>,
    pub stat_mod_ids: Vec<u32>,
    pub play: u64,
    pub win: u64,
    pub win_rate: f64,
    pub pick_rate: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemBuild {
    pub ids: Vec<u32>,
    pub play: u64,
    pub win: u64,
    pub win_rate: f64,
    pub pick_rate: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildSummary {
    pub tier: u8,
    pub rank: u32,
    pub win_rate: f64,
    pub pick_rate: f64,
    pub ban_rate: f64,
    pub kda: f64,
    pub play: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionBuild {
    pub champion_id: u32,
    pub position: String,
    pub available_positions: Vec<String>,
    pub region: String,
    pub source: String,
    pub summary: BuildSummary,
    pub runes: Vec<RuneBuild>,
    pub starter_items: Vec<ItemBuild>,
    pub boots: Vec<ItemBuild>,
    pub core_items: Vec<ItemBuild>,
    pub last_items: Vec<ItemBuild>,
    pub skill_order: Vec<String>,
    pub skill_masteries: Vec<String>,
    pub counters: Vec<CounterInfo>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub stale: bool,
}

fn direct_client() -> AppResult<&'static reqwest::blocking::Client> {
    static CLIENT: OnceLock<Result<reqwest::blocking::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::blocking::Client::builder()
                .no_proxy()
                .user_agent(BROWSER_UA)
                .connect_timeout(Duration::from_secs(4))
                .timeout(Duration::from_secs(9))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| AppError::msg(format!("创建直连网络客户端失败: {e}")))
}

fn proxy_client() -> AppResult<&'static reqwest::blocking::Client> {
    static CLIENT: OnceLock<Result<reqwest::blocking::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::blocking::Client::builder()
                .user_agent(BROWSER_UA)
                .connect_timeout(Duration::from_secs(4))
                .timeout(Duration::from_secs(9))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| AppError::msg(format!("创建代理网络客户端失败: {e}")))
}

fn fetch_direct_text(url: &str) -> AppResult<String> {
    let client = direct_client()?;
    client
        .get(url)
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .and_then(reqwest::blocking::Response::text)
        .map_err(|e| AppError::msg(format!("请求 {url} 失败: {e}")))
}

/// Try direct connection first (avoids stale/closed local proxy env vars), then retry via system proxy.
fn fetch_opgg_text(url: &str) -> AppResult<String> {
    match fetch_direct_text(url) {
        Ok(text) => Ok(text),
        Err(direct_err) => {
            if let Ok(client) = proxy_client() {
                if let Ok(resp) = client.get(url).send().and_then(|r| r.error_for_status()) {
                    if let Ok(text) = resp.text() {
                        return Ok(text);
                    }
                }
            }
            Err(direct_err)
        }
    }
}

fn cache_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("cache")
}

fn now_unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn normalize_region(region: Option<&str>) -> String {
    match region.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("global") => "global".to_owned(),
        _ => "kr".to_owned(),
    }
}

fn ensure_https(url: &str) -> String {
    let trimmed = url.trim();
    if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("https://{rest}")
    } else {
        trimmed.to_owned()
    }
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn static_mem() -> &'static Mutex<Option<(Instant, StaticMetaAssets)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, StaticMetaAssets)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn tier_mem() -> &'static Mutex<HashMap<String, (Instant, TierListData)>> {
    static CACHE: OnceLock<Mutex<HashMap<String, (Instant, TierListData)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn build_mem() -> &'static Mutex<HashMap<(String, u32, String), (Instant, ChampionBuild)>> {
    static CACHE: OnceLock<Mutex<HashMap<(String, u32, String), (Instant, ChampionBuild)>>> =
        OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

pub fn get_static_meta(app_data_dir: &Path, force: bool) -> AppResult<StaticMetaAssets> {
    if !force {
        if let Some((at, data)) = static_mem().lock().as_ref() {
            if at.elapsed() < STATIC_MEM_TTL {
                let mut cloned = data.clone();
                cloned.from_cache = true;
                return Ok(cloned);
            }
        }
    }

    let cache_file = cache_dir(app_data_dir).join("cn_static_meta.json");
    if !force {
        if let Some(mut hit) = cache::load::<StaticMetaAssets>(&cache_file, Some(STATIC_DISK_TTL))
            .filter(|v| !v.items.is_empty() && !v.runes.is_empty()) {
            hit.from_cache = true;
            *static_mem().lock() = Some((Instant::now(), hit.clone()));
            return Ok(hit);
        }
    }
    match fetch_static_meta_online() {
        Ok(data) => {
            cache::save(&cache_file, &data);
            *static_mem().lock() = Some((Instant::now(), data.clone()));
            Ok(data)
        }
        Err(e) => {
            let mut hit = cache::load::<StaticMetaAssets>(&cache_file, None)
                .filter(|v| !v.items.is_empty() && !v.runes.is_empty()).ok_or(e)?;
            hit.from_cache = true;
            hit.stale = true;
            Ok(hit)
        }
    }
}

fn fetch_static_meta_online() -> AppResult<StaticMetaAssets> {
    let rune_raw = fetch_direct_text(RUNE_LIST_URL)?;
    let rune_val: Value = serde_json::from_str(&rune_raw)?;
    let version = rune_val
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned();

    let mut runes = HashMap::new();
    if let Some(map) = rune_val.get("rune").and_then(Value::as_object) {
        for (k, v) in map {
            let Ok(id) = k.parse::<u32>() else {
                continue;
            };
            let name = v
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned();
            let icon = ensure_https(
                v.get("icon")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            );
            let style_name = v
                .get("styleName")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned();
            let slot_label = v
                .get("slotLabel")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned();
            let raw_desc = v
                .get("shortdesc")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .or_else(|| v.get("tooltip").and_then(Value::as_str))
                .unwrap_or_default();
            runes.insert(
                id,
                StaticRuneInfo {
                    id,
                    name,
                    icon,
                    style_name,
                    slot_label,
                    short_desc: strip_html_tags(raw_desc),
                },
            );
        }
    }

    let item_raw = fetch_direct_text(ITEMS_URL)?;
    let item_val: Value = serde_json::from_str(&item_raw)?;
    let mut items = HashMap::new();
    if let Some(arr) = item_val.get("items").and_then(Value::as_array) {
        for v in arr {
            let id = v
                .get("itemId")
                .and_then(|x| x.as_str().and_then(|s| s.parse::<u32>().ok()).or_else(|| x.as_u64().map(|n| n as u32)))
                .unwrap_or(0);
            if id == 0 {
                continue;
            }
            let name = v
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .trim()
                .to_owned();
            let icon = ensure_https(
                v.get("iconPath")
                    .and_then(Value::as_str)
                    .unwrap_or_default(),
            );
            let total_price = v
                .get("total")
                .and_then(|x| x.as_str().and_then(|s| s.parse::<u32>().ok()).or_else(|| x.as_u64().map(|n| n as u32)))
                .unwrap_or(0);
            let raw_desc = v
                .get("item_desc")
                .and_then(Value::as_str)
                .filter(|s| !s.trim().is_empty())
                .or_else(|| v.get("plaintext").and_then(Value::as_str))
                .unwrap_or_default();
            items.insert(
                id,
                StaticItemInfo {
                    id,
                    name,
                    icon,
                    total_price,
                    desc: strip_html_tags(raw_desc),
                },
            );
        }
    }

    if runes.is_empty() || items.is_empty() {
        return Err(AppError::msg("静态数据为空，保留原缓存"));
    }
    Ok(StaticMetaAssets {
        version,
        runes,
        items,
        from_cache: false,
        stale: false,
    })
}

pub fn get_tier_list(
    app_data_dir: &Path,
    region: Option<&str>,
    force: bool,
) -> AppResult<TierListData> {
    let reg = normalize_region(region);
    if !force {
        if let Some((at, data)) = tier_mem().lock().get(&reg) {
            if at.elapsed() < META_MEM_TTL {
                let mut cloned = data.clone();
                cloned.from_cache = true;
                return Ok(cloned);
            }
        }
    }

    let cache_file = cache_dir(app_data_dir).join(format!("opgg_tier_{reg}.json"));
    let valid = |x: &TierListData| x.region == reg && !x.entries.is_empty();
    if !force {
        if let Some(mut hit) = cache::load::<TierListData>(&cache_file, Some(META_DISK_TTL)).filter(valid) {
            hit.from_cache = true;
            tier_mem().lock().insert(reg.clone(), (Instant::now(), hit.clone()));
            return Ok(hit);
        }
    }
    let url = format!("{OPGG_BASE}/{reg}/champions/ranked");
    match fetch_opgg_text(&url).and_then(|raw| parse_opgg_tier_list(&raw, &reg)) {
        Ok(data) => {
            cache::save(&cache_file, &data);
            tier_mem().lock().insert(reg.clone(), (Instant::now(), data.clone()));
            Ok(data)
        }
        Err(e) => {
            let mut hit = cache::load::<TierListData>(&cache_file, None).filter(valid).ok_or(e)?;
            hit.from_cache = true;
            hit.stale = true;
            Ok(hit)
        }
    }
}

fn parse_opgg_tier_list(raw: &str, region: &str) -> AppResult<TierListData> {
    let root: Value = serde_json::from_str(raw)?;
    let arr = root
        .get("data")
        .and_then(Value::as_array)
        .ok_or_else(|| AppError::msg("OP.GG 梯度榜返回格式异常"))?;

    let mut entries = Vec::with_capacity(arr.len() * 2);

    for champ in arr {
        let champion_id = champ.get("id").and_then(Value::as_u64).unwrap_or(0) as u32;
        if champion_id == 0 {
            continue;
        }
        let avg_tier = champ
            .pointer("/average_stats/tier")
            .and_then(Value::as_u64)
            .unwrap_or(5) as u8;

        let Some(positions) = champ.get("positions").and_then(Value::as_array) else {
            continue;
        };
        for pos in positions {
            let Some(pos_name) = pos.get("name").and_then(Value::as_str).and_then(normalize_lane)
            else {
                continue;
            };
            let Some(stats) = pos.get("stats") else {
                continue;
            };
            let tier = stats
                .pointer("/tier_data/tier")
                .and_then(Value::as_u64)
                .map(|t| t as u8)
                .unwrap_or(avg_tier);
            let rank = stats
                .pointer("/tier_data/rank")
                .and_then(Value::as_u64)
                .unwrap_or(999) as u32;
            let rank_prev = stats
                .pointer("/tier_data/rank_prev")
                .and_then(Value::as_u64)
                .map(|r| r as u32);
            let win_rate = stats.get("win_rate").and_then(Value::as_f64).unwrap_or(0.0);
            let pick_rate = stats
                .get("pick_rate")
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            let ban_rate = stats.get("ban_rate").and_then(Value::as_f64).unwrap_or(0.0);
            let role_rate = stats
                .get("role_rate")
                .and_then(Value::as_f64)
                .unwrap_or(0.0);
            let kda = stats.get("kda").and_then(Value::as_f64).unwrap_or(0.0);
            let play = stats.get("play").and_then(Value::as_u64).unwrap_or(0);

            let mut counters = Vec::new();
            if let Some(c_arr) = pos.get("counters").and_then(Value::as_array) {
                for c in c_arr {
                    let cid = c.get("champion_id").and_then(Value::as_u64).unwrap_or(0) as u32;
                    let cplay = c.get("play").and_then(Value::as_u64).unwrap_or(0);
                    let cwin = c.get("win").and_then(Value::as_u64).unwrap_or(0);
                    if cid > 0 && cplay > 0 {
                        counters.push(CounterInfo {
                            champion_id: cid,
                            play: cplay,
                            win: cwin,
                            win_rate: cwin as f64 / cplay as f64,
                        });
                    }
                }
            }

            entries.push(TierEntry {
                champion_id,
                position: pos_name,
                tier,
                rank,
                rank_prev,
                win_rate,
                pick_rate,
                ban_rate,
                role_rate,
                kda,
                play,
                counters,
            });
        }
    }

    if entries.is_empty() {
        return Err(AppError::msg("梯度列表为空，保留原缓存"));
    }
    entries.sort_by(|a, b| {
        a.tier
            .cmp(&b.tier)
            .then_with(|| a.rank.cmp(&b.rank))
            .then_with(|| b.win_rate.total_cmp(&a.win_rate))
    });

    Ok(TierListData {
        region: region.to_owned(),
        source: "opgg".to_owned(),
        updated_at: now_unix_secs(),
        entries,
        from_cache: false,
        stale: false,
    })
}

type BuildKey = (String, u32, String);

fn usable(build: &ChampionBuild, key: &BuildKey) -> bool {
    build.region == key.0 && build.champion_id == key.1 && build.position == key.2
        && (!build.runes.is_empty() || !build.core_items.is_empty())
}

fn build_path(root: &Path, key: &BuildKey) -> PathBuf {
    let (reg, hero, lane) = key;
    cache_dir(root).join(format!("build_{reg}_{hero}_{lane}.json"))
}

fn fresh_build(root: &Path, key: &BuildKey) -> Option<ChampionBuild> {
    if let Some((at, data)) = build_mem().lock().get(key) {
        if at.elapsed() < META_MEM_TTL && usable(data, key) {
            let mut hit = data.clone();
            hit.from_cache = true;
            return Some(hit);
        }
    }
    let mut hit = cache::load::<ChampionBuild>(&build_path(root,key), Some(META_DISK_TTL))
        .filter(|b| usable(b,key))?;
    hit.from_cache = true;
    cache::remember(&mut *build_mem().lock(), key.clone(), hit.clone(), META_MEM_TTL, 96);
    Some(hit)
}

fn champion_rows(root: &Path, reg: &str, id: u32) -> Vec<TierEntry> {
    // The common case only copies the few rows for this champion.
    if let Some((at, data)) = tier_mem().lock().get(reg) {
        if at.elapsed() < META_MEM_TTL {
            return data.entries.iter().filter(|e| e.champion_id == id).cloned().collect();
        }
    }
    get_tier_list(root, Some(reg), false).ok().map(|data| {
        data.entries.into_iter().filter(|e| e.champion_id == id).collect()
    }).unwrap_or_default()
}

pub fn get_champion_build(
    app_data_dir: &Path,
    hero_id: u32,
    position: Option<&str>,
    region: Option<&str>,
    force: bool,
) -> AppResult<ChampionBuild> {
    let reg = normalize_region(region);

    let explicit = position.and_then(normalize_lane);
    // A cached explicit lane must never wait for a leaderboard network round trip.
    if !force {
        if let Some(lane) = explicit.as_ref() {
            if let Some(hit) = fresh_build(app_data_dir, &(reg.clone(), hero_id, lane.clone())) {
                return Ok(hit);
            }
        }
    }
    let mut champ_entries = champion_rows(app_data_dir, &reg, hero_id);
    champ_entries.sort_by(|a, b| {
        b.role_rate
            .total_cmp(&a.role_rate)
            .then_with(|| b.play.cmp(&a.play))
    });

    let available_positions: Vec<String> = if champ_entries.is_empty() {
        ALL_LANES.iter().map(|s| (*s).to_owned()).collect()
    } else {
        champ_entries.iter().map(|e| e.position.clone()).collect()
    };

    let target_lane = position
        .and_then(normalize_lane)
        .unwrap_or_else(|| {
            available_positions
                .first()
                .cloned()
                .unwrap_or_else(|| "mid".to_owned())
        });

    let cache_key = (reg.clone(), hero_id, target_lane.clone());
    if !force && explicit.is_none() {
        if let Some(hit) = fresh_build(app_data_dir, &cache_key) { return Ok(hit); }
    }
    let cache_file = build_path(app_data_dir, &cache_key);
    let tier_entry = champ_entries
        .iter()
        .find(|e| e.position == target_lane)
        .cloned();

    // 1. Primary source: OP.GG
    let opgg_url = format!("{OPGG_BASE}/{reg}/champions/ranked/{hero_id}/{target_lane}");
    let opgg_result = fetch_opgg_text(&opgg_url).and_then(|raw| {
        parse_opgg_champion_build(
            &raw,
            hero_id,
            &target_lane,
            &available_positions,
            &reg,
            tier_entry.as_ref(),
        )
    });

    let final_result = match opgg_result {
        Ok(build) if !build.runes.is_empty() || !build.core_items.is_empty() => Ok(build),
        opgg_err => {
            tracing::warn!(
                hero_id,
                lane = %target_lane,
                "OP.GG build unavailable, falling back to Tencent 101"
            );
            let static_assets = get_static_meta(app_data_dir, false).ok();
            match fetch_tencent_101_build(
                hero_id,
                &target_lane,
                &available_positions,
                &reg,
                static_assets.as_ref(),
            ) {
                Ok(fallback) if !fallback.runes.is_empty() || !fallback.core_items.is_empty() => Ok(fallback),
                Ok(_) => Err(AppError::msg("腾讯 101 暂无有效配装")),
                Err(fallback_err) => match opgg_err {
                    Err(e) => Err(AppError::msg(format!(
                        "OP.GG 与腾讯 101 均加载失败（OP.GG: {e}；101: {fallback_err}）"
                    ))),
                    Ok(_) => Err(fallback_err),
                },
            }
        }
    };

    match final_result {
        Ok(mut data) => {
            data.from_cache = false;
            let actual = (reg.clone(), hero_id, data.position.clone());
            if explicit.is_some() && actual != cache_key {
                if let Some(mut hit) = cache::load::<ChampionBuild>(&cache_file, None)
                    .filter(|b| usable(b, &cache_key)) {
                    hit.from_cache = true;
                    hit.stale = true;
                    return Ok(hit);
                }
                return Err(AppError::msg("当前分路暂无配装，请切换分路"));
            }
            cache::save(&build_path(app_data_dir,&actual), &data);
            cache::remember(&mut *build_mem().lock(), actual, data.clone(), META_MEM_TTL, 96);
            cache::trim_guides(&cache_dir(app_data_dir));
            Ok(data)
        }
        Err(e) => {
            let mut hit = cache::load::<ChampionBuild>(&cache_file, None)
                .filter(|b| usable(b,&cache_key)).ok_or(e)?;
            hit.from_cache = true;
            hit.stale = true;
            Ok(hit)
        }
    }
}

fn parse_u32_vec(v: Option<&Value>) -> Vec<u32> {
    v.and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_u64().map(|n| n as u32))
                .filter(|&n| n > 0)
                .collect()
        })
        .unwrap_or_default()
}

fn parse_opgg_item_builds(arr: Option<&Value>, limit: usize) -> Vec<ItemBuild> {
    let mut out = Vec::new();
    let Some(list) = arr.and_then(Value::as_array) else {
        return out;
    };
    for item in list.iter().take(limit) {
        let ids = parse_u32_vec(item.get("ids"));
        if ids.is_empty() {
            continue;
        }
        let play = item.get("play").and_then(Value::as_u64).unwrap_or(0);
        let win = item.get("win").and_then(Value::as_u64).unwrap_or(0);
        let pick_rate = item
            .get("pick_rate")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        let win_rate = if play > 0 {
            win as f64 / play as f64
        } else {
            0.0
        };
        out.push(ItemBuild {
            ids,
            play,
            win,
            win_rate,
            pick_rate,
        });
    }
    out
}

fn parse_opgg_champion_build(
    raw: &str,
    hero_id: u32,
    lane: &str,
    available_positions: &[String],
    region: &str,
    tier_entry: Option<&TierEntry>,
) -> AppResult<ChampionBuild> {
    let root: Value = serde_json::from_str(raw)?;
    let data = root
        .get("data")
        .ok_or_else(|| AppError::msg("OP.GG 英雄出装返回数据为空"))?;

    let mut runes = Vec::new();
    if let Some(arr) = data.get("runes").and_then(Value::as_array) {
        for r in arr.iter().take(4) {
            let primary_style_id = r
                .get("primary_page_id")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32;
            let sub_style_id = r
                .get("secondary_page_id")
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32;
            let primary_rune_ids = parse_u32_vec(r.get("primary_rune_ids"));
            let secondary_rune_ids = parse_u32_vec(r.get("secondary_rune_ids"));
            let stat_mod_ids = parse_u32_vec(r.get("stat_mod_ids"));
            if primary_style_id == 0
                || sub_style_id == 0
                || primary_rune_ids.len() != 4
                || secondary_rune_ids.len() != 2
                || stat_mod_ids.len() != 3
            {
                continue;
            }
            let play = r.get("play").and_then(Value::as_u64).unwrap_or(0);
            let win = r.get("win").and_then(Value::as_u64).unwrap_or(0);
            let pick_rate = r.get("pick_rate").and_then(Value::as_f64).unwrap_or(0.0);
            let win_rate = if play > 0 {
                win as f64 / play as f64
            } else {
                0.0
            };
            runes.push(RuneBuild {
                primary_style_id,
                sub_style_id,
                primary_rune_ids,
                secondary_rune_ids,
                stat_mod_ids,
                play,
                win,
                win_rate,
                pick_rate,
            });
        }
    }

    let starter_items = parse_opgg_item_builds(data.get("starter_items"), 3);
    let boots = parse_opgg_item_builds(data.get("boots"), 3);
    let core_items = parse_opgg_item_builds(data.get("core_items"), 4);

    // Deduplicate single situational/last items so the shop block stays tidy.
    let mut seen_last = HashSet::new();
    let mut last_items = Vec::new();
    for it in parse_opgg_item_builds(data.get("last_items"), 16) {
        if let Some(&first_id) = it.ids.first() {
            if seen_last.insert(first_id) {
                last_items.push(it);
                if last_items.len() >= 8 {
                    break;
                }
            }
        }
    }

    let skill_order: Vec<String> = data
        .get("skills")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|s| s.get("order"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default();

    let skill_masteries: Vec<String> = data
        .get("skill_masteries")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|s| s.get("ids"))
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_else(|| infer_skill_masteries(&skill_order));

    let summary = if let Some(te) = tier_entry {
        BuildSummary {
            tier: te.tier,
            rank: te.rank,
            win_rate: te.win_rate,
            pick_rate: te.pick_rate,
            ban_rate: te.ban_rate,
            kda: te.kda,
            play: te.play,
        }
    } else {
        let avg = data.pointer("/summary/average_stats");
        BuildSummary {
            tier: avg
                .and_then(|a| a.get("tier"))
                .and_then(Value::as_u64)
                .unwrap_or(0) as u8,
            rank: avg
                .and_then(|a| a.get("rank"))
                .and_then(Value::as_u64)
                .unwrap_or(0) as u32,
            win_rate: avg
                .and_then(|a| a.get("win_rate"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            pick_rate: avg
                .and_then(|a| a.get("pick_rate"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            ban_rate: avg
                .and_then(|a| a.get("ban_rate"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            kda: avg
                .and_then(|a| a.get("kda"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
            play: avg
                .and_then(|a| a.get("play"))
                .and_then(Value::as_u64)
                .unwrap_or(0),
        }
    };

    let mut counters: Vec<CounterInfo> = tier_entry
        .map(|t| t.counters.clone())
        .unwrap_or_default();
    if counters.is_empty() {
        if let Some(arr) = data.get("counters").and_then(Value::as_array) {
            for c in arr.iter().take(6) {
                let cid = c.get("champion_id").and_then(Value::as_u64).unwrap_or(0) as u32;
                let play = c.get("play").and_then(Value::as_u64).unwrap_or(0);
                let win = c.get("win").and_then(Value::as_u64).unwrap_or(0);
                if cid > 0 && play > 0 {
                    counters.push(CounterInfo {
                        champion_id: cid,
                        play,
                        win,
                        win_rate: win as f64 / play as f64,
                    });
                }
            }
        }
    }
    counters.sort_by(|a, b| b.play.cmp(&a.play));
    counters.truncate(6);

    Ok(ChampionBuild {
        champion_id: hero_id,
        position: lane.to_owned(),
        available_positions: available_positions.to_vec(),
        region: region.to_owned(),
        source: "opgg".to_owned(),
        summary,
        runes,
        starter_items,
        boots,
        core_items,
        last_items,
        skill_order,
        skill_masteries,
        counters,
        from_cache: false,
        stale: false,
    })
}

fn infer_skill_masteries(order: &[String]) -> Vec<String> {
    let mut counts: HashMap<&str, (usize, usize)> = HashMap::new();
    for (idx, skill) in order.iter().enumerate() {
        if skill == "Q" || skill == "W" || skill == "E" {
            let entry = counts.entry(skill.as_str()).or_insert((0, idx));
            entry.0 += 1;
            entry.1 = idx;
        }
    }
    let mut list: Vec<(&str, usize, usize)> = counts
        .into_iter()
        .map(|(k, (c, last))| (k, c, last))
        .collect();
    list.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.2.cmp(&b.2)));
    list.into_iter().map(|(k, _, _)| k.to_owned()).collect()
}

fn style_id_from_name(name: &str) -> u32 {
    match name.trim() {
        "精密" | "Precision" => 8000,
        "主宰" | "Domination" => 8100,
        "巫术" | "Sorcery" => 8200,
        "启迪" | "Inspiration" => 8300,
        "坚决" | "Resolve" => 8400,
        _ => 0,
    }
}

fn infer_style_id(perk_id: u32, static_assets: Option<&StaticMetaAssets>) -> u32 {
    if let Some(assets) = static_assets {
        if let Some(info) = assets.runes.get(&perk_id) {
            let id = style_id_from_name(&info.style_name);
            if id > 0 {
                return id;
            }
        }
    }
    match perk_id {
        8000..=8099 | 9100..=9199 | 8299 => 8000,
        8100..=8199 | 9923 => 8100,
        8200..=8298 => 8200,
        8300..=8399 => 8300,
        8400..=8499 => 8400,
        _ => 0,
    }
}

fn parse_tencent_item_map(raw_str: Option<&str>, limit: usize) -> Vec<ItemBuild> {
    let mut out = Vec::new();
    let Some(s) = raw_str.filter(|x| !x.trim().is_empty()) else {
        return out;
    };
    let Ok(val) = serde_json::from_str::<Value>(s) else {
        return out;
    };
    let Some(obj) = val.as_object() else {
        return out;
    };
    for (_, entry) in obj {
        let ids: Vec<u32> = entry
            .get("itemid")
            .and_then(Value::as_str)
            .map(|x| {
                x.split('&')
                    .filter_map(|p| p.trim().parse::<u32>().ok())
                    .filter(|&n| n > 0)
                    .collect()
            })
            .unwrap_or_default();
        if ids.is_empty() {
            continue;
        }
        let play = entry.get("igamecnt").and_then(Value::as_u64).unwrap_or(0);
        let win = entry.get("wincnt").and_then(Value::as_u64).unwrap_or(0);
        let win_rate = entry
            .get("winrate")
            .and_then(Value::as_f64)
            .map(|w| w / 10000.0)
            .unwrap_or_else(|| if play > 0 { win as f64 / play as f64 } else { 0.0 });
        let pick_rate = entry
            .get("showrate")
            .and_then(Value::as_f64)
            .map(|r| r / 10000.0)
            .unwrap_or(0.0);
        out.push(ItemBuild {
            ids,
            play,
            win,
            win_rate,
            pick_rate,
        });
    }
    out.sort_by(|a, b| b.play.cmp(&a.play));
    out.truncate(limit);
    out
}

fn fetch_tencent_101_build(
    hero_id: u32,
    lane: &str,
    available_positions: &[String],
    region: &str,
    static_assets: Option<&StaticMetaAssets>,
) -> AppResult<ChampionBuild> {
    let url = format!("{TENCENT_101_BASE}/champDetail_{hero_id}.js");
    let raw = fetch_direct_text(&url)?;
    let start = raw
        .find('{')
        .ok_or_else(|| AppError::msg("腾讯 101 攻略数据格式异常"))?;
    let end = raw
        .rfind('}')
        .ok_or_else(|| AppError::msg("腾讯 101 攻略数据缺少结束括号"))?;
    if end < start { return Err(AppError::msg("腾讯 101 数据格式异常")); }
    let root: Value = serde_json::from_str(&raw[start..=end])?;
    let lanes_map = root
        .pointer("/list/championLane")
        .and_then(Value::as_object)
        .ok_or_else(|| AppError::msg("腾讯 101 暂无该英雄分路数据"))?;

    let tx_lane_key = match lane {
        "adc" => "bottom",
        other => other,
    };
    let (actual_lane, lane_val) = if let Some(v) = lanes_map.get(tx_lane_key) {
        (lane.to_owned(), v)
    } else {
        let best = lanes_map
            .iter()
            .max_by_key(|(_, v)| {
                v.get("igamecnt")
                    .and_then(|x| x.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| x.as_u64()))
                    .unwrap_or(0)
            })
            .ok_or_else(|| AppError::msg("腾讯 101 分路数据为空"))?;
        (
            normalize_lane(best.0).unwrap_or_else(|| lane.to_owned()),
            best.1,
        )
    };

    let mut runes = Vec::new();
    if let Some(perk_str) = lane_val.get("perkdetail").and_then(Value::as_str) {
        if let Ok(perk_val) = serde_json::from_str::<Value>(perk_str) {
            if let Some(groups) = perk_val.as_object() {
                for (_, group) in groups {
                    if let Some(entries) = group.as_object() {
                        for (_, entry) in entries {
                            let ids: Vec<u32> = entry
                                .get("perk")
                                .and_then(Value::as_str)
                                .map(|p| {
                                    p.split('&')
                                        .filter_map(|s| s.trim().parse::<u32>().ok())
                                        .collect()
                                })
                                .unwrap_or_default();
                            if ids.len() != 9 {
                                continue;
                            }
                            let primary_style_id = infer_style_id(ids[0], static_assets);
                            let sub_style_id = infer_style_id(ids[4], static_assets);
                            if primary_style_id == 0 || sub_style_id == 0 {
                                continue;
                            }
                            let play = entry.get("igamecnt").and_then(Value::as_u64).unwrap_or(0);
                            let win = entry.get("wincnt").and_then(Value::as_u64).unwrap_or(0);
                            let win_rate = entry
                                .get("winrate")
                                .and_then(Value::as_f64)
                                .map(|w| w / 10000.0)
                                .unwrap_or_else(|| {
                                    if play > 0 {
                                        win as f64 / play as f64
                                    } else {
                                        0.0
                                    }
                                });
                            let pick_rate = entry
                                .get("showrate")
                                .and_then(Value::as_f64)
                                .map(|r| r / 10000.0)
                                .unwrap_or(0.0);
                            runes.push(RuneBuild {
                                primary_style_id,
                                sub_style_id,
                                primary_rune_ids: ids[0..4].to_vec(),
                                secondary_rune_ids: ids[4..6].to_vec(),
                                stat_mod_ids: ids[6..9].to_vec(),
                                play,
                                win,
                                win_rate,
                                pick_rate,
                            });
                        }
                    }
                }
            }
        }
    }
    runes.sort_by(|a, b| b.play.cmp(&a.play));
    runes.truncate(4);

    let starter_items = parse_tencent_item_map(lane_val.get("itemoutjson").and_then(Value::as_str), 3);
    let boots = parse_tencent_item_map(lane_val.get("shoesjson").and_then(Value::as_str), 3);
    let core_items = parse_tencent_item_map(lane_val.get("core3itemjson").and_then(Value::as_str), 4);

    let play = lane_val
        .get("igamecnt")
        .and_then(|x| x.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| x.as_u64()))
        .unwrap_or(0);
    let win = lane_val
        .get("wincnt")
        .and_then(|x| x.as_str().and_then(|s| s.parse::<u64>().ok()).or_else(|| x.as_u64()))
        .unwrap_or(0);
    let win_rate = if play > 0 {
        win as f64 / play as f64
    } else {
        0.0
    };

    Ok(ChampionBuild {
        champion_id: hero_id,
        position: actual_lane,
        available_positions: available_positions.to_vec(),
        region: region.to_owned(),
        source: "tencent101".to_owned(),
        summary: BuildSummary {
            tier: 0,
            rank: 0,
            win_rate,
            pick_rate: 0.0,
            ban_rate: 0.0,
            kda: 0.0,
            play,
        },
        runes,
        starter_items,
        boots,
        core_items,
        last_items: Vec::new(),
        skill_order: Vec::new(),
        skill_masteries: Vec::new(),
        counters: Vec::new(),
        from_cache: false,
        stale: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_tier_payload_is_not_success() {
        assert!(parse_opgg_tier_list(r#"{"data":[]}"#, "kr").is_err());
        assert!(parse_opgg_tier_list(r#"{"data":[{"id":1}]}"#, "global").is_err());
    }

    #[test]
    fn cache_lookup_respects_region_hero_and_lane() {
        let raw = r#"{"data":{"core_items":[{"ids":[1,2,3],"play":5}]}}"#;
        let mut b = parse_opgg_champion_build(raw,103,"mid",&[], "kr", None).unwrap();
        b.core_items.push(ItemBuild{ids:vec![1],play:2,win:1,win_rate:0.5,pick_rate:1.0});
        assert!(usable(&b, &("kr".into(),103,"mid".into())));
        assert!(!usable(&b, &("global".into(),103,"mid".into())));
        assert!(!usable(&b, &("kr".into(),99,"mid".into())));
        assert!(!usable(&b, &("kr".into(),103,"top".into())));
    }

    #[test]
    fn strips_html_cleanly() {
        let raw = "造成<font color='#fff'><b>额外</b>伤害</font>  100点";
        assert_eq!(strip_html_tags(raw), "造成额外伤害 100点");
    }

    #[test]
    fn infers_skill_order_priority() {
        let order: Vec<String> = ["W", "Q", "E", "Q", "Q", "R", "Q", "W", "Q", "W", "R", "W", "W", "E", "E"]
            .into_iter()
            .map(str::to_owned)
            .collect();
        assert_eq!(infer_skill_masteries(&order), vec!["Q", "W", "E"]);
    }

    #[test]
    #[ignore = "live network smoke test"]
    fn live_smoke_opgg_and_static_meta() {
        let tmp = std::env::temp_dir().join("vinciskin_lite_meta_smoke");
        let _ = fs::remove_dir_all(&tmp);
        let assets = get_static_meta(&tmp, true).expect("static meta loads");
        assert!(assets.runes.contains_key(&8112), "Electrocute missing");
        assert!(assets.items.contains_key(&3118), "Malignance missing");

        let tier = get_tier_list(&tmp, Some("kr"), true).expect("tier list loads");
        assert!(tier.entries.len() > 100, "tier entries too few: {}", tier.entries.len());

        let build = get_champion_build(&tmp, 103, Some("mid"), Some("kr"), true)
            .expect("Ahri mid build loads");
        assert_eq!(build.source, "opgg");
        assert!(!build.runes.is_empty(), "Ahri runes empty");
        assert_eq!(build.runes[0].primary_rune_ids.len(), 4);
        assert_eq!(build.runes[0].secondary_rune_ids.len(), 2);
        assert_eq!(build.runes[0].stat_mod_ids.len(), 3);
        assert!(!build.core_items.is_empty(), "Ahri core items empty");

        let _ = fs::remove_dir_all(&tmp);
    }
}
