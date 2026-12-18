use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

pub(crate) mod studio_cache;
use self::studio_cache as cache;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{AppError, AppResult};

const BASE: &str = "https://game.gtimg.cn";
const IMAGE_PREFIX: &str = "https://game.gtimg.cn/images/lol/act/img/";
const HERO_LIST_URL: &str = "https://game.gtimg.cn/images/lol/act/img/js/heroList/hero_list.js";
const USER_AGENT: &str = concat!("vinciskin-lite/", env!("CARGO_PKG_VERSION"));

const MEM_TTL: Duration = Duration::from_secs(30 * 60);
const DISK_TTL: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CnHero {
    pub id: u32,
    pub alias: String,
    pub name: String,
    pub title: String,
    pub keywords: Vec<String>,
    pub portrait_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CnSkin {
    pub skin_id: u32,
    pub hero_id: u32,
    pub name: String,
    pub is_base: bool,
    pub is_chroma: bool,
    pub parent_id: u32,
    pub quality: String,
    pub emblems_name: Option<String>,
    pub art_url: Option<String>,
    #[serde(default)]
    pub loading_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CnHeroRoster {
    pub version: String,
    pub heroes: Vec<CnHero>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub stale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CnHeroSkins {
    pub version: String,
    pub skins: Vec<CnSkin>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub stale: bool,
}

fn direct_client() -> AppResult<&'static reqwest::blocking::Client> {
    static CLIENT: OnceLock<Result<reqwest::blocking::Client, String>> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            // Bypass broken/unstarted local proxy env vars (e.g. HTTP_PROXY=127.0.0.1:7897)
            // because game.gtimg.cn is a domestic Tencent CDN reachable directly.
            reqwest::blocking::Client::builder()
                .no_proxy()
                .user_agent(USER_AGENT)
                .connect_timeout(Duration::from_secs(4))
                .timeout(Duration::from_secs(10))
                .build()
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| AppError::msg(format!("创建网络客户端失败: {e}")))
}

fn heroes_mem() -> &'static Mutex<Option<(Instant, CnHeroRoster)>> {
    static CACHE: OnceLock<Mutex<Option<(Instant, CnHeroRoster)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

fn skins_mem() -> &'static Mutex<HashMap<u32, (Instant, CnHeroSkins)>> {
    static CACHE: OnceLock<Mutex<HashMap<u32, (Instant, CnHeroSkins)>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn cache_dir(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("cache")
}

fn fetch_text(url: &str) -> AppResult<String> {
    let client = direct_client()?;
    client
        .get(url)
        .send()
        .and_then(reqwest::blocking::Response::error_for_status)
        .and_then(reqwest::blocking::Response::text)
        .map_err(|e| AppError::msg(format!("请求 {url} 失败: {e}")))
}

pub fn clear_catalog_cache(_app_data_dir: &Path) {
    *heroes_mem().lock() = None;
    skins_mem().lock().clear();
}

pub fn get_heroes(app_data_dir: &Path, force_refresh: bool) -> AppResult<CnHeroRoster> {
    let path = cache_dir(app_data_dir).join("heroes.json");
    if !force_refresh {
        if let Some((at, roster)) = heroes_mem().lock().as_ref() {
            if at.elapsed() < MEM_TTL {
                let mut hit = roster.clone();
                hit.from_cache = true;
                return Ok(hit);
            }
        }
        if let Some(mut hit) = cache::load::<CnHeroRoster>(&path, Some(DISK_TTL))
            .filter(|x| !x.heroes.is_empty()) {
            hit.from_cache = true;
            *heroes_mem().lock() = Some((Instant::now(), hit.clone()));
            return Ok(hit);
        }
    }
    match fetch_text(HERO_LIST_URL).and_then(|body| parse_hero_list(&body)) {
        Ok(data) => {
            cache::save(&path, &data);
            *heroes_mem().lock() = Some((Instant::now(), data.clone()));
            Ok(data)
        }
        Err(e) => {
            let mut hit = cache::load::<CnHeroRoster>(&path, None)
                .filter(|x| !x.heroes.is_empty()).ok_or(e)?;
            hit.from_cache = true;
            hit.stale = true;
            Ok(hit)
        }
    }
}

pub fn get_hero_skins(
    app_data_dir: &Path, hero_id: u32, force_refresh: bool,
) -> AppResult<CnHeroSkins> {
    let path = cache_dir(app_data_dir).join(format!("hero_v2_{hero_id}.json"));
    let valid = |x: &CnHeroSkins| x.skins.iter().any(|s| !s.is_chroma)
        && x.skins.iter().all(|s| s.hero_id == hero_id);
    if !force_refresh {
        if let Some((at, skins)) = skins_mem().lock().get(&hero_id) {
            if at.elapsed() < MEM_TTL {
                let mut hit = skins.clone();
                hit.from_cache = true;
                return Ok(hit);
            }
        }
        if let Some(mut hit) = cache::load::<CnHeroSkins>(&path, Some(DISK_TTL)).filter(valid) {
            hit.from_cache = true;
            cache::remember(&mut *skins_mem().lock(), hero_id, hit.clone(), MEM_TTL, 64);
            return Ok(hit);
        }
    }
    let url = format!("{BASE}/images/lol/act/img/js/hero/{hero_id}.js");
    match fetch_text(&url).and_then(|body| parse_hero_skins(&body)).and_then(|v| {
        if valid(&v) { Ok(v) } else { Err(AppError::msg("皮肤列表为空或英雄不匹配")) }
    }) {
        Ok(data) => {
            cache::save(&path, &data);
            cache::remember(&mut *skins_mem().lock(), hero_id, data.clone(), MEM_TTL, 64);
            Ok(data)
        }
        Err(e) => {
            let mut hit = cache::load::<CnHeroSkins>(&path, None).filter(valid).ok_or(e)?;
            hit.from_cache = true;
            hit.stale = true;
            Ok(hit)
        }
    }
}

fn parse_hero_list(raw: &str) -> AppResult<CnHeroRoster> {
    let body: Value = serde_json::from_str(raw.strip_prefix('\u{feff}').unwrap_or(raw))?;
    let version = body
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let arr = body
        .get("hero")
        .and_then(Value::as_array)
        .ok_or_else(|| AppError::msg("英雄列表格式异常"))?;

    let mut heroes = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(id) = parse_u32(item.get("heroId")) else {
            continue;
        };
        let alias = parse_str(item.get("alias")).unwrap_or_default();
        let name = parse_str(item.get("name")).unwrap_or_default();
        let title = parse_str(item.get("title")).unwrap_or_default();
        let keywords = parse_str(item.get("keywords"))
            .map(|s| {
                s.split(',')
                    .map(str::trim)
                    .filter(|k| !k.is_empty())
                    .map(ToOwned::to_owned)
                    .collect()
            })
            .unwrap_or_default();
        let portrait_url = (!alias.is_empty() && alias.bytes().all(|b| b.is_ascii_alphanumeric()))
            .then(|| format!("{IMAGE_PREFIX}champion/{alias}.png"));

        heroes.push(CnHero {
            id,
            alias,
            name,
            title,
            keywords,
            portrait_url,
        });
    }

    if heroes.is_empty() { return Err(AppError::msg("英雄列表为空")); }
    Ok(CnHeroRoster {
        version,
        heroes,
        from_cache: false,
        stale: false,
    })
}

