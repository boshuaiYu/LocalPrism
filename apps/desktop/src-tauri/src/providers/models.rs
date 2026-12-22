use std::collections::HashMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use super::codex_identity::{
    chatgpt_models_url_for, codex_user_agent_for, resolve_codex_client_version,
};
use super::paths::{models_cache_path, write_secret_json};
use super::store::{load_index, load_oauth, OAuthKind};
use super::types::{
    ApiFormat, ProviderModel, SavedProvider, CHATGPT_MODEL_LUNA, CHATGPT_MODEL_SOL,
    CHATGPT_MODEL_TERRA, CHATGPT_OFFICIAL_ID, CLAUDE_OFFICIAL_ID,
};

const CACHE_TTL_MS: i64 = 10 * 60 * 1000;
const CATALOG_CACHE_SCHEMA: u32 = 5;
const ANTHROPIC_MODELS_URL: &str = "https://api.anthropic.com/v1/models";
const ANTHROPIC_VERSION: &str = "2023-06-01";
const ANTHROPIC_OAUTH_BETA: &str = "oauth-2025-04-20";

#[derive(Debug, Default, Serialize, Deserialize)]
struct CatalogCacheFile {
    #[serde(default)]
    schema_version: u32,
    #[serde(default)]
    catalogs: HashMap<String, CachedCatalog>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedCatalog {
    fetched_at_ms: i64,
    models: Vec<ProviderModel>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    client_version: Option<String>,
}

pub fn bundled_chatgpt_models() -> Vec<ProviderModel> {
    vec![
        model(CHATGPT_MODEL_SOL, "GPT-5.6 Sol", true),
        model(CHATGPT_MODEL_TERRA, "GPT-5.6 Terra", false),
        model(CHATGPT_MODEL_LUNA, "GPT-5.6 Luna", false),
        model("gpt-5.3-codex", "GPT-5.3 Codex", false),
    ]
}

pub fn bundled_claude_models() -> Vec<ProviderModel> {
    vec![
        ProviderModel {
            id: "sonnet".into(),
            display_name: "Sonnet".into(),
            reasoning_efforts: claude_efforts(),
            is_default: true,
            context_window: Some(200_000),
            metadata: None,
        },
        ProviderModel {
            id: "opus".into(),
            display_name: "Opus".into(),
            reasoning_efforts: claude_efforts(),
            is_default: false,
            context_window: Some(200_000),
            metadata: None,
        },
        ProviderModel {
            id: "haiku".into(),
            display_name: "Haiku".into(),
            reasoning_efforts: claude_efforts(),
            is_default: false,
            context_window: Some(200_000),
            metadata: None,
        },
        ProviderModel {
            id: "opusplan".into(),
            display_name: "OpusPlan".into(),
            reasoning_efforts: claude_efforts(),
            is_default: false,
            context_window: Some(200_000),
            metadata: None,
        },
    ]
}

fn model(id: &str, name: &str, is_default: bool) -> ProviderModel {
    ProviderModel {
        id: id.to_string(),
        display_name: name.to_string(),
        reasoning_efforts: default_efforts(),
        is_default,
        context_window: Some(272_000),
        metadata: None,
    }
}

fn default_efforts() -> Vec<String> {
    vec![
        "low".into(),
        "medium".into(),
        "high".into(),
        "xhigh".into(),
    ]
}

fn claude_efforts() -> Vec<String> {
    vec!["low".into(), "medium".into(), "high".into()]
}

pub async fn models_for_active() -> Result<Vec<ProviderModel>, String> {
    models_for_active_id(false).await
}

pub async fn models_for_active_fresh() -> Result<Vec<ProviderModel>, String> {
    models_for_active_id(true).await
}

async fn models_for_active_id(force: bool) -> Result<Vec<ProviderModel>, String> {
    let index = load_index()?;
    let Some(id) = index.active_id.clone() else {
        return Ok(Vec::new());
    };
    models_for_provider(&id, force).await
}

pub async fn models_for_provider(id: &str, force: bool) -> Result<Vec<ProviderModel>, String> {
    if !force {
        if let Some(cached) = load_cached_if_fresh(id) {
            return Ok(cached);
        }
    }
    match fetch_live_models(id).await {
        Ok((models, client_version)) if !models.is_empty() => {
            save_cached_models_with_client_version(id, &models, client_version.as_deref())?;
            Ok(models)
        }
        Ok(_) | Err(_) => {
            if let Some(cached) = load_cached(id).filter(|models| !models.is_empty()) {
                return Ok(cached);
            }
            Ok(fallback_models(id))
        }
    }
}

pub fn cached_models_for_active() -> Vec<ProviderModel> {
    let Ok(index) = load_index() else {
        return Vec::new();
    };
    let Some(id) = index.active_id.as_deref() else {
        return Vec::new();
    };
    load_cached(id)
        .filter(|models| !models.is_empty())
        .unwrap_or_else(|| fallback_models(id))
}

/// Context window from the active provider catalog, when that model lists one.
pub(crate) fn catalog_context_window(model: &str) -> Option<u64> {
    let needle = normalize_model_key(model);
    if needle.is_empty() {
        return None;
    }
    let models = cached_models_for_active();
    let exact = models.iter().find(|candidate| {
        normalize_model_key(&candidate.id) == needle
            || normalize_model_key(&candidate.display_name) == needle
    });
    exact
        .and_then(|candidate| candidate.context_window)
        .filter(|window| *window > 0)
}

fn normalize_model_key(value: &str) -> String {
    let trimmed = value.trim();
    let lower = trimmed.to_ascii_lowercase();
    let base = lower
        .strip_suffix("[1m]")
        .map(|stripped| trimmed[..stripped.len()].trim())
        .unwrap_or(trimmed);
    base.chars()
        .filter(|ch| ch.is_ascii_alphanumeric())
        .flat_map(|ch| ch.to_lowercase())
        .collect()
}

pub fn save_cached_models(id: &str, models: &[ProviderModel]) -> Result<(), String> {
    save_cached_models_with_client_version(id, models, None)
}

fn save_cached_models_with_client_version(
    id: &str,
    models: &[ProviderModel],
    client_version: Option<&str>,
) -> Result<(), String> {
    let path = models_cache_path()?;
    let mut file = load_cache_file();
    file.schema_version = CATALOG_CACHE_SCHEMA;
    file.catalogs.insert(
        id.to_string(),
        CachedCatalog {
            fetched_at_ms: now_ms(),
            models: models.to_vec(),
            client_version: chatgpt_cache_client_version(id, client_version),
        },
    );
    let json = serde_json::to_string_pretty(&file)
        .map_err(|err| format!("Failed to serialize models cache: {err}"))?;
    write_secret_json(&path, &json)
}

pub fn clear_cached_models(id: &str) -> Result<(), String> {
    let path = models_cache_path()?;
    let mut file = load_cache_file();
    if file.catalogs.remove(id).is_none() && !path.exists() {
        return Ok(());
    }
    file.schema_version = CATALOG_CACHE_SCHEMA;
    let json = serde_json::to_string_pretty(&file)
        .map_err(|err| format!("Failed to serialize models cache: {err}"))?;
    write_secret_json(&path, &json)
}

fn fallback_models(id: &str) -> Vec<ProviderModel> {
    if id == CLAUDE_OFFICIAL_ID {
        return bundled_claude_models();
    }
    if id == CHATGPT_OFFICIAL_ID {
        return bundled_chatgpt_models();
    }
    load_index()
        .ok()
        .and_then(|index| index.third_party(id).cloned())
        .map(|provider| configured_third_party_models(&provider))
        .unwrap_or_default()
}

fn configured_third_party_models(provider: &SavedProvider) -> Vec<ProviderModel> {
    let mut models = Vec::new();
    push_unique_model(&mut models, &provider.models.main, true);
    if let Some(sonnet) = provider.models.sonnet.as_deref() {
        push_unique_model(&mut models, sonnet, false);
    }
    if let Some(opus) = provider.models.opus.as_deref() {
        push_unique_model(&mut models, opus, false);
    }
    if let Some(haiku) = provider.models.haiku.as_deref() {
        push_unique_model(&mut models, haiku, false);
    }
    apply_preferred_default(&mut models, Some(provider.models.main.as_str()));
    apply_known_reasoning_efforts(&provider.base_url, &mut models);
    models
}

fn apply_known_reasoning_efforts(base_url: &str, models: &mut [ProviderModel]) {
    for model in models {
        if !model.reasoning_efforts.is_empty() {
            continue;
        }
        if let Some(efforts) =
            crate::anthropic_proxy::reasoning::known_reasoning_efforts(base_url, &model.id)
        {
            model.reasoning_efforts = efforts.iter().map(|value| (*value).to_string()).collect();
        }
    }
}

fn push_unique_model(models: &mut Vec<ProviderModel>, id: &str, is_default: bool) {
    let id = id.trim();
    if id.is_empty() || models.iter().any(|model| model.id == id) {
        return;
    }
    models.push(ProviderModel {
        id: id.to_string(),
        display_name: id.to_string(),
        reasoning_efforts: Vec::new(),
        is_default,
        context_window: None,
        metadata: None,
    });
}

async fn fetch_live_models(id: &str) -> Result<(Vec<ProviderModel>, Option<String>), String> {
    if id == CHATGPT_OFFICIAL_ID {
        let (models, client_version) = live_chatgpt_models_with_version().await?;
        return Ok((models, Some(client_version)));
    }
    if id == CLAUDE_OFFICIAL_ID {
        return Ok((live_claude_models().await?, None));
    }
    let index = load_index()?;
    let provider = index
        .third_party(id)
        .cloned()
        .ok_or_else(|| format!("Unknown provider: {id}"))?;
    Ok((live_third_party_models(&provider).await?, None))
}

fn chatgpt_cache_client_version(id: &str, client_version: Option<&str>) -> Option<String> {
    if id != CHATGPT_OFFICIAL_ID {
        return None;
    }
    Some(
        client_version
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToString::to_string)
            .unwrap_or_else(resolve_codex_client_version),
    )
}

