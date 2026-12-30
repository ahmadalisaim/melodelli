//! Personal music server client (Subsonic / OpenSubsonic / Navidrome / Gonic / Ampache).
//! Mirrors 1-wave's `Server` class in `Sources.kt` using MD5 salted token authentication
//! (`v=1.16.1&c=looptone&f=json`).

use std::sync::Arc;
use std::time::Duration;

use reqwest::Client;
use serde_json::Value;
use uuid::Uuid;

use crate::db::Db;
use crate::error::{Error, Result};
use crate::library::{put_setting, setting};
use crate::sources::save_source_url;
use crate::types::{
    ArtistSummary, Named, SubsonicAlbum, SubsonicAlbumDetail, SubsonicConfig, SubsonicSearch,
    Track, TrackId, TrackKind,
};
use crate::youtube::unreachable;

const CONFIG_KEY: &str = "subsonic_server";

pub struct SubsonicSource {
    http: Client,
    db: Arc<Db>,
}

impl SubsonicSource {
    pub fn new(http: Client, db: Arc<Db>) -> Arc<SubsonicSource> {
        Arc::new(SubsonicSource { http, db })
    }

    pub fn load_config(&self) -> Result<Option<SubsonicConfig>> {
        let raw = self.db.read(|c| setting(c, CONFIG_KEY))?;
        let Some(raw) = raw else { return Ok(None) };
        let cfg: SubsonicConfig = serde_json::from_str(&raw)?;
        Ok(Some(cfg))
    }

    /// Return config with password redacted (`has_password` indicates one is saved).
    pub fn public_config(&self) -> Result<SubsonicConfig> {
        let Some(cfg) = self.load_config()? else {
            return Ok(SubsonicConfig::default());
        };
        let has_password = cfg.password.as_ref().is_some_and(|p| !p.is_empty());
        Ok(SubsonicConfig {
            url: cfg.url,
            username: cfg.username,
            password: None,
            has_password,
        })
    }

