use crate::media_scope::MediaScope;
use crate::store::StoreAccountManager;
use omnis_core::Database;
use omnis_plugin_steam::gameprocess_log::parse_gameprocess_log;
use omnis_plugin_steam::vdf_parser::{
    detect_steam_installation, discover_library_folders, resolve_steam_root, scan_installed_games,
};
use omnis_sdk::constants::events;
use omnis_sdk::ExternalSessionDto;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};
use tauri::Emitter;
use tracing::{info, warn};

/// Scan Steam's local `logs/gameprocess_log.txt` and synchronize any unrecorded play sessions
/// into the Omnis `game_sessions` table for all Steam games currently in the library.
pub fn sync_local_steam_sessions(
    db: &Database,
) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    let steam_path: PathBuf = match detect_steam_installation() {
        Some(p) => p,
        None => {
            info!(
                "No Steam installation detected on this system; skipping local Steam session sync"
            );
            return Ok(0);
        }
    };

    let log_path = steam_path.join("logs").join("gameprocess_log.txt");
    sync_local_steam_sessions_from_path(db, &log_path)
}

/// Synchronize unrecorded Steam sessions from a specific `gameprocess_log.txt` file path into Omnis database.
///
/// Follows non-duplicative, idempotent semantics:
/// - Only games present in Omnis (`library_id = 'steam'`) are considered.
/// - Checks if a session with the same start timestamp (or within +/- 5 seconds) already exists.
/// - Updates game's `play_count` and `last_activity` if the imported sessions are newer.
/// - If the sum of session durations exceeds the game's recorded `playtime_seconds`, updates `playtime_seconds`.
pub fn sync_local_steam_sessions_from_path(
    db: &Database,
    log_path: &Path,
) -> Result<usize, Box<dyn std::error::Error + Send + Sync>> {
    if !log_path.exists() {
        info!(
            "Steam gameprocess_log.txt not found at {:?}; skipping sync",
            log_path
        );
        return Ok(0);
    }

    let sessions = parse_gameprocess_log(log_path);
    if sessions.is_empty() {
        return Ok(0);
    }

    let external_sessions: Vec<ExternalSessionDto> = sessions
        .into_iter()
        .map(|s| ExternalSessionDto {
            external_id: s.appid.to_string(),
            started_at: s.started_at,
            ended_at: s.ended_at,
            duration_seconds: s.duration_seconds,
        })
        .collect();

    let count = db.ingest_external_sessions("steam", &external_sessions)?;
    if count > 0 {
        info!(
            "Successfully synchronized {} unrecorded Steam sessions from gameprocess_log.txt",
            count
        );
    }
    Ok(count)
}

#[derive(Debug, Default)]
pub struct LocalSteamReconcileOutcome {
    pub changed: usize,
    pub media_paths: Vec<String>,
}

type SteamManifestFingerprint = Vec<(PathBuf, Option<SystemTime>, u64)>;

fn resolve_configured_steam_root(store_manager: Option<&StoreAccountManager>) -> Option<PathBuf> {
    let custom_path = store_manager
        .and_then(|mgr| mgr.get_integration_settings("steam").ok())
        .and_then(|s| s.custom_client_path)
        .filter(|p| !p.trim().is_empty())
        .map(PathBuf::from);
    resolve_steam_root(custom_path.as_deref())
}

fn should_reconcile_steam(db: &Database, store_manager: Option<&StoreAccountManager>) -> bool {
    if db.has_games_for_library("steam").unwrap_or(false) {
        return true;
    }
    store_manager
        .and_then(|mgr| mgr.load_session("steam").ok().flatten())
        .is_some()
}

fn compute_steamapps_fingerprint(steam_root: &Path) -> SteamManifestFingerprint {
    let mut entries = Vec::new();
    for vdf in [
        steam_root.join("steamapps").join("libraryfolders.vdf"),
        steam_root.join("config").join("libraryfolders.vdf"),
    ] {
        if let Ok(meta) = std::fs::metadata(&vdf) {
            entries.push((vdf, meta.modified().ok(), meta.len()));
        }
    }

    for folder in discover_library_folders(steam_root) {
        if let Ok(dir_entries) = std::fs::read_dir(&folder) {
            for entry in dir_entries.flatten() {
                let path = entry.path();
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if name.starts_with("appmanifest_") && name.ends_with(".acf") {
                        if let Ok(meta) = entry.metadata() {
                            entries.push((path, meta.modified().ok(), meta.len()));
                        }
                    }
                }
            }
        }
    }

    entries.sort_by(|a, b| a.0.cmp(&b.0));
    entries
}

