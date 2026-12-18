//! Only manages structured catalog and guide JSON. Never walks the game or overlay folders.
use std::collections::HashMap;
use std::fs;
use std::hash::Hash;
use std::io::{self, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};
use serde::{de::DeserializeOwned, Serialize};

static SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub fn load<T: DeserializeOwned>(path: &Path, ttl: Option<Duration>) -> Option<T> {
    let meta = fs::metadata(path).ok()?;
    if meta.len() > 16 * 1024 * 1024 { return None; }
    if let Some(max) = ttl {
        if meta.modified().ok()?.elapsed().ok()? >= max { return None; }
    }
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn write(path: &Path, data: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() { fs::create_dir_all(parent)?; }
    let id = SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let tmp = path.with_extension(format!("{}.{}.part", std::process::id(), id));
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
    let result = file.write_all(data);
    drop(file);
    let result = result.and_then(|_| fs::rename(&tmp, path));
    if result.is_err() { let _ = fs::remove_file(&tmp); }
    result
}

pub fn save<T: Serialize>(path: &Path, data: &T) {
    match serde_json::to_vec(data) {
        Ok(buf) => if let Err(e) = write(path, &buf) {
            tracing::warn!("写入数据缓存失败: {e}");
        },
        Err(e) => tracing::warn!("序列化数据缓存失败: {e}"),
    }
}

pub fn remember<K: Eq + Hash + Clone, T>(
    map: &mut HashMap<K, (Instant, T)>, key: K, value: T, ttl: Duration, cap: usize
) {
    map.retain(|_, (at, _)| at.elapsed() < ttl);
    map.insert(key, (Instant::now(), value));
    while map.len() > cap {
        let Some(old) = map.iter().min_by_key(|entry| entry.1.0).map(|(k, _)| K::clone(k)) else { break };
        map.remove(&old);
    }
}

fn known_build(name: &str) -> bool {
    let Some(stem) = name.strip_suffix(".json") else { return false };
    let mut parts = stem.split('_');
    matches!(parts.next(), Some("build"))
        && matches!(parts.next(), Some("kr" | "global"))
        && parts.next().is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()))
        && matches!(parts.next(), Some("mid" | "top" | "adc" | "support" | "jungle"))
        && parts.next().is_none()
}

// Rate limit scans. Retain the most recently written 256 guide files for offline use.
pub fn trim_guides(dir: &Path) {
    static LAST: parking_lot::Mutex<Option<Instant>> = parking_lot::Mutex::new(None);
    let Some(mut last) = LAST.try_lock() else { return };
    if last.as_ref().is_some_and(|t| t.elapsed() < Duration::from_secs(600)) { return; }
    let Ok(iter) = fs::read_dir(dir) else { return };
    *last = Some(Instant::now());
    let mut files = Vec::new();
    for entry in iter.flatten() {
        if !known_build(&entry.file_name().to_string_lossy()) { continue; }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() { continue; }
        if let Ok(t) = meta.modified() { files.push((t, entry.path())); }
    }
    files.sort_unstable_by(|a,b| b.0.cmp(&a.0));
    for (stamp, path) in files.into_iter().skip(256) {
        if fs::metadata(&path).and_then(|m| m.modified()).ok() == Some(stamp) {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cleanup_only_matches_guide_names() {
        assert!(known_build("build_global_103_mid.json"));
        for other in ["settings.json", "build_kr_42_top.json.bak", "hero_v2_2.json",
                      "build_kr_me_top.json", "build_global_4_mid_extra.json", "records.json"] {
            assert!(!known_build(other));
        }
    }
    #[test]
    fn bounded_map_keeps_replacement() {
        let mut map = HashMap::new();
        let ttl = Duration::from_secs(60);
        remember(&mut map, 1, 3, ttl, 2);
        remember(&mut map, 1, 7, ttl, 2);
        assert_eq!(map[&1].1, 7);
        for i in 2..9 { remember(&mut map, i, i, ttl, 2); }
        assert_eq!(map.len(), 2);
    }
}