    pub fn save_config(&self, incoming: SubsonicConfig) -> Result<SubsonicConfig> {
        let url = incoming.url.trim().trim_end_matches('/').to_owned();
        if !url.is_empty() && !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(Error::bad("server url"));
        }
        let existing = self.load_config()?;
        let password = match incoming.password {
            Some(p) if !p.is_empty() => Some(p),
            _ => existing.and_then(|e| e.password),
        };
        let has_password = password.as_ref().is_some_and(|p| !p.is_empty());
        let saved = SubsonicConfig {
            url: url.clone(),
            username: incoming.username.trim().to_owned(),
            password,
            has_password,
        };
        let json = serde_json::to_string(&saved)?;
        self.db.write(|c| put_setting(c, CONFIG_KEY, &json))?;
        Ok(SubsonicConfig {
            url,
            username: saved.username,
            password: None,
            has_password,
        })
    }

    pub fn clear_config(&self) -> Result<()> {
        self.db.write(|c| {
            c.prepare_cached("DELETE FROM settings WHERE key = ?1")?.execute([CONFIG_KEY])?;
            Ok(())
        })
    }

    fn auth_params(cfg: &SubsonicConfig) -> Vec<(String, String)> {
        let salt = Uuid::new_v4().simple().to_string()[..12].to_owned();
        let password = cfg.password.as_deref().unwrap_or_default();
        let token = md5_hex(format!("{password}{salt}").as_bytes());
        vec![
            ("u".into(), cfg.username.clone()),
            ("t".into(), token),
            ("s".into(), salt),
            ("v".into(), "1.16.1".into()),
            ("c".into(), "looptone".into()),
            ("f".into(), "json".into()),
        ]
    }

    fn build_url(&self, endpoint: &str, extra: &[(&str, &str)]) -> Result<String> {
        let cfg = self
            .load_config()?
            .filter(|c| !c.url.is_empty() && !c.username.is_empty())
            .ok_or_else(|| Error::missing("Personal server is not configured"))?;
        let mut parsed = reqwest::Url::parse(&format!("{}/rest/{endpoint}", cfg.url))
            .map_err(|_| Error::bad("server url"))?;
        {
            let mut pairs = parsed.query_pairs_mut();
            for (k, v) in Self::auth_params(&cfg) {
                pairs.append_pair(&k, &v);
            }
            for (k, v) in extra {
                pairs.append_pair(k, v);
            }
        }
        Ok(parsed.to_string())
    }

    async fn call(&self, endpoint: &str, extra: &[(&str, &str)]) -> Result<Value> {
        let url = self.build_url(endpoint, extra)?;
        let resp = self
            .http
            .get(url)
            .timeout(Duration::from_secs(12))
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::failed(format!("Personal server answered {}", resp.status())));
        }
        let body: Value = resp.json().await.map_err(unreachable)?;
        let root = &body["subsonic-response"];
        if root["status"] != "ok" {
            let msg = root
                .pointer("/error/message")
                .and_then(Value::as_str)
                .unwrap_or("Unknown server error");
            return Err(Error::failed(format!("Server: {msg}")));
        }
        Ok(root.clone())
    }

    pub async fn ping(&self) -> Result<bool> {
        let root = self.call("ping.view", &[]).await?;
        Ok(root["status"] == "ok")
    }

    pub async fn stream_url(&self, song_id: &str) -> Result<String> {
        self.build_url("stream.view", &[("id", song_id), ("format", "raw")])
    }

    pub fn cover_proxy_url(cover_id: &str) -> String {
        if cover_id.is_empty() {
            String::new()
        } else {
            format!("/api/server/cover/{}", percent_encoding::utf8_percent_encode(cover_id, percent_encoding::NON_ALPHANUMERIC))
        }
    }

    pub async fn cover(&self, cover_id: &str, size: u32) -> Result<(Vec<u8>, String)> {
        let size_s = size.clamp(120, 1200).to_string();
        let url = self.build_url("getCoverArt.view", &[("id", cover_id), ("size", &size_s)])?;
        let resp = self
            .http
            .get(url)
            .timeout(Duration::from_secs(12))
            .send()
            .await
            .map_err(unreachable)?;
        if !resp.status().is_success() {
            return Err(Error::missing("Cover not found"));
        }
        let mime = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("image/jpeg")
            .to_owned();
        let bytes = resp.bytes().await.map_err(unreachable)?.to_vec();
        Ok((bytes, mime))
    }

    pub async fn album_list(
        &self,
        kind: &str,
        size: u32,
        offset: u32,
    ) -> Result<Vec<SubsonicAlbum>> {
        let kind = match kind {
            "newest" | "recent" | "frequent" | "random" | "alphabeticalByName" => kind,
            _ => "newest",
        };
        let size_s = size.clamp(1, 100).to_string();
        let off_s = offset.to_string();
        let root = self
            .call("getAlbumList2.view", &[("type", kind), ("size", &size_s), ("offset", &off_s)])
            .await?;
        let albums = root
            .pointer("/albumList2/album")
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice);
        Ok(albums.iter().filter_map(parse_album).collect())
    }

    pub async fn album(&self, id: &str) -> Result<SubsonicAlbumDetail> {
        let root = self.call("getAlbum.view", &[("id", id)]).await?;
        let node = &root["album"];
        let album = parse_album(node).ok_or_else(|| Error::missing("Album not found"))?;
        let songs = node["song"].as_array().map_or(&[][..], Vec::as_slice);
        let tracks = songs.iter().filter_map(|s| self.parse_song(s)).collect();
        Ok(SubsonicAlbumDetail { album, tracks })
    }

    pub async fn search(&self, query: &str) -> Result<SubsonicSearch> {
        let root = self.call("search3.view", &[("query", query)]).await?;
        let res = &root["searchResult3"];
        let songs = res["song"]
            .as_array()
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .filter_map(|s| self.parse_song(s))
            .collect();
        let albums = res["album"]
            .as_array()
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .filter_map(parse_album)
            .collect();
        let artists = res["artist"]
            .as_array()
            .map_or(&[][..], Vec::as_slice)
            .iter()
            .filter_map(|a| {
                Some(ArtistSummary {
                    id: a["id"].as_str()?.to_owned(),
                    name: a["name"].as_str().unwrap_or_default().to_owned(),
                    artwork_url: a["coverArt"].as_str().map(Self::cover_proxy_url).unwrap_or_default(),
                })
            })
            .collect();
        Ok(SubsonicSearch { songs, albums, artists })
    }

    /// OpenSubsonic `getLyricsBySongId.view` (synced/plain) with legacy `getLyrics.view` fallback.
    pub async fn lyrics(&self, song_id: &str, artist: &str, title: &str) -> Option<(bool, String)> {
        if let Ok(root) = self.call("getLyricsBySongId.view", &[("id", song_id)]).await {
            if let Some(list) = root.pointer("/lyricsList/structuredLyrics").and_then(Value::as_array) {
                if let Some(entry) = list.first() {
                    let synced = entry["synced"] == true;
                    if let Some(lines) = entry["line"].as_array() {
                        if synced {
                            let lrc: Vec<String> = lines
                                .iter()
                                .filter_map(|l| {
                                    let start = l["start"].as_i64()?;
                                    let text = l["value"].as_str().unwrap_or_default();
                                    let mins = start / 60_000;
                                    let secs = (start % 60_000) / 1000;
                                    let ms = (start % 1000) / 10;
                                    Some(format!("[{mins:02}:{secs:02}.{ms:02}]{text}"))
                                })
                                .collect();
                            if !lrc.is_empty() {
                                return Some((true, lrc.join("\n")));
                            }
                        } else {
                            let plain: Vec<&str> = lines
                                .iter()
                                .filter_map(|l| l["value"].as_str())
                                .collect();
                            if !plain.is_empty() {
                                return Some((false, plain.join("\n")));
                            }
                        }
                    }
                }
            }
        }
        if !artist.is_empty() && !title.is_empty() {
            if let Ok(root) =
                self.call("getLyrics.view", &[("artist", artist), ("title", title)]).await
            {
                if let Some(val) = root.pointer("/lyrics/value").and_then(Value::as_str) {
                    if !val.trim().is_empty() {
                        return Some((false, val.trim().to_owned()));
                    }
                }
            }
        }
        None
    }

    fn parse_song(&self, s: &Value) -> Option<Track> {
        let raw_id = s["id"].as_str()?;
        let track_id = TrackId::server(raw_id);
        let mime = s["contentType"].as_str().unwrap_or("audio/mpeg");
        let _ = save_source_url(&self.db, track_id.as_str(), raw_id, mime, "subsonic");
        let artist_name = s["artist"].as_str().unwrap_or_default();
        let artist_id = s["artistId"].as_str().unwrap_or_default();
        let album_id = s["albumId"].as_str().unwrap_or_default();
        let album_name = s["album"].as_str().unwrap_or_default();
        let artwork_url = s["coverArt"].as_str().map(Self::cover_proxy_url).unwrap_or_default();
        Some(Track {
            id: track_id,
            title: s["title"].as_str().unwrap_or_default().to_owned(),
            artists: if artist_name.is_empty() {
                Vec::new()
            } else {
                vec![Named { id: artist_id.to_owned(), name: artist_name.to_owned() }]
            },
            album: if album_id.is_empty() {
                None
            } else {
                Some(Named { id: album_id.to_owned(), name: album_name.to_owned() })
            },
            duration_ms: s["duration"].as_i64().unwrap_or(0) * 1000,
            artwork_url,
            kind: TrackKind::Server,
        })
    }
}