fn parse_hero_skins(raw: &str) -> AppResult<CnHeroSkins> {
    let body: Value = serde_json::from_str(raw.strip_prefix('\u{feff}').unwrap_or(raw))?;
    let version = body
        .get("version")
        .and_then(Value::as_str)
        .unwrap_or("unknown")
        .to_string();
    let arr = body
        .get("skins")
        .and_then(Value::as_array)
        .ok_or_else(|| AppError::msg("皮肤列表格式异常"))?;

    let mut skins = Vec::with_capacity(arr.len());
    for item in arr {
        let Some(skin_id) = parse_u32(item.get("skinId")) else {
            continue;
        };
        let Some(hero_id) = parse_u32(item.get("heroId")) else {
            continue;
        };
        let name = parse_str(item.get("name")).unwrap_or_default();
        let is_base = parse_bool(item.get("isBase")).unwrap_or(hero_id.checked_mul(1000) == Some(skin_id));
        let chroma_belong = parse_u32(item.get("chromasBelongId")).filter(|&v| v > 0);
        let is_chroma = chroma_belong.is_some() && chroma_belong != Some(skin_id);
        let parent_id = chroma_belong.unwrap_or(skin_id);
        let emblems_name = parse_str(item.get("emblemsName")).filter(|s| !s.is_empty());
        let quality = classify_quality(emblems_name.as_deref(), &name);

        let instance_id = parse_str(item.get("instanceId")).filter(|s| !s.is_empty());
        let loading_img = parse_str(item.get("loadingImg")).filter(|s| !s.is_empty());
        let main_img = parse_str(item.get("mainImg")).filter(|s| !s.is_empty());

        let loading_url = loading_img
            .clone()
            .filter(|u| is_trusted_image_url(u));

        let art_url = if is_chroma {
            instance_id
                .as_deref()
                .map(|uuid| format!("{IMAGE_PREFIX}skinloading/{uuid}.png"))
                .or(loading_img)
                .or(main_img)
        } else {
            main_img
                .or(loading_img)
                .or_else(|| instance_id.as_deref().map(|u| format!("{IMAGE_PREFIX}skinloading/{u}.png")))
        }
        .filter(|u| is_trusted_image_url(u));

        skins.push(CnSkin {
            skin_id,
            hero_id,
            name,
            is_base,
            is_chroma,
            parent_id,
            quality,
            emblems_name,
            art_url,
            loading_url,
        });
    }

    Ok(CnHeroSkins {
        version,
        skins,
        from_cache: false,
        stale: false,
    })
}

