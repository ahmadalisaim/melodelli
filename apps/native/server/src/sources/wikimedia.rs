//! Wikimedia Commons API client for artist images and attribution.

use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::youtube::unreachable;

const WIKIMEDIA_API: &str = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT: &str = "Melodelli/0.3.7 (self-hosted music player)";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct WikimediaImage {
    pub title: String,
    pub url: String,
    pub thumb_url: String,
    pub page_url: String,
    pub width: u64,
    pub height: u64,
}

pub async fn search_artist_image(http: &Client, artist: &str) -> Result<Option<WikimediaImage>> {
    let q = artist.trim();
    if q.is_empty() {
        return Err(Error::bad("artist"));
    }
    let resp = http
        .get(WIKIMEDIA_API)
        .header("user-agent", USER_AGENT)
        .timeout(Duration::from_secs(8))
        .query(&[
            ("action", "query"),
            ("generator", "search"),
            ("gsrsearch", &format!("{q} filetype:bitmap")),
            ("gsrnamespace", "6"),
            ("gsrlimit", "5"),
            ("prop", "imageinfo"),
            ("iiprop", "url|size"),
            ("iiurlwidth", "800"),
            ("format", "json"),
        ])
        .send()
        .await
        .map_err(unreachable)?;
    if !resp.status().is_success() {
        return Err(Error::failed(format!("Wikimedia answered {}", resp.status())));
    }
    let body: Value = resp.json().await.map_err(unreachable)?;
    Ok(parse_first_image(&body))
}

fn parse_first_image(body: &Value) -> Option<WikimediaImage> {
    let pages = body.get("query")?.get("pages")?.as_object()?;
    for page in pages.values() {
        let info = page.get("imageinfo")?.as_array()?.first()?;
        let url = info.get("url").and_then(Value::as_str)?;
        if !url.starts_with("https://") {
            continue;
        }
        let title = page.get("title").and_then(Value::as_str).unwrap_or("").to_owned();
        let thumb_url = info.get("thumburl").and_then(Value::as_str).unwrap_or(url).to_owned();
        let page_url = info.get("descriptionurl").and_then(Value::as_str).unwrap_or(url).to_owned();
        let width = info.get("width").and_then(Value::as_u64).unwrap_or(0);
        let height = info.get("height").and_then(Value::as_u64).unwrap_or(0);
        return Some(WikimediaImage {
            title,
            url: url.to_owned(),
            thumb_url,
            page_url,
            width,
            height,
        });
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_wikimedia_image_info() {
        let raw = json!({
            "query": {
                "pages": {
                    "123": {
                        "title": "File:Artist.jpg",
                        "imageinfo": [{
                            "url": "https://upload.wikimedia.org/artist.jpg",
                            "thumburl": "https://upload.wikimedia.org/artist-800.jpg",
                            "descriptionurl": "https://commons.wikimedia.org/wiki/File:Artist.jpg",
                            "width": 1600,
                            "height": 1200
                        }]
                    }
                }
            }
        });
        let img = parse_first_image(&raw).unwrap();
        assert_eq!(img.title, "File:Artist.jpg");
        assert_eq!(img.thumb_url, "https://upload.wikimedia.org/artist-800.jpg");
        assert_eq!(img.width, 1600);
    }
}
