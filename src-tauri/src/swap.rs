use std::collections::{BTreeMap, BTreeSet};
use std::io::{Cursor, Read as _, Seek as _, SeekFrom, Write as _};
use std::path::{Path, PathBuf};

use fs_err as fs;
use ltk_hash::BinHash;
use ltk_meta::{Bin, BinObject, PropertyValueEnum};
use ltk_wad::{EncodedChunk, Wad, WadChunk, WadChunkCompression, WadHash};
use serde::{Deserialize, Serialize};
use sha2::{Digest as _, Sha256};

use crate::config::{require_game_dir, AppConfig};
use crate::error::{AppError, AppResult};

const HEADER_LEN: u64 = 272;
const ENTRY_LEN: usize = 32;
const FIRST_FLAGLESS_MINOR: u8 = 4;
const ZSTD_LEVELS: [i32; 5] = [19, 15, 12, 6, 3];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionSwap {
    pub character: String,
    pub archive: String,
    pub skin: Option<u32>,
    pub last_skin: Option<u32>,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fingerprint {
    size: u64,
    modified: i64,
    sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Record {
    archive: String,
    skin: u32,
    original: Fingerprint,
    written: Fingerprint,
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct Records {
    #[serde(default)]
    champions: BTreeMap<String, Record>,
    #[serde(default)]
    history: BTreeMap<String, u32>,
}

pub fn overlay_root(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("overlay")
}

fn overlay_path(app_data_dir: &Path, archive: &str) -> PathBuf {
    overlay_root(app_data_dir)
        .join("DATA")
        .join("FINAL")
        .join(archive)
}

fn records_path(app_data_dir: &Path) -> PathBuf {
    app_data_dir.join("records.json")
}

fn read_records(app_data_dir: &Path) -> AppResult<Records> {
    let path = records_path(app_data_dir);
    match fs::read(&path) {
        Ok(bytes) => Ok(serde_json::from_slice(&bytes).unwrap_or_default()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Records::default()),
        Err(e) => Err(e.into()),
    }
}

fn write_records(app_data_dir: &Path, records: &Records) -> AppResult<()> {
    let path = records_path(app_data_dir);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(&path, serde_json::to_vec_pretty(records)?)?;
    Ok(())
}

pub fn skin_number(hero_id: u32, skin_id: u32) -> Option<u32> {
    let base = hero_id.checked_mul(1000)?;
    (skin_id >= base).then(|| skin_id - base)
}

pub fn skin_bin_path(character: &str, number: u32) -> String {
    format!(
        "data/characters/{}/skins/skin{number}.bin",
        character.to_ascii_lowercase()
    )
}

pub fn find_champion_wad(game_dir: &Path, character: &str) -> AppResult<(String, PathBuf)> {
    let champs_dir = game_dir.join("DATA").join("FINAL").join("Champions");
    let entries = fs::read_dir(&champs_dir)?;
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.ends_with(".wad.client") {
            continue;
        }
        // Skip localized voice/text archives like Yasuo.zh_CN.wad.client
        let without_ext = name.strip_suffix(".wad.client").unwrap_or(&name);
        if without_ext.contains('.') {
            continue;
        }
        if without_ext.eq_ignore_ascii_case(character) {
            return Ok((format!("Champions/{name}"), entry.path()));
        }
    }
    Err(AppError::msg(format!(
        "未在游戏目录中找到英雄 {character} 的 .wad.client 文件"
    )))
}

fn fingerprint(path: &Path) -> AppResult<Fingerprint> {
    let meta = fs::metadata(path)?;
    let modified = meta
        .modified()?
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos() as i64)
        .unwrap_or(0);
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(Fingerprint {
        size: meta.len(),
        modified,
        sha256: format!("{:x}", hasher.finalize()),
    })
}

pub fn list_swaps(app_data_dir: &Path) -> AppResult<Vec<ChampionSwap>> {
    let records = read_records(app_data_dir)?;
    let keys: BTreeSet<&String> = records
        .champions
        .keys()
        .chain(records.history.keys())
        .collect();

    Ok(keys
        .into_iter()
        .map(|ch| {
            let last_skin = records.history.get(ch).copied();
            if let Some(rec) = records.champions.get(ch) {
                let exists = overlay_path(app_data_dir, &rec.archive).is_file();
                ChampionSwap {
                    character: ch.clone(),
                    archive: rec.archive.clone(),
                    skin: exists.then_some(rec.skin),
                    last_skin,
                    active: exists,
                }
            } else {
                ChampionSwap {
                    character: ch.clone(),
                    archive: String::new(),
                    skin: None,
                    last_skin,
                    active: false,
                }
            }
        })
        .collect())
}

/// Remove stale overlay WADs whose underlying game archive changed after a LoL patch.
pub fn prune_stale_overlays(config: &AppConfig, app_data_dir: &Path) -> usize {
    let Ok(game_dir) = require_game_dir(config) else {
        return 0;
    };
    let Ok(mut records) = read_records(app_data_dir) else {
        return 0;
    };

    let mut stale = Vec::new();
    for (ch, rec) in &records.champions {
        let changed = match find_champion_wad(&game_dir, ch) {
            Ok((_, path)) => match fs::metadata(&path) {
                Ok(m) => {
                    let modified = m
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                        .map(|d| d.as_nanos() as i64)
                        .unwrap_or(0);
                    m.len() != rec.original.size || modified != rec.original.modified
                }
                Err(_) => true,
            },
            Err(_) => true,
        };
        if changed {
            stale.push(ch.clone());
        }
    }

    let mut removed = 0;
    for ch in stale {
        if let Some(rec) = records.champions.remove(&ch) {
            let p = overlay_path(app_data_dir, &rec.archive);
            if p.is_file() && fs::remove_file(&p).is_ok() {
                removed += 1;
            }
        }
    }
    if removed > 0 {
        let _ = write_records(app_data_dir, &records);
        tracing::info!(removed, "Pruned stale overlay WADs after game update");
    }
    removed
}

pub fn clear_overlay_cache(app_data_dir: &Path) -> AppResult<usize> {
    let mut removed = 0usize;
    let champs_dir = overlay_root(app_data_dir)
        .join("DATA")
        .join("FINAL")
        .join("Champions");
    if champs_dir.is_dir() {
        for entry in fs::read_dir(&champs_dir)?.flatten() {
            if entry.path().is_file() {
                fs::remove_file(entry.path())?;
                removed += 1;
            }
        }
    }
    let mut records = read_records(app_data_dir)?;
    records.champions.clear();
    write_records(app_data_dir, &records)?;
    Ok(removed)
}

pub fn overlay_apply(
    config: &AppConfig,
    app_data_dir: &Path,
    character: &str,
    hero_id: u32,
    skin_id: u32,
) -> AppResult<ChampionSwap> {
    let game_dir = require_game_dir(config)?;
    let ch_lower = character.to_ascii_lowercase();
    let (archive_name, src_wad) = find_champion_wad(&game_dir, &ch_lower)?;

    let skin_num = skin_number(hero_id, skin_id)
        .ok_or_else(|| AppError::msg(format!("皮肤 {skin_id} 不属于英雄 {hero_id}")))?;

    let target = overlay_path(app_data_dir, &archive_name);

    if skin_num == 0 {
        if target.is_file() {
            let _ = fs::remove_file(&target);
        }
        let mut records = read_records(app_data_dir)?;
        records.champions.remove(&ch_lower);
        write_records(app_data_dir, &records)?;
        return Ok(ChampionSwap {
            character: ch_lower.clone(),
            archive: archive_name,
            skin: None,
            last_skin: records.history.get(&ch_lower).copied(),
            active: false,
        });
    }

    let bytes = build_stand_in(&src_wad, &ch_lower, skin_num)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }

    // Write to a temporary copy first, patch skin0.bin, then atomically replace target.
    let tmp = target.with_extension("wad.tmp");
    fs::copy(&src_wad, &tmp)?;
    let patch_res = write_chunk(
        &tmp,
        WadHash::from(skin_bin_path(&ch_lower, 0).as_str()),
        &bytes,
    );
    if let Err(err) = patch_res {
        let _ = fs::remove_file(&tmp);
        return Err(err);
    }
    if target.is_file() {
        let _ = fs::remove_file(&target);
    }
    fs::rename(&tmp, &target)?;

    let mut records = read_records(app_data_dir)?;
    records.champions.insert(
        ch_lower.clone(),
        Record {
            archive: archive_name.clone(),
            skin: skin_num,
            original: fingerprint(&src_wad)?,
            written: fingerprint(&target)?,
        },
    );
    records.history.insert(ch_lower.clone(), skin_num);
    write_records(app_data_dir, &records)?;

    Ok(ChampionSwap {
        character: ch_lower,
        archive: archive_name,
        skin: Some(skin_num),
        last_skin: Some(skin_num),
        active: true,
    })
}

