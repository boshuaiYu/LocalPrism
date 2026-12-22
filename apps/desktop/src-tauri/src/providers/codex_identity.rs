//! Resolve the Codex client identity LocalPrism presents to ChatGPT.
//!
//! ChatGPT's Codex models endpoint filters the catalog by `client_version`.
//! A hardcoded stale version hides newer GPT models that the locally installed
//! Codex CLI already knows about.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

/// Last-resort version when LocalPrism cannot see a local Codex install.
pub const FALLBACK_CODEX_CLIENT_VERSION: &str = "0.155.0";

const CLIENT_VERSION_ENV: &str = "LOCALPRISM_CODEX_CLIENT_VERSION";

pub fn resolve_codex_client_version() -> String {
    if let Ok(value) = std::env::var(CLIENT_VERSION_ENV) {
        if let Some(version) = normalize_client_version(&value) {
            return version;
        }
    }
    version_from_models_cache().unwrap_or_else(|| FALLBACK_CODEX_CLIENT_VERSION.to_string())
}

pub fn codex_user_agent() -> String {
    codex_user_agent_for(&resolve_codex_client_version())
}

pub fn chatgpt_models_url() -> String {
    chatgpt_models_url_for(&resolve_codex_client_version())
}

pub fn codex_user_agent_for(version: &str) -> String {
    format!("codex-cli/{version}")
}

pub fn chatgpt_models_url_for(version: &str) -> String {
    format!(
        "{}?client_version={version}",
        super::openai_oauth::OPENAI_CODEX_MODELS_ENDPOINT
    )
}

struct CachedModelsCacheVersion {
    path: PathBuf,
    modified: SystemTime,
    len: u64,
    version: Option<String>,
}

fn models_cache_version_store() -> &'static Mutex<Option<CachedModelsCacheVersion>> {
    static STORE: OnceLock<Mutex<Option<CachedModelsCacheVersion>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(None))
}

fn version_from_models_cache() -> Option<String> {
    let path = models_cache_path()?;
    let metadata = std::fs::metadata(&path).ok()?;
    let modified = metadata.modified().ok()?;
    let len = metadata.len();

    {
        let guard = models_cache_version_store()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(cached) = guard.as_ref() {
            if cached.path == path && cached.modified == modified && cached.len == len {
                return cached.version.clone();
            }
        }
    }

    let version = read_client_version_from_models_cache(&path);
    let mut guard = models_cache_version_store()
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    *guard = Some(CachedModelsCacheVersion {
        path,
        modified,
        len,
        version: version.clone(),
    });
    version
}

fn read_client_version_from_models_cache(path: &Path) -> Option<String> {
    let json = std::fs::read_to_string(path).ok()?;
    let value: serde_json::Value = serde_json::from_str(&json).ok()?;
    normalize_client_version(value.get("client_version")?.as_str()?)
}

fn models_cache_path() -> Option<PathBuf> {
    if let Ok(home) = std::env::var("CODEX_HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return Some(PathBuf::from(trimmed).join("models_cache.json"));
        }
    }
    dirs::home_dir().map(|home| home.join(".codex").join("models_cache.json"))
}

fn normalize_client_version(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    let valid = trimmed.chars().all(|ch| ch.is_ascii_digit() || ch == '.')
        && trimmed.contains('.')
        && !trimmed.starts_with('.')
        && !trimmed.ends_with('.');
    valid.then(|| trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn restore_env(key: &str, previous: Option<String>) {
        match previous {
            Some(value) => std::env::set_var(key, value),
            None => std::env::remove_var(key),
        }
    }

    #[test]
    fn env_override_wins_over_cache_and_fallback() {
        let _guard = crate::providers::paths::lock_provider_env();
        let previous_override = std::env::var(CLIENT_VERSION_ENV).ok();
        let previous_home = std::env::var("CODEX_HOME").ok();
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(
            temp.path().join("models_cache.json"),
            r#"{"client_version":"0.179.0","models":[]}"#,
        )
        .unwrap();
        std::env::set_var("CODEX_HOME", temp.path());
        std::env::set_var(CLIENT_VERSION_ENV, "0.180.1");

        assert_eq!(resolve_codex_client_version(), "0.180.1");
        assert_eq!(codex_user_agent(), "codex-cli/0.180.1");
        assert!(chatgpt_models_url().ends_with("client_version=0.180.1"));
        assert_eq!(codex_user_agent_for("0.180.1"), "codex-cli/0.180.1");
        assert!(chatgpt_models_url_for("0.180.1").ends_with("client_version=0.180.1"));

        restore_env(CLIENT_VERSION_ENV, previous_override);
        restore_env("CODEX_HOME", previous_home);
    }

    #[test]
    fn models_cache_client_version_beats_fallback() {
        let _guard = crate::providers::paths::lock_provider_env();
        let previous_override = std::env::var(CLIENT_VERSION_ENV).ok();
        let previous_home = std::env::var("CODEX_HOME").ok();
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(
            temp.path().join("models_cache.json"),
            r#"{"client_version":"0.179.0","models":[]}"#,
        )
        .unwrap();
        std::env::remove_var(CLIENT_VERSION_ENV);
        std::env::set_var("CODEX_HOME", temp.path());

        assert_eq!(resolve_codex_client_version(), "0.179.0");

        restore_env(CLIENT_VERSION_ENV, previous_override);
        restore_env("CODEX_HOME", previous_home);
    }

    #[test]
    fn invalid_cache_version_falls_back() {
        let _guard = crate::providers::paths::lock_provider_env();
        let previous_override = std::env::var(CLIENT_VERSION_ENV).ok();
        let previous_home = std::env::var("CODEX_HOME").ok();
        let temp = tempfile::tempdir().unwrap();
        std::fs::write(
            temp.path().join("models_cache.json"),
            r#"{"client_version":"detected","models":[]}"#,
        )
        .unwrap();
        std::env::remove_var(CLIENT_VERSION_ENV);
        std::env::set_var("CODEX_HOME", temp.path());

        assert_eq!(
            resolve_codex_client_version(),
            FALLBACK_CODEX_CLIENT_VERSION
        );

        restore_env(CLIENT_VERSION_ENV, previous_override);
        restore_env("CODEX_HOME", previous_home);
    }

    #[test]
    fn models_cache_reread_when_file_metadata_changes() {
        let _guard = crate::providers::paths::lock_provider_env();
        let previous_override = std::env::var(CLIENT_VERSION_ENV).ok();
        let previous_home = std::env::var("CODEX_HOME").ok();
        let temp = tempfile::tempdir().unwrap();
        let cache_path = temp.path().join("models_cache.json");
        std::fs::write(&cache_path, r#"{"client_version":"0.179.0","models":[]}"#).unwrap();
        std::env::remove_var(CLIENT_VERSION_ENV);
        std::env::set_var("CODEX_HOME", temp.path());

        assert_eq!(resolve_codex_client_version(), "0.179.0");
        assert_eq!(resolve_codex_client_version(), "0.179.0");

        std::fs::write(
            &cache_path,
            r#"{"client_version":"0.180.0","models":[],"etag":"refresh"}"#,
        )
        .unwrap();

        assert_eq!(resolve_codex_client_version(), "0.180.0");

        restore_env(CLIENT_VERSION_ENV, previous_override);
        restore_env("CODEX_HOME", previous_home);
    }
}