pub async fn live_chatgpt_models() -> Result<Vec<ProviderModel>, String> {
    live_chatgpt_models_with_version()
        .await
        .map(|(models, _)| models)
}

async fn live_chatgpt_models_with_version() -> Result<(Vec<ProviderModel>, String), String> {
    let tokens = match super::openai_oauth::ensure_fresh_tokens().await {
        Ok(tokens) => tokens,
        Err(_) => load_oauth(OAuthKind::OpenAi)?
            .ok_or_else(|| "ChatGPT Official is not signed in".to_string())?,
    };
    let client_version = resolve_codex_client_version();
    let mut headers = vec![
        (
            "Authorization".to_string(),
            format!("Bearer {}", tokens.access_token),
        ),
        (
            "User-Agent".to_string(),
            codex_user_agent_for(&client_version),
        ),
        (
            "originator".to_string(),
            super::openai_oauth::OPENAI_CODEX_ORIGINATOR.to_string(),
        ),
    ];
    if let Some(account_id) = tokens.account_id.as_deref() {
        headers.push(("ChatGPT-Account-Id".to_string(), account_id.to_string()));
    }
    let url = chatgpt_models_url_for(&client_version);
    let value = fetch_json(&url, &headers).await?;
    let parsed = parse_live_models(&value);
    if parsed.is_empty() {
        Err("ChatGPT models response did not include any visible models".into())
    } else {
        Ok((parsed, client_version))
    }
}