pub fn overlay_restore(
    config: &AppConfig,
    app_data_dir: &Path,
    character: &str,
) -> AppResult<ChampionSwap> {
    let ch_lower = character.to_ascii_lowercase();
    let archive_name = require_game_dir(config)
        .ok()
        .and_then(|g| find_champion_wad(&g, &ch_lower).ok())
        .map(|(a, _)| a)
        .unwrap_or_default();

    let mut records = read_records(app_data_dir)?;
    let remove_name = records
        .champions
        .remove(&ch_lower)
        .map(|r| r.archive)
        .unwrap_or_else(|| archive_name.clone());

    if !remove_name.is_empty() {
        let target = overlay_path(app_data_dir, &remove_name);
        if target.is_file() {
            let _ = fs::remove_file(&target);
        }
    }
    write_records(app_data_dir, &records)?;

    Ok(ChampionSwap {
        character: ch_lower.clone(),
        archive: remove_name,
        skin: None,
        last_skin: records.history.get(&ch_lower).copied(),
        active: false,
    })
}

fn build_stand_in(archive: &Path, character: &str, skin: u32) -> AppResult<Vec<u8>> {
    let mut wad = Wad::mount(std::io::BufReader::new(fs::File::open(archive)?))
        .map_err(|e| AppError::msg(format!("读取归档失败: {e}")))?;
    let hash = WadHash::from(skin_bin_path(character, skin).as_str());
    let chunk = *wad.chunks().get(hash).ok_or_else(|| {
        AppError::msg(format!(
            "当前游戏文件不含 {character} 的皮肤 #{skin}（可能国服版本尚未实装）"
        ))
    })?;
    let bytes = wad
        .load_chunk_decompressed(&chunk)
        .map_err(|e| AppError::msg(format!("解压皮肤数据失败: {e}")))?;

    let mut bin = Bin::from_reader(&mut Cursor::new(&bytes))
        .map_err(|e| AppError::msg(format!("解析 skin{skin}.bin 失败: {e}")))?;

    let src_prop_hash = object_hash(character, skin, "");
    let src_res_hash = object_hash(character, skin, "/Resources");
    let mut properties: BinObject = bin
        .objects
        .shift_remove(&src_prop_hash)
        .ok_or_else(|| AppError::msg(format!("skin{skin}.bin 缺少皮肤主定义")))?;
    let mut resources: BinObject = bin
        .objects
        .shift_remove(&src_res_hash)
        .ok_or_else(|| AppError::msg(format!("skin{skin}.bin 缺少皮肤资源定义")))?;

    let dst_prop_hash = object_hash(character, 0, "");
    let dst_res_hash = object_hash(character, 0, "/Resources");

    properties.path_hash = dst_prop_hash;
    for value in properties.properties.values_mut() {
        if let PropertyValueEnum::ObjectLink(link) = value {
            if link.value == src_res_hash {
                link.value = dst_res_hash;
            }
        }
    }
    resources.path_hash = dst_res_hash;

    let mut out_bin = Bin::default();
    out_bin.dependencies.clone_from(&bin.dependencies);
    out_bin.dependencies.push(format!(
        "DATA/Characters/{character}/Skins/Skin{skin}.bin"
    ));
    out_bin.objects.insert(dst_prop_hash, properties);
    out_bin.objects.insert(dst_res_hash, resources);

    let mut cursor = Cursor::new(Vec::new());
    out_bin
        .to_writer(&mut cursor)
        .map_err(|e| AppError::msg(format!("序列化 skin0.bin 失败: {e}")))?;
    Ok(cursor.into_inner())
}

