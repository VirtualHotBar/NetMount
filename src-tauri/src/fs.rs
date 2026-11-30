use std::{
    fs,
    io::{ErrorKind, Read, Seek, SeekFrom, Write},
    path::{Component, Path, PathBuf},
    sync::Mutex,
};

use tauri::Manager as _;
use tauri_plugin_dialog::DialogExt;

use crate::{config::Config, AppExt, Runtime};

/// 检查路径是否为绝对路径
fn is_absolute_path(path: &str) -> bool {
    if path.is_empty() {
        return false;
    }
    // Unix 绝对路径: /foo
    // Windows 盘符路径: C:/foo 或 C:\foo
    // Windows UNC 路径: \\server\share 或 //server/share
    path.starts_with('/')
        || path.starts_with("\\\\")
        || path.starts_with("//")
        || (path.len() > 1 && path.chars().nth(1) == Some(':'))
}

/// 修复 openlist 配置文件中的绝对路径
/// 将来自其他设备的绝对路径转换为相对路径
fn fix_openlist_config_paths(config_path: &Path, data_dir: &Path) -> anyhow::Result<()> {
    // 读取配置文件
    let content = fs::read_to_string(config_path)?;
    let mut config: serde_json::Value = serde_json::from_str(&content)?;
    anyhow::ensure!(
        config.is_object(),
        "Invalid OpenList configuration in backup"
    );

    // 需要修复的路径字段
    let path_fields = vec![
        ("database", "db_file"),
        ("log", "name"),
        ("", "bleve_dir"),
        ("", "temp_dir"),
    ];

    // 获取数据目录前缀（用于路径匹配）
    let data_dir_str = data_dir.to_string_lossy().replace('\\', "/");

    for (parent, field) in path_fields {
        if let Some(value) = if parent.is_empty() {
            config.get(field).cloned()
        } else {
            config.get(parent).and_then(|p| p.get(field)).cloned()
        } {
            if let Some(path_str) = value.as_str() {
                // 检查是否为绝对路径
                if is_absolute_path(path_str) {
                    // 尝试提取相对路径部分
                    let normalized = path_str.replace('\\', "/");

                    // 尝试从路径中提取相对部分
                    // 支持两种格式：
                    //   - 普通模式: C:/Users/username/.netmount/openlist/xxx
                    //   - 便携式模式: E:/NetMount/data/openlist/xxx
                    let relative_path = if normalized.contains("/.netmount/openlist/") {
                        normalized
                            .split("/.netmount/openlist/")
                            .nth(1)
                            .map(|s| s.to_string())
                    } else if normalized.contains("/.netmount/") {
                        normalized.split("/.netmount/").nth(1).map(|s| {
                            if s.starts_with("openlist/") {
                                s.strip_prefix("openlist/")
                                    .map(|p| p.to_string())
                                    .unwrap_or(s.to_string())
                            } else {
                                s.to_string()
                            }
                        })
                    } else if normalized.contains("/data/openlist/") {
                        // 便携式模式路径: E:/NetMount/data/openlist/xxx
                        normalized
                            .split("/data/openlist/")
                            .nth(1)
                            .map(|s| s.to_string())
                    } else if normalized.contains("/data/") && data_dir_str.contains("/data/") {
                        // 便携式模式其他路径: E:/NetMount/data/xxx
                        normalized.split("/data/").nth(1).map(|s| {
                            if s.starts_with("openlist/") {
                                s.strip_prefix("openlist/")
                                    .map(|p| p.to_string())
                                    .unwrap_or(s.to_string())
                            } else {
                                s.to_string()
                            }
                        })
                    } else {
                        None
                    };

                    if let Some(new_path) = relative_path {
                        // 更新配置
                        if parent.is_empty() {
                            config[field] = serde_json::Value::String(new_path);
                        } else {
                            if let Some(parent_obj) = config.get_mut(parent) {
                                parent_obj[field] = serde_json::Value::String(new_path);
                            }
                        }
                    }
                }
            }
        }
    }

    // 写回配置文件
    let file = fs::File::create(config_path)?;
    serde_json::to_writer_pretty(file, &config)?;

    Ok(())
}

