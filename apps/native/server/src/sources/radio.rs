//! Radio Browser API client with 4-host failover and saved favorite stations.

use std::sync::Arc;
use std::time::Duration;

use reqwest::Client;
use rusqlite::params;
use serde::Deserialize;

use crate::db::{now_ms, Db};
use crate::error::{Error, Result};
use crate::library::all;
use crate::sources::save_source_url;
use crate::types::{RadioQuery, RadioStation};
use crate::youtube::unreachable;

const DISCOVERY_URL: &str = "https://all.api.radio-browser.info/json/servers";

const HOSTS: [&str; 4] = [
    "https://de1.api.radio-browser.info",
    "https://de2.api.radio-browser.info",
    "https://fi1.api.radio-browser.info",
    "https://nl1.api.radio-browser.info",
];

#[derive(Deserialize)]
struct RawServer {
    #[serde(default)]
    name: String,
}

const USER_AGENT: &str = "Melodelli/0.3.1 (self-hosted music player)";

#[derive(Deserialize)]
struct RawStation {
    #[serde(default)]
    stationuuid: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    url_resolved: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    homepage: String,
    #[serde(default)]
    favicon: String,
    #[serde(default)]
    country: String,
    #[serde(default)]
    countrycode: String,
    #[serde(default)]
    language: String,
    #[serde(default)]
    tags: String,
    #[serde(default)]
    codec: String,
    #[serde(default)]
    bitrate: i64,
    #[serde(default)]
    votes: i64,
}

impl RawStation {
    fn into_station(self) -> Option<RadioStation> {
        let stream = if !self.url_resolved.trim().is_empty() {
            self.url_resolved.trim()
        } else {
            self.url.trim()
        };
        if self.stationuuid.is_empty() || stream.is_empty() {
            return None;
        }
        Some(RadioStation {
            id: self.stationuuid,
            name: self.name.trim().to_owned(),
            url: stream.to_owned(),
            homepage: self.homepage,
            favicon: self.favicon,
            country: self.country,
            country_code: self.countrycode,
            language: self.language,
            tags: self.tags,
            codec: self.codec,
            bitrate: self.bitrate,
            votes: self.votes,
        })
    }
}

pub struct RadioSource {
    http: Client,
    db: Arc<Db>,
    hosts: Vec<String>,
}

impl RadioSource {
    pub fn new(http: Client, db: Arc<Db>) -> Arc<RadioSource> {
        Arc::new(RadioSource { http, db, hosts: HOSTS.iter().map(|s| (*s).to_owned()).collect() })
    }

    #[cfg(test)]
    pub fn with_hosts(http: Client, db: Arc<Db>, hosts: Vec<String>) -> Arc<RadioSource> {
        Arc::new(RadioSource { http, db, hosts })
    }