fn object_hash(character: &str, id: u32, suffix: &str) -> BinHash {
    BinHash::from(format!("Characters/{character}/Skins/Skin{id}{suffix}").as_str())
}

fn write_chunk(path: &Path, target: WadHash, bytes: &[u8]) -> AppResult<()> {
    let minor = version_minor(path)?;
    let (index, chunk) = locate(path, target)?;

    let room = chunk.compressed_size;
    let encoded = encode_chunk(bytes);
    let appended = encoded.compressed().len() > room;

    let entry_offset = HEADER_LEN + (index as u64) * (ENTRY_LEN as u64);
    let mut file = fs::OpenOptions::new().read(true).write(true).open(path)?;
    let length = file.metadata()?.len();
    let offset = if appended {
        length
    } else {
        chunk.data_offset as u64
    };

    let mut entry = [0u8; ENTRY_LEN];
    file.seek(SeekFrom::Start(entry_offset))?;
    file.read_exact(&mut entry)?;
    stamp_entry(&mut entry, minor, offset, &encoded);
    file.seek(SeekFrom::Start(entry_offset))?;
    file.write_all(&entry)?;

    file.seek(SeekFrom::Start(offset))?;
    file.write_all(encoded.compressed())?;
    if !appended {
        file.write_all(&vec![0u8; room - encoded.compressed().len()])?;
    }
    file.sync_all()?;
    Ok(())
}