fn resolve_path(app: &tauri::AppHandle<Runtime>, path: &str) -> anyhow::Result<PathBuf> {
    if path.starts_with("~") {
        let home = app
            .path()
            .home_dir()
            .map_err(|e| anyhow::anyhow!("Failed to get home dir: {}", e))?;
        // 支持 "~"、"~/"、"~\\"
        let rest = path.trim_start_matches('~').trim_start_matches(['/', '\\']);
        if rest.is_empty() {
            Ok(home)
        } else {
            Ok(home.join(rest))
        }
    } else {
        Ok(Path::new(path).to_owned())
    }
}

fn app_data_dir(app: &tauri::AppHandle<Runtime>) -> anyhow::Result<PathBuf> {
    Ok(crate::resolve_data_dir_for(app))
}

#[tauri::command]
pub fn fs_exist_dir(app: tauri::AppHandle<Runtime>, path: &str) -> anyhow_tauri::TAResult<bool> {
    let resolved_path = resolve_path(&app, path)?;
    // 安全：验证路径在允许目录内
    let validated_path = validate_directory(&app, &resolved_path)?;
    match fs::metadata(validated_path) {
        Ok(metadata) => Ok(metadata.is_dir()),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(false),
        Err(error) => Err(anyhow::Error::from(error).into()),
    }
}

#[tauri::command]
pub fn fs_make_dir(app: tauri::AppHandle<Runtime>, path: &str) -> anyhow_tauri::TAResult<()> {
    let resolved_path = resolve_path(&app, path)?;
    // 安全：验证路径在允许目录内
    let validated_path = validate_directory(&app, &resolved_path)?;
    fs::create_dir_all(validated_path).map_err(anyhow::Error::from)?;
    Ok(())
}

#[tauri::command]
pub fn read_text_file_tail(
    app: tauri::AppHandle<Runtime>,
    path: &str,
    max_bytes: Option<u64>,
) -> anyhow_tauri::TAResult<String> {
    let path = resolve_path(&app, path)?;

    let candidate = canonicalize_with_missing(&path)?;
    let inside_app_data = candidate.starts_with(canonicalize_with_missing(&app_data_dir(&app)?)?);
    let inside_log_dir = configured_path(&app, "logDir")
        .and_then(|dir| canonicalize_with_missing(&dir).ok())
        .is_some_and(|dir| candidate.parent() == Some(dir.as_path()));
    if !inside_app_data && !inside_log_dir {
        return Err(anyhow::anyhow!("Log path is outside the configured directories").into());
    }

    let max_bytes = max_bytes.unwrap_or(256 * 1024).clamp(1024, 2 * 1024 * 1024);

    let mut file = std::fs::File::open(&candidate).map_err(anyhow::Error::from)?;
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let start = len.saturating_sub(max_bytes);
    file.seek(SeekFrom::Start(start))
        .map_err(anyhow::Error::from)?;

    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(anyhow::Error::from)?;
    Ok(String::from_utf8_lossy(&buf).to_string())
}

use serde_json::Value;

/// Resolve the nearest existing ancestor before appending missing components.
/// This also keeps paths with and without Windows extended prefixes comparable.
fn canonicalize_with_missing(path: &Path) -> anyhow::Result<PathBuf> {
    anyhow::ensure!(path.is_absolute(), "Expected an absolute path");
    anyhow::ensure!(
        !path.components().any(|part| part == Component::ParentDir),
        "Parent components are not allowed"
    );
    let mut ancestor = path;
    let mut missing = Vec::new();
    loop {
        match ancestor.canonicalize() {
            Ok(mut resolved) => {
                for part in missing.into_iter().rev() {
                    resolved.push(part);
                }
                return Ok(resolved);
            }
            Err(error) if error.kind() == ErrorKind::NotFound => {
                // A broken symlink is not a missing regular path.
                match fs::symlink_metadata(ancestor) {
                    Err(error) if error.kind() == ErrorKind::NotFound => {}
                    Err(error) => return Err(error.into()),
                    Ok(_) => return Err(error.into()),
                }
                missing.push(ancestor.file_name().ok_or(error)?);
                ancestor = ancestor.parent().expect("a path component has a parent");
            }
            Err(error) => return Err(error.into()),
        }
    }
}

