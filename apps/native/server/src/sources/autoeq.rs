//! AutoEq headphone parametric EQ database (8,800+ measured headphone profiles).
//! Mirrors 1-wave's `AutoEq` object in `Sources.kt`.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use percent_encoding::percent_decode_str;
use reqwest::Client;

use crate::error::{Error, Result};
use crate::jobs::lock;
use crate::types::{AutoEqCurve, AutoEqHeadphone, ParametricBand};
use crate::youtube::unreachable;

const AUTOEQ_BASE: &str = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results";

pub struct AutoEqSource {
    http: Client,
    cache_file: PathBuf,
    index: Mutex<Option<Vec<AutoEqHeadphone>>>,
}

impl AutoEqSource {
    pub fn new(http: Client, data_dir: &Path) -> Arc<AutoEqSource> {
        Arc::new(AutoEqSource {
            http,
            cache_file: data_dir.join("cache").join("autoeq_index.md"),
            index: Mutex::default(),
        })
    }

    async fn load_index(&self) -> Result<Vec<AutoEqHeadphone>> {
        if let Some(cached) = lock(&self.index).clone() {
            return Ok(cached);
        }
        let text = if self.cache_file.is_file() {
            tokio::fs::read_to_string(&self.cache_file).await.ok()
        } else {
            None
        };
        let md = match text {
            Some(t) if !t.is_empty() => t,
            _ => {
                let url = format!("{AUTOEQ_BASE}/INDEX.md");
                let resp = self
                    .http
                    .get(url)
                    .timeout(Duration::from_secs(20))
                    .send()
                    .await
                    .map_err(unreachable)?;
                if !resp.status().is_success() {
                    return Err(Error::failed(format!("AutoEq answered {}", resp.status())));
                }
                let body = resp.text().await.map_err(unreachable)?;
                if let Some(parent) = self.cache_file.parent() {
                    let _ = tokio::fs::create_dir_all(parent).await;
                }
                let _ = tokio::fs::write(&self.cache_file, &body).await;
                body
            }
        };
        let parsed = parse_index(&md);
        *lock(&self.index) = Some(parsed.clone());
        Ok(parsed)
    }

    pub async fn search(&self, query: &str) -> Result<Vec<AutoEqHeadphone>> {
        let index = self.load_index().await?;
        let terms: Vec<String> =
            query.to_lowercase().split_whitespace().map(str::to_owned).collect();
        if terms.is_empty() {
            return Ok(index.into_iter().take(40).collect());
        }
        Ok(index
            .into_iter()
            .filter(|h| {
                let hay = format!("{} {}", h.name, h.source).to_lowercase();
                terms.iter().all(|t| hay.contains(t))
            })
            .take(50)
            .collect())
    }

    /// Fetch and parse `<path>/<name> ParametricEQ.txt` from AutoEq.
    pub async fn curve(&self, path: &str, name: &str) -> Result<AutoEqCurve> {
        let clean_path = path.trim_matches('/').trim_start_matches("./");
        if clean_path.is_empty() || clean_path.contains("..") || name.contains("..") {
            return Err(Error::bad("autoeq path"));
        }
        let encoded_path = encode_segments(clean_path);
        let encoded_name = encode_segments(&format!("{name} ParametricEQ.txt"));
        let url = format!("{AUTOEQ_BASE}/{encoded_path}/{encoded_name}");
        let resp = self
            .http
            .get(url)
            .timeout(Duration::from_secs(15))
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::missing("Headphone EQ profile not found"));
        }
        let txt = resp.text().await.map_err(unreachable)?;
        Ok(parse_parametric_eq(name, &txt))
    }
}

fn encode_segments(s: &str) -> String {
    s.split('/')
        .map(|seg| {
            percent_encoding::utf8_percent_encode(seg, percent_encoding::NON_ALPHANUMERIC)
                .to_string()
                .replace("%2D", "-")
                .replace("%5F", "_")
                .replace("%2E", ".")
        })
        .collect::<Vec<_>>()
        .join("/")
}

