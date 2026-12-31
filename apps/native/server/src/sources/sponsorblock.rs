//! SponsorBlock API client for skipping non-music sections, intros, outros, and sponsors.

use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::youtube::unreachable;

const SPONSORBLOCK_BASE: &str = "https://sponsor.ajay.app/api/skipSegments";
const USER_AGENT: &str = "Melodelli/0.3.7 (self-hosted music player)";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct SkipSegment {
    pub start: f64,
    pub end: f64,
    pub category: String,
    #[serde(rename = "actionType", default)]
    pub action_type: String,
    #[serde(default)]
    pub uuid: String,
}

pub async fn fetch_segments(http: &Client, video_id: &str) -> Result<Vec<SkipSegment>> {
    let id = video_id.trim();
    if id.is_empty()
        || id.len() > 32
        || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(Error::bad("video_id"));
    }
    let url = format!("{SPONSORBLOCK_BASE}/{id}");
    let categories = r#"["music_offtopic","intro","outro","sponsor","selfpromo","interaction"]"#;
    let resp = http
        .get(&url)
        .header("user-agent", USER_AGENT)
        .timeout(Duration::from_secs(6))
        .query(&[("categories", categories)])
        .send()
        .await
        .map_err(unreachable)?;
    if resp.status().as_u16() == 404 {
        return Ok(Vec::new());
    }
    if !resp.status().is_success() {
        return Err(Error::failed(format!("SponsorBlock answered {}", resp.status())));
    }
    let body: Value = resp.json().await.map_err(unreachable)?;
    Ok(parse_segments(&body))
}

fn parse_segments(body: &Value) -> Vec<SkipSegment> {
    let Some(arr) = body.as_array() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for item in arr {
        // Format from /api/skipSegments/{id} is an array of video entries with `segments`.
        if let Some(segs) = item.get("segments").and_then(Value::as_array) {
            for seg in segs {
                if let Some(parsed) = parse_one(seg) {
                    out.push(parsed);
                }
            }
        } else if let Some(parsed) = parse_one(item) {
            out.push(parsed);
        }
    }
    out
}

fn parse_one(seg: &Value) -> Option<SkipSegment> {
    let span = seg.get("segment")?.as_array()?;
    let start = span.first()?.as_f64()?;
    let end = span.get(1)?.as_f64()?;
    if !start.is_finite() || !end.is_finite() || end <= start {
        return None;
    }
    let category = seg.get("category").and_then(Value::as_str).unwrap_or("music_offtopic");
    let action_type = seg.get("actionType").and_then(Value::as_str).unwrap_or("skip");
    let uuid = seg.get("UUID").and_then(Value::as_str).unwrap_or("");
    Some(SkipSegment {
        start,
        end,
        category: category.to_owned(),
        action_type: action_type.to_owned(),
        uuid: uuid.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_sponsorblock_segments() {
        let raw = json!([
            {
                "videoID": "dQw4w9WgXcQ",
                "segments": [
                    { "segment": [0.0, 12.5], "category": "intro", "actionType": "skip", "UUID": "u1" },
                    { "segment": [180.0, 195.2], "category": "music_offtopic", "UUID": "u2" },
                    { "segment": [10.0, 5.0], "category": "invalid" }
                ]
            }
        ]);
        let segs = parse_segments(&raw);
        assert_eq!(segs.len(), 2);
        assert_eq!(segs[0].category, "intro");
        assert_eq!(segs[0].end, 12.5);
        assert_eq!(segs[1].category, "music_offtopic");
        assert_eq!(segs[1].action_type, "skip");
    }
}