async fn live_claude_models() -> Result<Vec<ProviderModel>, String> {
    let tokens = match super::claude_oauth::ensure_fresh_tokens().await {
        Ok(tokens) => tokens,
        Err(_) => load_oauth(OAuthKind::Claude)?
            .ok_or_else(|| "Claude Official is not signed in".to_string())?,
    };
    let headers = vec![
        (
            "Authorization".to_string(),
            format!("Bearer {}", tokens.access_token),
        ),
        ("anthropic-version".to_string(), ANTHROPIC_VERSION.to_string()),
        ("anthropic-beta".to_string(), ANTHROPIC_OAUTH_BETA.to_string()),
    ];
    let value = fetch_json(ANTHROPIC_MODELS_URL, &headers).await?;
    let parsed = parse_live_models(&value);
    if parsed.is_empty() {
        Err("Claude models response did not include any visible models".into())
    } else {
        Ok(parsed)
    }
}

async fn live_third_party_models(provider: &SavedProvider) -> Result<Vec<ProviderModel>, String> {
    super::ensure_secure_provider_base_url(&provider.base_url)?;
    let headers = third_party_headers(provider);
    let mut last_error = "Third-party models request failed".to_string();
    for url in candidate_model_urls(&provider.base_url) {
        match fetch_json(&url, &headers).await {
            Ok(value) => {
                let mut parsed = parse_live_models(&value);
                if parsed.is_empty() {
                    last_error = format!("{url} did not include any visible models");
                    continue;
                }
                merge_configured_models(&mut parsed, provider);
                apply_known_reasoning_efforts(&provider.base_url, &mut parsed);
                return Ok(parsed);
            }
            Err(error) => last_error = format!("{url}: {error}"),
        }
    }
    Err(last_error)
}

fn third_party_headers(provider: &SavedProvider) -> Vec<(String, String)> {
    match provider.api_format {
        ApiFormat::Anthropic => vec![
            ("x-api-key".to_string(), provider.api_key.clone()),
            (
                "Authorization".to_string(),
                format!("Bearer {}", provider.api_key),
            ),
            ("anthropic-version".to_string(), ANTHROPIC_VERSION.to_string()),
        ],
        ApiFormat::OpenaiChat | ApiFormat::OpenaiResponses => vec![(
            "Authorization".to_string(),
            format!("Bearer {}", provider.api_key),
        )],
    }
}