fn classify_quality(emblems: Option<&str>, name: &str) -> String {
    let e = emblems.unwrap_or("");
    if e.contains("圣堂") || e.contains("Exalted") || name.contains("圣堂") {
        "exalted".into()
    } else if e.contains("终极") || e.contains("Ultimate") {
        "ultimate".into()
    } else if e.contains("至臻") || e.contains("Prestige") || name.contains("至臻") {
        "prestige".into()
    } else if e.contains("神话") || e.contains("Mythic") {
        "mythic".into()
    } else if e.contains("传说") || e.contains("T2") || e.contains("Legend") {
        "legend".into()
    } else if e.contains("史诗") || e.contains("T3") || e.contains("Epic") {
        "epic".into()
    } else if e.contains("限定") || e.contains("Limited") || e.contains("周年") || e.contains("年限")
    {
        "limited".into()
    } else {
        "common".into()
    }
}

fn is_trusted_image_url(url: &str) -> bool {
    url.starts_with(IMAGE_PREFIX)
        && !url.split('/').any(|seg| seg == "..")
        && url
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'/' | b'_' | b'.' | b'-'))
}

fn parse_str(v: Option<&Value>) -> Option<String> {
    match v? {
        Value::String(s) => Some(s.trim().to_owned()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn parse_u32(v: Option<&Value>) -> Option<u32> {
    match v? {
        Value::Number(n) => n.as_u64().and_then(|x| u32::try_from(x).ok()),
        Value::String(s) => s.trim().parse().ok(),
        _ => None,
    }
}

fn parse_bool(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => Some(n.as_u64().unwrap_or(0) != 0),
        Value::String(s) => match s.trim() {
            "1" | "true" | "True" => Some(true),
            "0" | "false" | "False" => Some(false),
            _ => None,
        },
        _ => None,
    }
}
