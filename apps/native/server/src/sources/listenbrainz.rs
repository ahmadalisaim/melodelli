//! ListenBrainz API client for scrobbling listening history.

use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::db::Db;
use crate::error::{Error, Result};
use crate::library::{put_setting, setting};
use crate::youtube::unreachable;

const LISTENBRAINZ_BASE: &str = "https://api.listenbrainz.org/1";
const SETTING_KEY: &str = "listenbrainz_token";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScrobbleRequest {
    pub artist: String,
    pub track: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub duration_ms: Option<u64>,
    #[serde(default)]
    pub listened_at: Option<u64>,
    #[serde(default)]
    pub playing_now: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ListenBrainzConfig {
    pub configured: bool,
    pub user_name: String,
}

pub struct ListenBrainzClient {
    http: Client,
    db: Arc<Db>,
}

impl ListenBrainzClient {
    pub fn new(http: Client, db: Arc<Db>) -> Arc<ListenBrainzClient> {
        Arc::new(ListenBrainzClient { http, db })
    }

    pub fn token(&self) -> Result<Option<String>> {
        self.db.read(|c| {
            let val = setting(c, SETTING_KEY)?;
            Ok(val.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()))
        })
    }

    pub fn save_token(&self, token: &str) -> Result<()> {
        let trimmed = token.trim();
        self.db.write(|c| put_setting(c, SETTING_KEY, trimmed))
    }

    pub async fn status(&self) -> Result<ListenBrainzConfig> {
        let Some(token) = self.token()? else {
            return Ok(ListenBrainzConfig { configured: false, user_name: String::new() });
        };
        let user_name = self.validate_token(&token).await.unwrap_or_default();
        Ok(ListenBrainzConfig { configured: true, user_name })
    }

    pub async fn validate_token(&self, token: &str) -> Result<String> {
        let resp = self
            .http
            .get(format!("{LISTENBRAINZ_BASE}/validate-token"))
            .header("authorization", format!("Token {}", token.trim()))
            .timeout(Duration::from_secs(8))
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::failed(format!("ListenBrainz answered {}", resp.status())));
        }
        let body: Value = resp.json().await.map_err(unreachable)?;
        if !body.get("valid").and_then(Value::as_bool).unwrap_or(false) {
            return Err(Error::failed("Invalid ListenBrainz token"));
        }
        Ok(body.get("user_name").and_then(Value::as_str).unwrap_or("").to_owned())
    }

    pub async fn submit(&self, req: &ScrobbleRequest) -> Result<()> {
        let Some(token) = self.token()? else {
            return Err(Error::failed("ListenBrainz token is not configured"));
        };
        let payload = build_payload(req);
        let resp = self
            .http
            .post(format!("{LISTENBRAINZ_BASE}/submit-listens"))
            .header("authorization", format!("Token {token}"))
            .timeout(Duration::from_secs(8))
            .json(&payload)
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::failed(format!("ListenBrainz answered {}", resp.status())));
        }
        Ok(())
    }
}

fn build_payload(req: &ScrobbleRequest) -> Value {
    let mut track_meta = json!({
        "artist_name": req.artist.trim(),
        "track_name": req.track.trim(),
    });
    if !req.album.trim().is_empty() {
        track_meta["release_name"] = json!(req.album.trim());
    }
    if let Some(ms) = req.duration_ms {
        track_meta["additional_info"] = json!({ "duration_ms": ms });
    }
    if req.playing_now {
        json!({
            "listen_type": "playing_now",
            "payload": [{ "track_metadata": track_meta }],
        })
    } else {
        let ts = req.listened_at.unwrap_or_else(|| {
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()
        });
        json!({
            "listen_type": "single",
            "payload": [{ "listened_at": ts, "track_metadata": track_meta }],
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_single_and_playing_now_payloads() {
        let single = build_payload(&ScrobbleRequest {
            artist: "Daft Punk".into(),
            track: "Veridis Quo".into(),
            album: "Discovery".into(),
            duration_ms: Some(345_000),
            listened_at: Some(1_700_000_000),
            playing_now: false,
        });
        assert_eq!(single["listen_type"], "single");
        assert_eq!(single["payload"][0]["listened_at"], 1_700_000_000);
        assert_eq!(single["payload"][0]["track_metadata"]["release_name"], "Discovery");

        let now = build_payload(&ScrobbleRequest {
            artist: "Daft Punk".into(),
            track: "Veridis Quo".into(),
            album: String::new(),
            duration_ms: None,
            listened_at: None,
            playing_now: true,
        });
        assert_eq!(now["listen_type"], "playing_now");
        assert!(now["payload"][0].get("listened_at").is_none());
    }
}