pub fn candidate_model_urls(base_url: &str) -> Vec<String> {
    let base = base_url.trim().trim_end_matches('/');
    if base.is_empty() {
        return Vec::new();
    }
    if base.ends_with("/models") {
        return vec![base.to_string()];
    }
    let mut urls = vec![format!("{base}/models")];
    if !base.ends_with("/v1") {
        urls.push(format!("{base}/v1/models"));
    }
    urls
}

fn merge_configured_models(models: &mut Vec<ProviderModel>, provider: &SavedProvider) {
    push_unique_model(models, &provider.models.main, false);
    apply_preferred_default(models, Some(provider.models.main.as_str()));
}

fn apply_preferred_default(models: &mut [ProviderModel], preferred: Option<&str>) {
    if models.is_empty() {
        return;
    }
    let preferred = preferred
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .and_then(|id| models.iter().position(|model| model.id == id));
    let current_default = models.iter().position(|model| model.is_default);
    let index = preferred.or(current_default).unwrap_or(0);
    for model in models.iter_mut() {
        model.is_default = false;
    }
    if let Some(model) = models.get_mut(index) {
        model.is_default = true;
    }
}

fn load_cached_if_fresh(id: &str) -> Option<Vec<ProviderModel>> {
    let cached = load_cache_file().catalogs.get(id).cloned()?;
    if now_ms().saturating_sub(cached.fetched_at_ms) > CACHE_TTL_MS {
        return None;
    }
    if cached.models.is_empty() {
        return None;
    }
    if id == CHATGPT_OFFICIAL_ID {
        let current_version = resolve_codex_client_version();
        if cached.client_version.as_deref() != Some(current_version.as_str()) {
            return None;
        }
    }
    Some(with_known_reasoning_efforts(id, cached.models))
}

fn load_cached(id: &str) -> Option<Vec<ProviderModel>> {
    let models = load_cache_file().catalogs.get(id)?.models.clone();
    if models.is_empty() {
        None
    } else {
        Some(with_known_reasoning_efforts(id, models))
    }
}

/// Live catalogs omit efforts, and those empty lists stay in the cache.
/// The UI reads this cache before the next refresh, so fill known ladders
/// on the way out. Advertised efforts are left as stored.
fn with_known_reasoning_efforts(id: &str, mut models: Vec<ProviderModel>) -> Vec<ProviderModel> {
    let Ok(index) = load_index() else {
        return models;
    };
    let Some(provider) = index.third_party(id) else {
        return models;
    };
    apply_known_reasoning_efforts(&provider.base_url, &mut models);
    models
}

fn load_cache_file() -> CatalogCacheFile {
    let Ok(path) = models_cache_path() else {
        return CatalogCacheFile::default();
    };
    let Ok(content) = std::fs::read_to_string(path) else {
        return CatalogCacheFile::default();
    };
    let parsed: CatalogCacheFile =
        serde_json::from_str(content.trim_start_matches('\u{feff}')).unwrap_or_default();
    if parsed.schema_version != CATALOG_CACHE_SCHEMA {
        return CatalogCacheFile::default();
    }
    parsed
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| i64::try_from(duration.as_millis()).unwrap_or(i64::MAX))
        .unwrap_or(0)
}

async fn fetch_json(
    url: &str,
    headers: &[(String, String)],
) -> Result<serde_json::Value, String> {
    super::ensure_secure_provider_base_url(url)?;
    let client = super::bypass_system_proxy_for_loopback(
        reqwest::Client::builder()
            .use_rustls_tls()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(8)),
        url,
    )
    .build()
    .map_err(|err| format!("Failed to build models client: {err}"))?;
    let mut request = client.get(url);
    for (key, value) in headers {
        request = request.header(key, value);
    }
    let response = request
        .send()
        .await
        .map_err(|err| format!("Models request failed: {err}"))?;
    if !response.status().is_success() {
        return Err(format!(
            "Models request returned HTTP {}",
            response.status()
        ));
    }
    response
        .json()
        .await
        .map_err(|err| format!("Models JSON invalid: {err}"))
}