    /// Discover live Radio Browser mirror hosts, falling back to hardcoded mirrors.
    async fn active_hosts(&self) -> Vec<String> {
        let mut list = Vec::new();
        if let Ok(resp) = self
            .http
            .get(DISCOVERY_URL)
            .header("user-agent", USER_AGENT)
            .timeout(Duration::from_secs(5))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(servers) = resp.json::<Vec<RawServer>>().await {
                    for s in servers {
                        let name = s.name.trim();
                        if !name.is_empty() && name.contains("radio-browser.info") {
                            let url = format!("https://{name}");
                            if !list.contains(&url) {
                                list.push(url);
                            }
                        }
                    }
                }
            }
        }
        for host in &self.hosts {
            if !list.contains(host) {
                list.push(host.clone());
            }
        }
        list
    }

    /// Search live radio stations with dynamic mirror discovery and failover.
    pub async fn search(&self, query: &RadioQuery) -> Result<Vec<RadioStation>> {
        let limit = if query.limit == 0 { 40 } else { query.limit.min(100) };
        let order = match query.order.as_str() {
            "clickcount" | "clicktrend" | "votes" | "name" => query.order.as_str(),
            _ => "clickcount",
        };
        let mut params_list = vec![
            ("hidebroken", "true".to_owned()),
            ("order", order.to_owned()),
            ("reverse", if query.reverse { "true" } else { "false" }.to_owned()),
            ("limit", limit.to_string()),
            ("offset", query.offset.to_string()),
        ];
        if !query.name.trim().is_empty() {
            params_list.push(("name", query.name.trim().to_owned()));
        }
        if !query.tag.trim().is_empty() {
            params_list.push(("tag", query.tag.trim().to_owned()));
        }
        if !query.language.trim().is_empty() {
            params_list.push(("language", query.language.trim().to_owned()));
        }
        if !query.country_code.trim().is_empty() {
            params_list.push(("countrycode", query.country_code.trim().to_uppercase()));
        }
        if !query.codec.trim().is_empty() {
            params_list.push(("codec", query.codec.trim().to_uppercase()));
        }

        let hosts = self.active_hosts().await;
        let mut last_err = Error::failed("No radio hosts configured");
        for host in &hosts {
            let url = format!("{host}/json/stations/search");
            let resp = self
                .http
                .get(&url)
                .header("user-agent", USER_AGENT)
                .timeout(Duration::from_secs(10))
                .query(&params_list)
                .send()
                .await;
            match resp {
                Ok(ans) if ans.status().is_success() => {
                    let raw: Vec<RawStation> = ans.json().await.map_err(unreachable)?;
                    let stations: Vec<RadioStation> =
                        raw.into_iter().filter_map(RawStation::into_station).collect();
                    // Remember stream URLs so clicking play works directly via /stream/radio:<id>.
                    for st in &stations {
                        let _ = save_source_url(
                            &self.db,
                            &format!("radio:{}", st.id),
                            &st.url,
                            codec_mime(&st.codec),
                            &st.name,
                        );
                    }
                    return Ok(stations);
                }
                Ok(ans) => {
                    last_err = Error::failed(format!("Radio API answered {}", ans.status()));
                }
                Err(e) => {
                    last_err = unreachable(e);
                }
            }
        }
        Err(last_err)
    }

    pub fn saved(&self) -> Result<Vec<RadioStation>> {
        self.db.read(|c| {
            all(
                c,
                "SELECT id, name, url, homepage, favicon, country, country_code, language, tags, codec, bitrate, votes
                 FROM radio_stations ORDER BY saved_at DESC",
                [],
                |r| {
                    Ok(RadioStation {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        url: r.get(2)?,
                        homepage: r.get(3)?,
                        favicon: r.get(4)?,
                        country: r.get(5)?,
                        country_code: r.get(6)?,
                        language: r.get(7)?,
                        tags: r.get(8)?,
                        codec: r.get(9)?,
                        bitrate: r.get(10)?,
                        votes: r.get(11)?,
                    })
                },
            )
        })
    }

    pub fn save(&self, st: &RadioStation) -> Result<()> {
        if st.id.trim().is_empty() || st.url.trim().is_empty() {
            return Err(Error::bad("station"));
        }
        if !st.url.starts_with("http://") && !st.url.starts_with("https://") {
            return Err(Error::bad("station url"));
        }
        let now = now_ms();
        self.db.write(|c| {
            c.prepare_cached(
                "INSERT INTO radio_stations
                 (id, name, url, homepage, favicon, country, country_code, language, tags, codec, bitrate, votes, saved_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
                 ON CONFLICT (id) DO UPDATE SET
                   name = excluded.name,
                   url = excluded.url,
                   homepage = excluded.homepage,
                   favicon = excluded.favicon,
                   country = excluded.country,
                   country_code = excluded.country_code,
                   language = excluded.language,
                   tags = excluded.tags,
                   codec = excluded.codec,
                   bitrate = excluded.bitrate,
                   votes = excluded.votes",
            )?
            .execute(params![
                st.id,
                st.name,
                st.url,
                st.homepage,
                st.favicon,
                st.country,
                st.country_code,
                st.language,
                st.tags,
                st.codec,
                st.bitrate,
                st.votes,
                now
            ])?;
            Ok(())
        })?;
        save_source_url(
            &self.db,
            &format!("radio:{}", st.id),
            &st.url,
            codec_mime(&st.codec),
            &st.name,
        )?;
        Ok(())
    }

    pub fn remove(&self, id: &str) -> Result<()> {
        self.db.write(|c| {
            c.prepare_cached("DELETE FROM radio_stations WHERE id = ?1")?.execute([id])?;
            Ok(())
        })
    }
}

fn codec_mime(codec: &str) -> &'static str {
    match codec.to_ascii_uppercase().as_str() {
        "FLAC" => "audio/flac",
        "AAC" | "AAC+" => "audio/aac",
        "OGG" | "VORBIS" => "audio/ogg",
        "OPUS" => "audio/opus",
        _ => "audio/mpeg",
    }
}