/// Reconciles local Steam `appmanifest_*.acf` installations against the SQLite catalog.
///
/// Updates games that were already synced from the cloud catalog (`is_installed = 0` -> `1`),
/// inserts newly installed Steam titles, and marks games uninstalled if their manifest disappears
/// from a mounted Steam library folder.
pub fn reconcile_local_steam_installations(
    db: &Database,
    store_manager: Option<&StoreAccountManager>,
) -> Result<LocalSteamReconcileOutcome, String> {
    if !should_reconcile_steam(db, store_manager) {
        return Ok(LocalSteamReconcileOutcome::default());
    }

    let Some(steam_root) = resolve_configured_steam_root(store_manager) else {
        return Ok(LocalSteamReconcileOutcome::default());
    };

    let scanned_roots = discover_library_folders(&steam_root);
    let local_games = scan_installed_games(&steam_root);

    let mut media_paths = Vec::new();
    for g in &local_games {
        if g.is_installed {
            if let Some(ref c) = g.cover_image_path {
                media_paths.push(c.clone());
            }
            if let Some(ref b) = g.background_image_path {
                media_paths.push(b.clone());
            }
        }
    }

    let changed = db
        .reconcile_local_installations("steam", &local_games, &scanned_roots, true)
        .map_err(|e| e.to_string())?;

    if changed > 0 {
        let _ = db.recompute_duplicates();
    }

    Ok(LocalSteamReconcileOutcome {
        changed,
        media_paths,
    })
}

/// Spawns a lightweight background watcher that detects Steam game installations and
/// uninstallations via `steamapps/appmanifest_*.acf` metadata fingerprints (plus immediate
/// checks on window focus or after triggering a Steam install).
pub fn spawn_steam_install_watcher(
    app_handle: tauri::AppHandle,
    db: Arc<Database>,
    store_manager: Arc<StoreAccountManager>,
    media_scope: Arc<MediaScope>,
    wake_notify: Arc<tokio::sync::Notify>,
) {
    const POLL_INTERVAL: Duration = Duration::from_secs(5);
    const WAKE_DEBOUNCE: Duration = Duration::from_millis(1500);

    tauri::async_runtime::spawn(async move {
        let mut last_fingerprint: Option<SteamManifestFingerprint> = None;
        let mut was_active = false;
        let mut last_run: Option<Instant> = None;

        loop {
            if let Some(prev) = last_run {
                let elapsed = prev.elapsed();
                if elapsed < WAKE_DEBOUNCE {
                    tokio::time::sleep(WAKE_DEBOUNCE - elapsed).await;
                }
            }
            last_run = Some(Instant::now());

            let db_chk = db.clone();
            let mgr_chk = store_manager.clone();
            let check = tokio::task::spawn_blocking(move || {
                let active = should_reconcile_steam(&db_chk, Some(&mgr_chk));
                let fp = if active {
                    resolve_configured_steam_root(Some(&mgr_chk))
                        .map(|root| compute_steamapps_fingerprint(&root))
                } else {
                    None
                };
                (active, fp)
            })
            .await;

            if let Ok((active, Some(fp))) = check {
                let needs_reconcile = !was_active
                    || last_fingerprint.as_ref().is_none_or(|prev| prev != &fp);
                was_active = active;
                last_fingerprint = Some(fp);

                if needs_reconcile {
                    let db_rec = db.clone();
                    let mgr_rec = store_manager.clone();
                    match tokio::task::spawn_blocking(move || {
                        reconcile_local_steam_installations(&db_rec, Some(&mgr_rec))
                    })
                    .await
                    {
                        Ok(Ok(outcome)) if outcome.changed > 0 => {
                            if !outcome.media_paths.is_empty() {
                                media_scope.allow_media_paths(
                                    outcome.media_paths.iter().map(String::as_str),
                                );
                            }
                            info!(
                                "Local Steam reconciliation updated {} game(s); refreshing library",
                                outcome.changed
                            );
                            let _ = app_handle.emit(events::LIBRARY_UPDATED, ());
                        }
                        Ok(Err(e)) => {
                            warn!("Local Steam installation reconciliation error: {}", e);
                        }
                        Err(e) => {
                            warn!("Local Steam installation reconciliation task failed: {}", e);
                        }
                        _ => {}
                    }
                }
            } else if let Ok((active, None)) = check {
                was_active = active;
            }

            tokio::select! {
                _ = tokio::time::sleep(POLL_INTERVAL) => {}
                _ = wake_notify.notified() => {}
            }
        }
    });
}