fn validate_path_in_allowed_dir(
    app: &tauri::AppHandle<Runtime>,
    path: &Path,
) -> anyhow::Result<PathBuf> {
    let base = canonicalize_with_missing(&app_data_dir(app)?)?;
    let candidate = canonicalize_with_missing(path)?;
    anyhow::ensure!(
        candidate.starts_with(&base),
        "Path is outside {}",
        base.display()
    );
    Ok(candidate)
}

fn configured_path(app: &tauri::AppHandle<Runtime>, key: &str) -> Option<PathBuf> {
    let path = app.with_app_state::<Config, _>(|config| {
        config.0["settings"]["path"][key]
            .as_str()
            .map(str::to_owned)
    })?;
    resolve_path(app, &path).ok()
}

fn validate_directory(app: &tauri::AppHandle<Runtime>, path: &Path) -> anyhow::Result<PathBuf> {
    let candidate = canonicalize_with_missing(path)?;
    let locations = [
        Some(app_data_dir(app)?),
        Some(crate::default_cache_dir_for(app)),
        configured_path(app, "cacheDir"),
        configured_path(app, "logDir"),
        configured_path(app, "transferDir"),
    ];
    if locations
        .into_iter()
        .flatten()
        .any(|dir| canonicalize_with_missing(&dir).is_ok_and(|base| candidate.starts_with(base)))
    {
        return Ok(candidate);
    }
    let is_mount_path = app.with_app_state::<Config, _>(|config| {
        config.0["mount"]["lists"].as_array().is_some_and(|mounts| {
            mounts.iter().any(|mount| {
                mount["mountPath"]
                    .as_str()
                    .and_then(|path| resolve_path(app, path).ok())
                    .and_then(|path| canonicalize_with_missing(&path).ok())
                    .is_some_and(|mount_path| mount_path == candidate)
            })
        })
    });
    anyhow::ensure!(is_mount_path, "Path is outside the configured directories");
    Ok(candidate)
}

pub(crate) fn write_json_atomically(path: &Path, value: &Value) -> anyhow::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| anyhow::anyhow!("File has no parent directory"))?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer_pretty(temporary.as_file_mut(), value)?;
    temporary.as_file_mut().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

#[tauri::command]
pub fn read_json_file(app: tauri::AppHandle<Runtime>, path: Option<&str>) -> Result<Value, String> {
    let path_str = path.ok_or_else(|| "Path is required".to_string())?;
    let resolved_path = resolve_path(&app, path_str).map_err(|e| e.to_string())?;

    // 安全：验证路径在允许目录内
    let validated_path =
        validate_path_in_allowed_dir(&app, &resolved_path).map_err(|e| e.to_string())?;

    let content_result = fs::read_to_string(validated_path);
    match content_result {
        Ok(content) => match serde_json::from_str(&content) {
            Ok(config) => Ok(config),
            Err(json_error) => Err(format!("Failed to parse JSON from file: {}", json_error)),
        },
        Err(io_error) => Err(format!("Failed to read file: {}", io_error)),
    }
}

#[tauri::command]
pub async fn write_json_file(
    app: tauri::AppHandle<Runtime>,
    config_data: Value,
    path: Option<&str>,
) -> Result<(), String> {
    let path_str = path.ok_or_else(|| "Path is required".to_string())?;
    let resolved_path = resolve_path(&app, path_str).map_err(|e| e.to_string())?;

    // 安全：验证路径在允许目录内
    let validated_path =
        validate_path_in_allowed_dir(&app, &resolved_path).map_err(|e| e.to_string())?;

    write_json_atomically(&validated_path, &config_data).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn copy_file(app: tauri::AppHandle<Runtime>, src: &str, dest: &str) -> Result<(), String> {
    let src_path = resolve_path(&app, src).map_err(|e| e.to_string())?;
    let dest_path = resolve_path(&app, dest).map_err(|e| e.to_string())?;

    // 安全：验证源路径和目标路径都在允许目录内
    let validated_src = validate_path_in_allowed_dir(&app, &src_path).map_err(|e| e.to_string())?;
    let validated_dest =
        validate_path_in_allowed_dir(&app, &dest_path).map_err(|e| e.to_string())?;

    fs::copy(validated_src, validated_dest)
        .map_err(|io_error| format!("Failed to copy file: {}", io_error))?;
    Ok(())
}

#[derive(Clone, Copy, serde::Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) enum ConfigFileMode {
    Export,
    Restore,
    ImportAlist,
}