fn version_minor(path: &Path) -> AppResult<u8> {
    let mut file = fs::File::open(path)?;
    let mut header = [0u8; 4];
    file.read_exact(&mut header)?;
    if u16::from_le_bytes([header[0], header[1]]) != 0x5752 || header[2] != 3 {
        return Err(AppError::msg("不支持的 WAD 文件版本"));
    }
    Ok(header[3])
}

fn locate(path: &Path, target: WadHash) -> AppResult<(usize, WadChunk)> {
    let wad = Wad::mount(std::io::BufReader::new(fs::File::open(path)?))
        .map_err(|e| AppError::msg(format!("挂载 WAD 失败: {e}")))?;
    wad.chunks()
        .as_slice()
        .iter()
        .position(|c| c.path_hash == target)
        .map(|i| (i, wad.chunks().as_slice()[i]))
        .ok_or_else(|| AppError::msg(format!("WAD 中未找到目标块 {target:016x}")))
}

fn encode_chunk(bytes: &[u8]) -> EncodedChunk {
    let stored = bytes.to_vec();
    let mut best: Option<Vec<u8>> = None;
    for level in ZSTD_LEVELS {
        if let Ok(c) = zstd::bulk::compress(bytes, level) {
            if best.as_ref().is_none_or(|b| c.len() < b.len()) {
                best = Some(c);
            }
        }
    }
    match best {
        Some(c) if c.len() < stored.len() => {
            EncodedChunk::new(c, bytes.len() as u32, WadChunkCompression::Zstd)
        }
        _ => EncodedChunk::new(stored, bytes.len() as u32, WadChunkCompression::None),
    }
}

fn stamp_entry(entry: &mut [u8; ENTRY_LEN], minor: u8, offset: u64, encoded: &EncodedChunk) {
    entry[8..12].copy_from_slice(&(offset as u32).to_le_bytes());
    entry[12..16].copy_from_slice(&(encoded.compressed().len() as u32).to_le_bytes());
    entry[16..20].copy_from_slice(&encoded.uncompressed_size().to_le_bytes());
    entry[20] = encoded.compression() as u8;
    if minor >= FIRST_FLAGLESS_MINOR {
        entry[21..24].fill(0);
    } else {
        entry[22..24].fill(0);
    }
    entry[24..32].copy_from_slice(&encoded.checksum().to_le_bytes());
}