pub fn parse_live_models(value: &serde_json::Value) -> Vec<ProviderModel> {
    let items = value
        .get("models")
        .or_else(|| value.get("data"))
        .and_then(|item| item.as_array())
        .cloned()
        .unwrap_or_default();
    let mut parsed = Vec::new();
    for item in items {
        let id = item
            .get("slug")
            .or_else(|| item.get("id"))
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .trim();
        if id.is_empty() || id.starts_with("codex-auto-review") {
            continue;
        }
        let visibility = item
            .get("visibility")
            .and_then(|value| value.as_str())
            .unwrap_or("list");
        if visibility != "list" && visibility != "visible" {
            continue;
        }
        let display = item
            .get("display_name")
            .or_else(|| item.get("name"))
            .and_then(|value| value.as_str())
            .unwrap_or(id);
        let flagged_default = item
            .get("is_default")
            .or_else(|| item.get("default"))
            .and_then(|value| value.as_bool())
            .unwrap_or(false);
        let priority = item.get("priority").and_then(|value| value.as_i64());
        parsed.push((
            ProviderModel {
                id: id.to_string(),
                display_name: display.to_string(),
                reasoning_efforts: parse_efforts(&item),
                is_default: flagged_default,
                context_window: parse_context_window(&item),
                metadata: item.as_object().is_some().then(|| item.clone()),
            },
            priority,
        ));
    }
    apply_account_default(&mut parsed);
    parsed.into_iter().map(|(model, _)| model).collect()
}

fn apply_account_default(parsed: &mut [(ProviderModel, Option<i64>)]) {
    if parsed.is_empty() {
        return;
    }
    let index = if parsed.iter().any(|(_, priority)| priority.is_some()) {
        parsed
            .iter()
            .enumerate()
            .min_by(|(_, left), (_, right)| {
                left.1
                    .unwrap_or(i64::MAX)
                    .cmp(&right.1.unwrap_or(i64::MAX))
                    .then_with(|| left.0.id.cmp(&right.0.id))
            })
            .map(|(index, _)| index)
    } else {
        parsed.iter().position(|(model, _)| model.is_default)
    }
    .unwrap_or(0);
    for (model, _) in parsed.iter_mut() {
        model.is_default = false;
    }
    if let Some((model, _)) = parsed.get_mut(index) {
        model.is_default = true;
    }
}

fn parse_efforts(item: &serde_json::Value) -> Vec<String> {
    item.get("supported_reasoning_levels")
        .or_else(|| item.get("supported_reasoning_efforts"))
        .or_else(|| item.get("reasoning_efforts"))
        .and_then(|value| value.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(parse_effort_token)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default()
}

fn parse_context_window(item: &serde_json::Value) -> Option<u64> {
    const KEYS: [&str; 6] = [
        "context_window",
        "contextWindow",
        "max_context_window",
        "maxContextWindow",
        "input_token_limit",
        "max_input_tokens",
    ];
    for key in KEYS {
        if let Some(window) = item.get(key).and_then(json_u64).filter(|value| *value > 0) {
            return Some(window);
        }
    }
    const POINTERS: [&str; 3] = [
        "/limits/context_window",
        "/limits/max_context_window",
        "/capabilities/context_window",
    ];
    for pointer in POINTERS {
        if let Some(window) = item.pointer(pointer).and_then(json_u64).filter(|value| *value > 0) {
            return Some(window);
        }
    }
    None
}

fn json_u64(value: &serde_json::Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_i64().and_then(|n| u64::try_from(n).ok()))
        .or_else(|| value.as_f64().and_then(|n| (n.is_finite() && n > 0.0).then_some(n as u64)))
}