#[derive(Default)]
pub(crate) struct ConfigFileGrant(Mutex<Option<(ConfigFileMode, PathBuf)>>);

#[tauri::command]
pub async fn choose_config_file(
    app: tauri::AppHandle<Runtime>,
    mode: ConfigFileMode,
    title: String,
    default_name: Option<String>,
) -> anyhow_tauri::TAResult<Option<String>> {
    let use_json = mode == ConfigFileMode::ImportAlist;
    let mut dialog = app.dialog().file().set_title(title);
    if let Some(name) = default_name {
        dialog = dialog.set_file_name(name);
    }
    dialog = if use_json {
        dialog.add_filter("JSON", &["json"])
    } else {
        dialog.add_filter("ZIP", &["zip"])
    };
    let selected = if mode == ConfigFileMode::Export {
        dialog.blocking_save_file()
    } else {
        dialog.blocking_pick_file()
    };
    let selected = selected
        .map(|path| path.into_path())
        .transpose()
        .map_err(anyhow::Error::from)?;
    let selected_string = selected
        .as_deref()
        .map(|path| path.to_string_lossy().into_owned());
    *app.state::<ConfigFileGrant>().0.lock().unwrap() = selected.map(|path| (mode, path));
    Ok(selected_string)
}

fn use_config_file_grant(
    app: &tauri::AppHandle<Runtime>,
    mode: ConfigFileMode,
    selected: &str,
) -> anyhow::Result<PathBuf> {
    let grant = app.state::<ConfigFileGrant>();
    let mut grant = grant.0.lock().unwrap();
    let path = Path::new(selected);
    anyhow::ensure!(
        grant.as_ref().is_some_and(
            |(granted_mode, granted_path)| *granted_mode == mode && granted_path == path
        ),
        "Choose a file in the NetMount dialog"
    );
    Ok(grant.take().expect("grant matched").1)
}

#[tauri::command]
pub fn read_alist_config(
    app: tauri::AppHandle<Runtime>,
    path: &str,
) -> anyhow_tauri::TAResult<Value> {
    let input = use_config_file_grant(&app, ConfigFileMode::ImportAlist, path)?;
    let file = fs::File::open(input).map_err(anyhow::Error::from)?;
    Ok(serde_json::from_reader(file).map_err(anyhow::Error::from)?)
}

const CONFIG_ITEMS: [&str; 3] = ["config.json", "rclone.conf", "openlist"];

fn add_archive_item<W: Write + Seek>(
    archive: &mut zip::ZipWriter<W>,
    root: &Path,
    path: &Path,
) -> anyhow::Result<()> {
    let metadata = fs::symlink_metadata(path)?;
    if metadata.file_type().is_symlink() {
        return Ok(());
    }
    if metadata.is_dir() {
        for child in fs::read_dir(path)? {
            let child = child?;
            if child.file_name() != "log" {
                add_archive_item(archive, root, &child.path())?;
            }
        }
    } else if metadata.is_file() {
        let name = path
            .strip_prefix(root)?
            .to_string_lossy()
            .replace('\\', "/");
        if !name.ends_with(".zip") {
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated)
                .large_file(metadata.len() >= u64::from(u32::MAX));
            archive.start_file(name, options)?;
            std::io::copy(&mut fs::File::open(path)?, archive)?;
        }
    }
    Ok(())
}