/// Parse AutoEq `INDEX.md` lines like: `- [Sony WH-1000XM4](./oratory1990/over-ear/Sony%20WH-1000XM4) by oratory1990`
pub fn parse_index(md: &str) -> Vec<AutoEqHeadphone> {
    let mut out = Vec::new();
    for line in md.lines() {
        let Some(rest) = line.trim().strip_prefix("- [") else {
            continue;
        };
        let Some((name, after_name)) = rest.split_once("](") else {
            continue;
        };
        let Some((raw_path, tail)) = after_name.split_once(')') else {
            continue;
        };
        let source = tail
            .trim()
            .strip_prefix("by ")
            .unwrap_or_default()
            .trim()
            .to_owned();
        let path = percent_decode_str(raw_path.trim_start_matches("./"))
            .decode_utf8_lossy()
            .into_owned();
        out.push(AutoEqHeadphone { name: name.trim().to_owned(), source, path });
    }
    out
}

/// Parse Equalizer APO / AutoEq `ParametricEQ.txt` into structured filter bands.
pub fn parse_parametric_eq(name: &str, text: &str) -> AutoEqCurve {
    let mut preamp_db = 0.0;
    let mut bands = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if let Some(rest) = line.strip_prefix("Preamp:") {
            preamp_db = rest
                .trim()
                .trim_end_matches("dB")
                .trim()
                .parse::<f64>()
                .unwrap_or(0.0);
            continue;
        }
        if !line.starts_with("Filter") || !line.contains(" ON ") {
            continue;
        }
        let tokens: Vec<&str> = line.split_whitespace().collect();
        let Some(on_pos) = tokens.iter().position(|t| *t == "ON") else {
            continue;
        };
        let kind_code = tokens.get(on_pos + 1).copied().unwrap_or_default();
        let kind = match kind_code {
            "PK" | "PEQ" => "peaking",
            "LS" | "LSC" => "lowshelf",
            "HS" | "HSC" => "highshelf",
            "LP" | "LPQ" => "lowpass",
            "HP" | "HPQ" => "highpass",
            _ => continue,
        };
        let num_after = |key: &str| -> Option<f64> {
            let idx = tokens.iter().position(|t| *t == key)?;
            tokens.get(idx + 1)?.parse::<f64>().ok()
        };
        let Some(freq) = num_after("Fc") else { continue };
        let gain = num_after("Gain").unwrap_or(0.0);
        let q = num_after("Q").unwrap_or(0.707);
        bands.push(ParametricBand {
            kind: kind.to_owned(),
            freq,
            gain,
            q,
        });
    }
    AutoEqCurve { name: name.to_owned(), preamp_db, bands }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_autoeq_index_and_parametric_txt() {
        let md = "- [Mock Cans](./oratory1990/over-ear/Mock%20Cans) by oratory1990\n";
        let list = parse_index(md);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Mock Cans");
        assert_eq!(list[0].path, "oratory1990/over-ear/Mock Cans");
        assert_eq!(list[0].source, "oratory1990");

        let txt = "\
Preamp: -4.2 dB
Filter 1: ON LSC Fc 105 Hz Gain 5.5 dB Q 0.70
Filter 2: ON PK Fc 2000 Hz Gain -2.3 dB Q 1.41
Filter 3: ON HSC Fc 10000 Hz Gain 1.5 dB Q 0.70
";
        let curve = parse_parametric_eq("Mock Cans", txt);
        assert_eq!(curve.preamp_db, -4.2);
        assert_eq!(curve.bands.len(), 3);
        assert_eq!(curve.bands[0].kind, "lowshelf");
        assert_eq!(curve.bands[1].freq, 2000.0);
        assert_eq!(curve.bands[2].gain, 1.5);
    }
}