fn parse_effort_token(value: &serde_json::Value) -> Option<String> {
    value.as_str().map(str::to_string).or_else(|| {
        value
            .get("effort")
            .or_else(|| value.get("id"))
            .or_else(|| value.get("reasoningEffort"))
            .or_else(|| value.get("reasoning_effort"))
            .and_then(|effort| effort.as_str())
            .map(str::to_string)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::providers::codex_identity::chatgpt_models_url;

    #[test]
    fn chatgpt_models_url_includes_resolved_client_version() {
        let _guard = crate::providers::paths::lock_provider_env();
        let previous = std::env::var("LOCALPRISM_CODEX_CLIENT_VERSION").ok();
        std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", "0.180.1");
        let url = chatgpt_models_url();
        match previous {
            Some(value) => std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", value),
            None => std::env::remove_var("LOCALPRISM_CODEX_CLIENT_VERSION"),
        }
        assert!(
            url.contains("client_version=0.180.1"),
            "expected resolved client_version in {url}"
        );
    }

    #[test]
    fn chatgpt_fresh_cache_invalidates_when_client_version_changes() {
        let (_dir, _guard) = isolate_provider_dirs();
        let previous = std::env::var("LOCALPRISM_CODEX_CLIENT_VERSION").ok();
        std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", "0.155.0");
        save_cached_models(
            CHATGPT_OFFICIAL_ID,
            &[catalog_model("gpt-6-astra", Vec::new(), true)],
        )
        .expect("save chatgpt cache");

        let fresh = load_cached_if_fresh(CHATGPT_OFFICIAL_ID)
            .expect("matching client_version should keep the fresh cache");
        assert_eq!(fresh[0].id, "gpt-6-astra");

        std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", "0.179.0");
        assert!(
            load_cached_if_fresh(CHATGPT_OFFICIAL_ID).is_none(),
            "client_version change must invalidate the fresh ChatGPT catalog cache"
        );
        let offline = load_cached(CHATGPT_OFFICIAL_ID)
            .expect("offline fallback should still return the previous catalog");
        assert_eq!(offline[0].id, "gpt-6-astra");

        match previous {
            Some(value) => std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", value),
            None => std::env::remove_var("LOCALPRISM_CODEX_CLIENT_VERSION"),
        }
    }

    #[test]
    fn chatgpt_cache_keeps_the_client_version_used_for_the_live_fetch() {
        let (_dir, _guard) = isolate_provider_dirs();
        let previous = std::env::var("LOCALPRISM_CODEX_CLIENT_VERSION").ok();
        std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", "0.155.0");
        // The live fetch used 0.155.0; the local version changes before the cache write.
        std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", "0.179.0");
        save_cached_models_with_client_version(
            CHATGPT_OFFICIAL_ID,
            &[catalog_model("gpt-6-astra", Vec::new(), true)],
            Some("0.155.0"),
        )
        .expect("save chatgpt cache with the fetch version");

        let cached = load_cache_file()
            .catalogs
            .get(CHATGPT_OFFICIAL_ID)
            .cloned()
            .expect("chatgpt cache entry");
        assert_eq!(cached.client_version.as_deref(), Some("0.155.0"));
        assert!(
            load_cached_if_fresh(CHATGPT_OFFICIAL_ID).is_none(),
            "a cache written for 0.155.0 must not stay fresh after the resolved version becomes 0.179.0"
        );

        match previous {
            Some(value) => std::env::set_var("LOCALPRISM_CODEX_CLIENT_VERSION", value),
            None => std::env::remove_var("LOCALPRISM_CODEX_CLIENT_VERSION"),
        }
    }

    #[test]
    fn live_catalog_filters_internal_models_and_uses_api_default() {
        let value = serde_json::json!({
            "data": [
                {"id": "gpt-5.3-codex", "display_name": "Codex", "visibility": "list"},
                {"id": "gpt-5.4", "display_name": "GPT-5.4", "visibility": "list", "is_default": true},
                {"id": "codex-auto-review-1", "visibility": "list"},
                {"id": "hidden", "visibility": "hidden"}
            ]
        });
        let models = parse_live_models(&value);
        assert_eq!(models.len(), 2);
        assert_eq!(models[1].id, "gpt-5.4");
        assert!(models[1].is_default);
        assert!(!models[0].is_default);
    }

    #[test]
    fn first_visible_model_is_default_when_api_omits_flag() {
        let value = serde_json::json!({
            "models": [
                {"id": "gpt-5.4", "display_name": "GPT-5.4", "visibility": "list"},
                {"id": "gpt-5.3-codex", "visibility": "list"}
            ]
        });
        let models = parse_live_models(&value);
        assert_eq!(models[0].id, "gpt-5.4");
        assert!(models[0].is_default);
    }

    #[test]
    fn account_catalog_uses_codex_priority_and_slug() {
        let value = serde_json::json!({
            "models": [
                {
                    "slug": "gpt-5.6-terra",
                    "display_name": "GPT-5.6-Terra",
                    "visibility": "list",
                    "priority": 7,
                    "supported_reasoning_levels": [{"effort": "low"}, {"effort": "xhigh"}]
                },
                {
                    "slug": "gpt-5.6-sol",
                    "display_name": "GPT-5.6-Sol",
                    "visibility": "list",
                    "priority": 1,
                    "supported_reasoning_levels": [{"effort": "low"}, {"effort": "max"}]
                },
                {
                    "slug": "gpt-6-astra",
                    "display_name": "GPT-6-Astra",
                    "visibility": "list",
                    "priority": 1
                },
                {
                    "slug": "gpt-reserve",
                    "visibility": "hide",
                    "priority": 3
                },
                {
                    "slug": "codex-auto-review",
                    "visibility": "list"
                }
            ]
        });
        let models = parse_live_models(&value);
        assert_eq!(
            models.iter().map(|model| model.id.as_str()).collect::<Vec<_>>(),
            vec!["gpt-5.6-terra", "gpt-5.6-sol", "gpt-6-astra"]
        );
        assert_eq!(
            models.iter().find(|model| model.is_default).map(|model| model.id.as_str()),
            Some("gpt-5.6-sol")
        );
        assert_eq!(
            models.iter().find(|model| model.id == "gpt-5.6-sol").map(|model| model.reasoning_efforts.clone()),
            Some(vec!["low".into(), "max".into()])
        );
    }

    #[test]
    fn bundled_chatgpt_models_use_272k_until_catalog_overrides() {
        for model in bundled_chatgpt_models() {
            assert_eq!(model.context_window, Some(272_000), "{}", model.id);
        }
    }

    #[test]
    fn live_catalog_keeps_per_model_windows() {
        let value = serde_json::json!({
            "models": [
                {
                    "slug": "gpt-5.6-luna",
                    "display_name": "GPT-5.6-Luna",
                    "visibility": "list",
                    "context_window": 272000
                },
                {
                    "slug": "gpt-5.6-terra",
                    "display_name": "GPT-5.6-Terra",
                    "visibility": "list",
                    "limits": { "context_window": 400000 }
                }
            ]
        });
        let models = parse_live_models(&value);
        assert_eq!(
            models.iter().find(|model| model.id == "gpt-5.6-luna").map(|model| model.context_window),
            Some(Some(272_000))
        );
        assert_eq!(
            models.iter().find(|model| model.id == "gpt-5.6-terra").map(|model| model.context_window),
            Some(Some(400_000))
        );
    }

    #[test]
    fn live_catalog_reads_context_window_before_max() {
        let value = serde_json::json!({
            "models": [{
                "slug": "gpt-6-astra",
                "display_name": "GPT-6-Astra",
                "visibility": "list",
                "context_window": 272000,
                "max_context_window": 872000
            }]
        });
        let models = parse_live_models(&value);
        assert_eq!(models[0].context_window, Some(272_000));
    }

    #[test]
    fn parse_efforts_reads_reasoning_effort_objects() {
        let value = serde_json::json!({
            "data": [{
                "id": "gpt-5.6-terra",
                "display_name": "GPT-5.6 Terra",
                "supported_reasoning_efforts": [
                    { "reasoningEffort": "low" },
                    { "reasoningEffort": "xhigh" }
                ]
            }]
        });
        let models = parse_live_models(&value);
        assert_eq!(models[0].reasoning_efforts, vec!["low", "xhigh"]);
    }

    #[test]
    fn live_catalog_without_efforts_stays_empty_and_keeps_metadata() {
        let value = serde_json::json!({
            "data": [{
                "id": "claude-opus-4-6",
                "display_name": "Opus",
                "capabilities": {
                    "thinking": { "min": 0, "max": 64, "step": 8, "default": 16 }
                }
            }]
        });
        let models = parse_live_models(&value);
        assert!(models[0].reasoning_efforts.is_empty());
        let metadata = models[0].metadata.as_ref().expect("catalog metadata");
        assert_eq!(metadata["capabilities"]["thinking"]["min"], 0);
        assert_eq!(metadata["capabilities"]["thinking"]["max"], 64);
        assert_eq!(metadata["capabilities"]["thinking"]["step"], 8);
        assert_eq!(metadata["id"], "claude-opus-4-6");
    }

    #[test]
    fn known_provider_ladders_fill_empty_catalogs_and_keep_advertised_efforts() {
        let mut models = vec![
            ProviderModel {
                id: "deepseek-v4-pro".into(),
                display_name: "deepseek-v4-pro".into(),
                reasoning_efforts: Vec::new(),
                is_default: true,
                context_window: None,
                metadata: None,
            },
            ProviderModel {
                id: "deepseek-ai/DeepSeek-V4-Flash".into(),
                display_name: "V4 Flash".into(),
                reasoning_efforts: Vec::new(),
                is_default: false,
                context_window: None,
                metadata: None,
            },
            ProviderModel {
                id: "Qwen/Qwen3-32B".into(),
                display_name: "Qwen3".into(),
                reasoning_efforts: Vec::new(),
                is_default: false,
                context_window: None,
                metadata: None,
            },
            ProviderModel {
                id: "deepseek-ai/DeepSeek-V3".into(),
                display_name: "V3".into(),
                reasoning_efforts: Vec::new(),
                is_default: false,
                context_window: None,
                metadata: None,
            },
            ProviderModel {
                id: "custom-effort".into(),
                display_name: "custom".into(),
                reasoning_efforts: vec!["low".into(), "high".into()],
                is_default: false,
                context_window: None,
                metadata: None,
            },
        ];

        apply_known_reasoning_efforts("https://api.deepseek.com/anthropic", &mut models[..1]);
        assert_eq!(models[0].reasoning_efforts, vec!["low", "high", "max"]);

        apply_known_reasoning_efforts("https://api.siliconflow.cn/v1", &mut models[1..]);
        assert_eq!(models[1].reasoning_efforts, vec!["high", "max"]);
        assert_eq!(
            models[2].reasoning_efforts,
            vec!["low", "medium", "high", "max"]
        );
        assert!(models[3].reasoning_efforts.is_empty());
        assert_eq!(models[4].reasoning_efforts, vec!["low", "high"]);
    }

    #[test]
    fn candidate_urls_cover_openai_and_anthropic_bases() {
        assert_eq!(
            candidate_model_urls("https://api.deepseek.com/anthropic"),
            vec![
                "https://api.deepseek.com/anthropic/models".to_string(),
                "https://api.deepseek.com/anthropic/v1/models".to_string()
            ]
        );
        assert_eq!(
            candidate_model_urls("http://127.0.0.1:8080/v1"),
            vec!["http://127.0.0.1:8080/v1/models".to_string()]
        );
        assert_eq!(
            candidate_model_urls("https://api.openai.com/v1/models"),
            vec!["https://api.openai.com/v1/models".to_string()]
        );
    }

    #[test]
    fn cached_empty_efforts_are_backfilled_before_the_ui_reads_them() {
        let (_dir, _guard) = isolate_provider_dirs();
        let mut index = crate::providers::types::ProviderIndex::default();
        index.active_id = Some("deepseek".into());
        index.providers.push(saved_provider(
            "deepseek",
            "https://api.deepseek.com/anthropic",
            "deepseek-v4-pro",
        ));
        index.providers.push(saved_provider(
            "siliconflow",
            "https://api.siliconflow.cn/v1",
            "Qwen/Qwen3-32B",
        ));
        crate::providers::store::save_index(&index).expect("save providers");

        save_cached_models(
            "deepseek",
            &[
                catalog_model("deepseek-v4-pro", Vec::new(), true),
                catalog_model("kept", vec!["low".into(), "high".into()], false),
            ],
        )
        .expect("save deepseek cache");
        save_cached_models(
            "siliconflow",
            &[
                catalog_model("Qwen/Qwen3-32B", Vec::new(), true),
                catalog_model("deepseek-ai/DeepSeek-V3", Vec::new(), false),
                catalog_model("Qwen/Qwen30B", Vec::new(), false),
            ],
        )
        .expect("save siliconflow cache");

        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .expect("runtime");
        let deepseek = runtime
            .block_on(models_for_provider("deepseek", false))
            .expect("cached deepseek models");
        assert_eq!(deepseek[0].reasoning_efforts, vec!["low", "high", "max"]);
        assert_eq!(deepseek[1].reasoning_efforts, vec!["low", "high"]);

        let active = cached_models_for_active();
        assert_eq!(active[0].id, "deepseek-v4-pro");
        assert_eq!(active[0].reasoning_efforts, vec!["low", "high", "max"]);

        let siliconflow = runtime
            .block_on(models_for_provider("siliconflow", false))
            .expect("cached siliconflow models");
        assert_eq!(
            siliconflow[0].reasoning_efforts,
            vec!["low", "medium", "high", "max"]
        );
        assert!(siliconflow[1].reasoning_efforts.is_empty());
        assert!(siliconflow[2].reasoning_efforts.is_empty());
    }

    fn isolate_provider_dirs() -> (tempfile::TempDir, std::sync::MutexGuard<'static, ()>) {
        let guard = crate::providers::paths::lock_provider_env();
        let dir = tempfile::TempDir::new().expect("tempdir");
        std::env::set_var("LOCALPRISM_PROVIDERS_DIR", dir.path());
        std::env::set_var(
            "LOCALPRISM_LEGACY_ANTHROPIC_AUTH",
            dir.path().join("missing-legacy.json"),
        );
        (dir, guard)
    }

    fn saved_provider(id: &str, base_url: &str, main: &str) -> SavedProvider {
        SavedProvider {
            id: id.into(),
            name: id.into(),
            api_key: "sk-test".into(),
            base_url: base_url.into(),
            api_format: ApiFormat::Anthropic,
            models: crate::providers::types::ProviderModels {
                main: main.into(),
                haiku: None,
                sonnet: None,
                opus: None,
            },
        }
    }

    fn catalog_model(id: &str, efforts: Vec<String>, is_default: bool) -> ProviderModel {
        ProviderModel {
            id: id.into(),
            display_name: id.into(),
            reasoning_efforts: efforts,
            is_default,
            context_window: None,
            metadata: None,
        }
    }
}