fn export_to_archive(data_dir: &Path, output: &Path) -> anyhow::Result<()> {
    let parent = output
        .parent()
        .ok_or_else(|| anyhow::anyhow!("File has no parent directory"))?;
    let output_path = canonicalize_with_missing(output)?;
    for item in CONFIG_ITEMS {
        let item = data_dir.join(item);
        if let Ok(item) = canonicalize_with_missing(&item) {
            anyhow::ensure!(
                !output_path.starts_with(item),
                "Choose a destination outside the configuration being exported"
            );
        }
    }

    let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
    let mut archive = zip::ZipWriter::new(temporary.as_file_mut());
    for name in CONFIG_ITEMS {
        let path = data_dir.join(name);
        if path.exists() {
            add_archive_item(&mut archive, data_dir, &path)?;
        }
    }
    archive.finish()?.sync_all()?;
    temporary.persist(output)?;
    Ok(())
}

fn stage_archive(input: &Path, data_dir: &Path) -> anyhow::Result<tempfile::TempDir> {
    let mut archive = zip::ZipArchive::new(fs::File::open(input)?)?;
    let stage = tempfile::Builder::new()
        .prefix(".restore-stage-")
        .tempdir_in(data_dir)?;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index)?;
        let name = entry
            .enclosed_name()
            .ok_or_else(|| anyhow::anyhow!("Invalid path in backup archive"))?;
        anyhow::ensure!(
            !entry.name().contains(['\\', ':'])
                && name
                    .components()
                    .all(|part| matches!(part, Component::Normal(_))),
            "Invalid path in backup archive"
        );
        let first = name
            .components()
            .next()
            .ok_or_else(|| anyhow::anyhow!("Empty path in backup archive"))?
            .as_os_str();
        if !CONFIG_ITEMS.iter().any(|item| first == *item) {
            continue; // Older exports include other runtime files.
        }
        anyhow::ensure!(
            entry
                .unix_mode()
                .is_none_or(|mode| mode & 0o170000 != 0o120000),
            "Links are not supported in configuration archives"
        );
        let target = stage.path().join(name);
        if entry.is_dir() {
            fs::create_dir_all(target)?;
        } else {
            fs::create_dir_all(target.parent().unwrap())?;
            let mut file = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(target)?;
            std::io::copy(&mut entry, &mut file)?;
        }
    }

    let config: Value = serde_json::from_reader(fs::File::open(stage.path().join("config.json"))?)?;
    anyhow::ensure!(
        config.is_object(),
        "Invalid NetMount configuration in backup"
    );
    for key in ["settings", "framework", "mount", "api"] {
        if let Some(value) = config.get(key) {
            anyhow::ensure!(value.is_object(), "Invalid {key} section in backup");
        }
    }
    if let Some(mounts) = config["mount"].get("lists") {
        anyhow::ensure!(mounts.is_array(), "Invalid mount list in backup");
    }
    let openlist_config_path = stage.path().join("openlist/config.json");
    if openlist_config_path.exists() {
        fix_openlist_config_paths(&openlist_config_path, data_dir)?;
    } else {
        anyhow::ensure!(
            !stage.path().join("openlist").exists(),
            "OpenList configuration is missing from the backup"
        );
    }
    let rclone_config_path = stage.path().join("rclone.conf");
    anyhow::ensure!(
        !rclone_config_path.exists() || rclone_config_path.is_file(),
        "Invalid rclone configuration in backup"
    );
    Ok(stage)
}

