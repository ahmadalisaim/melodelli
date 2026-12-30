//! Internet Archive lossless concerts (`etree` collection: 24-bit FLAC, 16-bit FLAC, MP3).
//! Mirrors 1-wave's `Concerts` object in `Sources.kt`.

use std::sync::Arc;
use std::time::Duration;

use reqwest::Client;
use serde_json::Value;

use crate::db::Db;
use crate::error::{Error, Result};
use crate::sources::save_source_url;
use crate::types::{ConcertDetail, ConcertSummary, ConcertTrack, Named, Track, TrackId, TrackKind};
use crate::youtube::unreachable;

const ARCHIVE_BASE: &str = "https://archive.org";

pub struct ConcertsSource {
    http: Client,
    db: Arc<Db>,
    base: String,
}

impl ConcertsSource {
    pub fn new(http: Client, db: Arc<Db>) -> Arc<ConcertsSource> {
        Arc::new(ConcertsSource { http, db, base: ARCHIVE_BASE.to_owned() })
    }

    #[cfg(test)]
    pub fn at(http: Client, db: Arc<Db>, base: &str) -> Arc<ConcertsSource> {
        Arc::new(ConcertsSource { http, db, base: base.to_owned() })
    }

    /// Browse curated lossless concert shelves (`loved`, `fresh`, `classics`, `rated`) or search.
    pub async fn browse(
        &self,
        shelf: &str,
        query: Option<&str>,
        page: u32,
    ) -> Result<Vec<ConcertSummary>> {
        let mut q = "collection:etree AND (format:\"24bit Flac\" OR format:\"Flac\")".to_owned();
        if let Some(text) = query.map(str::trim).filter(|s| !s.is_empty()) {
            let clean: String =
                text.chars().filter(|c| c.is_alphanumeric() || *c == ' ' || *c == '-').collect();
            if !clean.trim().is_empty() {
                q.push_str(&format!(" AND ({})", clean.trim()));
            }
        }
        let sort = match shelf {
            "fresh" => "publicdate desc",
            "classics" => "year asc",
            "rated" => "avg_rating desc",
            _ => "downloads desc",
        };
        let page = page.max(1);
        let url = format!("{}/advancedsearch.php", self.base);
        let resp = self
            .http
            .get(&url)
            .timeout(Duration::from_secs(15))
            .query(&[
                ("q", q.as_str()),
                ("fl[]", "identifier"),
                ("fl[]", "title"),
                ("fl[]", "creator"),
                ("fl[]", "date"),
                ("fl[]", "venue"),
                ("fl[]", "downloads"),
                ("sort[]", sort),
                ("rows", "24"),
                ("page", &page.to_string()),
                ("output", "json"),
            ])
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::failed(format!("Internet Archive answered {}", resp.status())));
        }
        let body: Value = resp.json().await.map_err(unreachable)?;
        let docs = body
            .pointer("/response/docs")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        Ok(docs
            .iter()
            .filter_map(|doc| {
                let id = doc["identifier"].as_str()?;
                Some(ConcertSummary {
                    id: id.to_owned(),
                    title: str_field(doc, "title").unwrap_or_else(|| id.to_owned()),
                    creator: str_field(doc, "creator").unwrap_or_default(),
                    date: str_field(doc, "date").unwrap_or_default(),
                    venue: str_field(doc, "venue").unwrap_or_default(),
                    artwork_url: format!("{}/services/img/{id}", self.base),
                    downloads: doc["downloads"].as_i64().unwrap_or(0),
                })
            })
            .collect())
    }

    /// Fetch full concert metadata and playable lossless tracks, saving direct URLs in `source_urls`.
    pub async fn detail(&self, identifier: &str) -> Result<ConcertDetail> {
        if identifier.is_empty()
            || !identifier
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
        {
            return Err(Error::bad("concert id"));
        }
        let url = format!("{}/metadata/{identifier}", self.base);
        let resp = self
            .http
            .get(&url)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::failed(format!("Internet Archive answered {}", resp.status())));
        }
        let body: Value = resp.json().await.map_err(unreachable)?;
        let meta = &body["metadata"];
        let creator = str_field(meta, "creator").unwrap_or_default();
        let summary = ConcertSummary {
            id: identifier.to_owned(),
            title: str_field(meta, "title").unwrap_or_else(|| identifier.to_owned()),
            creator: creator.clone(),
            date: str_field(meta, "date").unwrap_or_default(),
            venue: str_field(meta, "venue").unwrap_or_default(),
            artwork_url: format!("{}/services/img/{identifier}", self.base),
            downloads: meta["downloads"].as_i64().unwrap_or(0),
        };
        let description = str_field(meta, "description").unwrap_or_default();

        let files = body["files"].as_array().map_or(&[][..], Vec::as_slice);
        let ranked = pick_best_format(files);
        let mut tracks = Vec::new();
        for (idx, file) in ranked.into_iter().enumerate() {
            let name = file["name"].as_str().unwrap_or_default();
            if name.is_empty() {
                continue;
            }
            let format = file["format"].as_str().unwrap_or("Flac");
            let title = file["title"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .map(str::to_owned)
                .unwrap_or_else(|| clean_filename(name));
            let duration_ms = parse_length_ms(file.get("length"));
            let size = file["size"]
                .as_str()
                .and_then(|s| s.parse::<i64>().ok())
                .or_else(|| file["size"].as_i64())
                .unwrap_or(0);
            let encoded = percent_encoding::utf8_percent_encode(
                name,
                percent_encoding::NON_ALPHANUMERIC,
            )
            .to_string()
            .replace("%2F", "/")
            .replace("%2E", ".")
            .replace("%2D", "-")
            .replace("%5F", "_");
            let stream_url = format!("{}/download/{identifier}/{encoded}", self.base);
            let track_id = TrackId::archive(&format!("{identifier}/{idx}"));
            let mime = if format.to_ascii_lowercase().contains("flac") {
                "audio/flac"
            } else {
                "audio/mpeg"
            };
            let _ = save_source_url(&self.db, track_id.as_str(), &stream_url, mime, format);
            tracks.push(ConcertTrack {
                track: Track {
                    id: track_id,
                    title,
                    artists: if creator.is_empty() {
                        Vec::new()
                    } else {
                        vec![Named { id: String::new(), name: creator.clone() }]
                    },
                    album: Some(Named {
                        id: identifier.to_owned(),
                        name: summary.title.clone(),
                    }),
                    duration_ms,
                    artwork_url: summary.artwork_url.clone(),
                    kind: TrackKind::Archive,
                },
                format: format.to_owned(),
                size,
            });
        }

        Ok(ConcertDetail { summary, description, tracks })
    }
}

