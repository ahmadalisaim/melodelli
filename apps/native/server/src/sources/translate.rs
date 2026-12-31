//! Lyrics translation using the public Google Translate endpoint.

use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::youtube::unreachable;

const TRANSLATE_URL: &str = "https://translate.googleapis.com/translate_a/single";
const USER_AGENT: &str = "Melodelli/0.3.7 (self-hosted music player)";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranslateRequest {
    pub text: String,
    #[serde(default = "default_target")]
    pub target: String,
    #[serde(default = "default_source")]
    pub source: String,
}

fn default_target() -> String {
    "en".to_owned()
}

fn default_source() -> String {
    "auto".to_owned()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TranslateResponse {
    pub translated: String,
    pub detected_language: String,
}

pub async fn translate(http: &Client, req: &TranslateRequest) -> Result<TranslateResponse> {
    if req.text.trim().is_empty() {
        return Err(Error::bad("text"));
    }
    let target = req.target.trim();
    if target.is_empty() || target.len() > 16 {
        return Err(Error::bad("target"));
    }
    let source = if req.source.trim().is_empty() { "auto" } else { req.source.trim() };
    let resp = http
        .get(TRANSLATE_URL)
        .header("user-agent", USER_AGENT)
        .timeout(Duration::from_secs(10))
        .query(&[
            ("client", "gtx"),
            ("sl", source),
            ("tl", target),
            ("dt", "t"),
            ("q", req.text.as_str()),
        ])
        .send()
        .await
        .map_err(unreachable)?;
    if !resp.status().is_success() {
        return Err(Error::failed(format!("Translate answered {}", resp.status())));
    }
    let body: Value = resp.json().await.map_err(unreachable)?;
    Ok(parse_response(&body))
}

fn parse_response(body: &Value) -> TranslateResponse {
    let mut out = String::new();
    if let Some(chunks) = body.get(0).and_then(Value::as_array) {
        for chunk in chunks {
            if let Some(piece) = chunk.get(0).and_then(Value::as_str) {
                out.push_str(piece);
            }
        }
    }
    let detected = body.get(2).and_then(Value::as_str).unwrap_or("").to_owned();
    TranslateResponse { translated: out, detected_language: detected }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn joins_translated_chunks_and_reads_language() {
        let raw = json!([
            [["Hello ", "Bonjour ", null, null, 1], ["world", "le monde", null, null, 1]],
            null,
            "fr"
        ]);
        let res = parse_response(&raw);
        assert_eq!(res.translated, "Hello world");
        assert_eq!(res.detected_language, "fr");
    }
}