fn install_staged_config(stage: &Path, data_dir: &Path) -> anyhow::Result<PathBuf> {
    let backup = tempfile::Builder::new()
        .prefix(".config-before-restore-")
        .tempdir_in(data_dir)?;
    let mut moved_old = Vec::new();
    let mut installed_new = Vec::new();
    let mut swap = || -> anyhow::Result<()> {
        for name in CONFIG_ITEMS {
            let replacement = stage.join(name);
            if !replacement.exists() {
                continue;
            }
            let existing = data_dir.join(name);
            if existing.exists() {
                fs::rename(&existing, backup.path().join(name))?;
                moved_old.push(name);
            }
            fs::rename(replacement, &existing)?;
            installed_new.push(name);
        }
        Ok(())
    };
    if let Err(error) = (swap)() {
        let rollback = || -> anyhow::Result<()> {
            for name in installed_new.into_iter().rev() {
                fs::rename(data_dir.join(name), stage.join(name))?;
            }
            for name in moved_old.into_iter().rev() {
                fs::rename(backup.path().join(name), data_dir.join(name))?;
            }
            Ok(())
        };
        if let Err(rollback_error) = (rollback)() {
            let backup_path = backup.keep();
            return Err(anyhow::anyhow!(
                "Restore failed: {error}. Rollback failed: {rollback_error}. Backup: {}",
                backup_path.display()
            ));
        }
        return Err(error);
    }
    Ok(backup.keep())
}

#[tauri::command]
pub async fn export_config(
    app: tauri::AppHandle<Runtime>,
    out_path: String,
) -> anyhow_tauri::TAResult<String> {
    let output = use_config_file_grant(&app, ConfigFileMode::Export, &out_path)?;
    let data_dir = app_data_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || export_to_archive(&data_dir, &output))
        .await
        .map_err(anyhow::Error::from)??;
    Ok(out_path)
}

#[tauri::command]
pub async fn import_config(
    app: tauri::AppHandle<Runtime>,
    zip_path: String,
) -> anyhow_tauri::TAResult<String> {
    let input = use_config_file_grant(&app, ConfigFileMode::Restore, &zip_path)?;
    let data_dir = app_data_dir(&app)?;
    let stage = tauri::async_runtime::spawn_blocking({
        let data_dir = data_dir.clone();
        move || stage_archive(&input, &data_dir)
    })
    .await
    .map_err(anyhow::Error::from)??;
    let restore = crate::ConfigRestoreGuard::begin()?;
    crate::stop_components().await.map_err(anyhow::Error::msg)?;
    let backup = tauri::async_runtime::spawn_blocking(move || {
        install_staged_config(stage.path(), &data_dir)
    })
    .await
    .map_err(anyhow::Error::from)??;
    restore.commit();
    Ok(backup.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_missing_child_under_resolved_root() {
        let root = tempfile::tempdir().unwrap();
        let child = root.path().join("missing").join("file");
        assert_eq!(
            canonicalize_with_missing(&child).unwrap(),
            root.path()
                .canonicalize()
                .unwrap()
                .join("missing")
                .join("file")
        );
    }

    #[test]
    fn backup_and_restore_preserve_existing_cache_and_reject_damaged_config() {
        let root = tempfile::tempdir().unwrap();
        let data = root.path().join("data");
        fs::create_dir_all(data.join("openlist")).unwrap();
        fs::create_dir_all(data.join("cache")).unwrap();
        fs::write(data.join("config.json"), "{}").unwrap();
        fs::write(data.join("cache/queued"), "keep").unwrap();
        fs::write(data.join("openlist/config.json"), "{}").unwrap();
        let archive = data.join("backup.zip");
        export_to_archive(&data, &archive).unwrap();
        let zip = zip::ZipArchive::new(fs::File::open(&archive).unwrap()).unwrap();
        assert_eq!(zip.len(), 2);

        fs::write(data.join("config.json"), r#"{"settings":{}}"#).unwrap();
        let stage = stage_archive(&archive, &data).unwrap();
        let backup = install_staged_config(stage.path(), &data).unwrap();
        assert_eq!(fs::read_to_string(data.join("config.json")).unwrap(), "{}");
        assert_eq!(
            fs::read_to_string(data.join("cache/queued")).unwrap(),
            "keep"
        );
        assert_eq!(
            fs::read_to_string(backup.join("config.json")).unwrap(),
            r#"{"settings":{}}"#
        );

        fs::write(data.join("openlist/config.json"), "invalid JSON").unwrap();
        export_to_archive(&data, &archive).unwrap();
        assert!(stage_archive(&archive, &data).is_err());
        assert_eq!(fs::read_to_string(data.join("config.json")).unwrap(), "{}");
    }
}