/// Prefer 24bit Flac -> Flac -> VBR MP3 -> MP3, matching 1-wave.
fn pick_best_format(files: &[Value]) -> Vec<&Value> {
    let pick = |target: &[&str]| -> Vec<&Value> {
        let mut list: Vec<&Value> = files
            .iter()
            .filter(|f| {
                let fmt = f["format"].as_str().unwrap_or_default();
                target.iter().any(|t| fmt.eq_ignore_ascii_case(t))
            })
            .collect();
        list.sort_by_key(|f| {
            f["track"]
                .as_str()
                .and_then(|s| s.split('/').next())
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or(9999)
        });
        list
    };
    for group in [&["24bit Flac"][..], &["Flac"][..], &["VBR MP3", "MP3"][..]] {
        let found = pick(group);
        if !found.is_empty() {
            return found;
        }
    }
    Vec::new()
}

fn str_field(v: &Value, key: &str) -> Option<String> {
    match v.get(key)? {
        Value::String(s) => Some(s.clone()),
        Value::Array(arr) => arr.first().and_then(Value::as_str).map(str::to_owned),
        _ => None,
    }
}

fn clean_filename(name: &str) -> String {
    let base = name.rsplit('/').next().unwrap_or(name);
    base.rsplit_once('.').map_or(base, |(stem, _)| stem).replace('_', " ")
}

fn parse_length_ms(v: Option<&Value>) -> i64 {
    let Some(v) = v else { return 0 };
    if let Some(s) = v.as_str() {
        if let Ok(secs) = s.parse::<f64>() {
            return (secs * 1000.0).round() as i64;
        }
        let parts: Vec<f64> = s.split(':').filter_map(|p| p.parse().ok()).collect();
        if parts.len() == 2 {
            return ((parts[0] * 60.0 + parts[1]) * 1000.0).round() as i64;
        }
    }
    v.as_f64().map_or(0, |secs| (secs * 1000.0).round() as i64)
}