fn parse_album(a: &Value) -> Option<SubsonicAlbum> {
    let id = a["id"].as_str()?;
    Some(SubsonicAlbum {
        id: id.to_owned(),
        name: a["name"].as_str().or_else(|| a["title"].as_str()).unwrap_or_default().to_owned(),
        artist: a["artist"].as_str().unwrap_or_default().to_owned(),
        year: a["year"].as_i64(),
        song_count: a["songCount"].as_i64().unwrap_or(0),
        duration_ms: a["duration"].as_i64().unwrap_or(0) * 1000,
        artwork_url: a["coverArt"].as_str().map(SubsonicSource::cover_proxy_url).unwrap_or_default(),
    })
}

/// Zero-dependency RFC 1321 MD5 implementation (used solely for Subsonic API salted token auth).
pub fn md5_hex(input: &[u8]) -> String {
    const S: [u32; 64] = [
        7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5,
        9, 14, 20, 5, 9, 14, 20, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10,
        15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    const K: [u32; 64] = [
        0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613,
        0xfd469501, 0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193,
        0xa679438e, 0x49b40821, 0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d,
        0x02441453, 0xd8a1e681, 0xe7d3fbc8, 0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed,
        0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a, 0xfffa3942, 0x8771f681, 0x6d9d6122,
        0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70, 0x289b7ec6, 0xeaa127fa,
        0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665, 0xf4292244,
        0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
        0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb,
        0xeb86d391,
    ];
    let mut msg = input.to_vec();
    let bit_len = (input.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bit_len.to_le_bytes());

    let (mut a0, mut b0, mut c0, mut d0): (u32, u32, u32, u32) =
        (0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476);

    for chunk in msg.chunks_exact(64) {
        let mut m = [0u32; 16];
        for i in 0..16 {
            m[i] = u32::from_le_bytes(chunk[i * 4..i * 4 + 4].try_into().unwrap());
        }
        let (mut a, mut b, mut c, mut d) = (a0, b0, c0, d0);
        for i in 0..64 {
            let (f, g) = match i {
                0..=15 => ((b & c) | ((!b) & d), i),
                16..=31 => ((d & b) | ((!d) & c), (5 * i + 1) % 16),
                32..=47 => (b ^ c ^ d, (3 * i + 5) % 16),
                _ => (c ^ (b | (!d)), (7 * i) % 16),
            };
            let f = f.wrapping_add(a).wrapping_add(K[i]).wrapping_add(m[g]);
            a = d;
            d = c;
            c = b;
            b = b.wrapping_add(f.rotate_left(S[i]));
        }
        a0 = a0.wrapping_add(a);
        b0 = b0.wrapping_add(b);
        c0 = c0.wrapping_add(c);
        d0 = d0.wrapping_add(d);
    }

    let mut out = String::with_capacity(32);
    for w in [a0, b0, c0, d0] {
        for byte in w.to_le_bytes() {
            out.push_str(&format!("{byte:02x}"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn md5_matches_rfc_1321_vectors() {
        assert_eq!(md5_hex(b""), "d41d8cd98f00b204e9800998ecf8427e");
        assert_eq!(md5_hex(b"abc"), "900150983cd24fb0d6963f7d28e17f72");
        assert_eq!(md5_hex(b"sesamec19b2d"), "26719a1196d2a940705a59634eb18eab");
    }
}
