//! Turn a YouTube playlist into the songs Looptone would save: read every entry, swap music videos
//! for the official audio where the lengths match, and keep each song once.

use futures_util::stream::{self, StreamExt};

use crate::catalog::Catalog;
use crate::error::{Error, Result};
use crate::ladder::{merge_duplicates, pick_official_audio, swap_query};
use crate::link::LinkProblem;
use crate::types::{ExternalImportPreview, ImportPreview, ImportSwap, Track, TrackKind};

/// Searches for official audio at once. 8 keeps a 100-video playlist well under 30 s.
const SWAP_SEARCHES: usize = 8;

/// The official audio to play instead of `entry`, or None to keep it. A failed search keeps it.
async fn official_audio(catalog: &Catalog, entry: &Track) -> Option<Track> {
    if entry.kind == TrackKind::OfficialAudio {
        return None;
    }
    match catalog.search_songs(&swap_query(entry)).await {
        Ok(found) => pick_official_audio(entry, &found).cloned(),
        Err(e) => {
            eprintln!("no swap search for {}: {}", entry.id, e.message());
            None
        }
    }
}

pub async fn preview(catalog: &Catalog, list_id: &str) -> Result<ImportPreview> {
    let source = catalog.playlist(list_id).await.map_err(|e| match e {
        Error::Link(_) => e,
        e => {
            eprintln!("playlist {list_id}: {}", e.message());
            Error::Link(LinkProblem::Youtube)
        }
    })?;
    if source.tracks.is_empty() {
        return Err(Error::Link(LinkProblem::Empty));
    }
    let entries = source.tracks.len();
    let swapped = stream::iter(source.tracks).map(|entry| async {
        let to = official_audio(catalog, &entry).await;
        (entry, to)
    });
    let swapped: Vec<_> = swapped.buffered(SWAP_SEARCHES).collect().await;
    let kept = merge_duplicates(swapped, |(entry, to)| to.as_ref().unwrap_or(entry));
    let duplicates = entries - kept.len();
    let (mut tracks, mut swaps) = (Vec::new(), Vec::new());
    for (entry, to) in kept {
        tracks.push(to.clone().unwrap_or_else(|| entry.clone()));
        swaps.extend(to.map(|to| ImportSwap { from: entry, to }));
    }
    Ok(ImportPreview {
        youtube_playlist_id: list_id.to_owned(),
        name: source.name,
        duration_ms: tracks.iter().map(|track| track.duration_ms).sum(),
        tracks,
        swaps,
        skipped: source.unavailable,
        duplicates,
    })
}

/// Parse an external playlist URL (Spotify, Deezer, Apple Music, Tidal, JioSaavn, Gaana)
/// and match each track against YouTube Music.
pub async fn preview_external(
    catalog: &Catalog,
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<ExternalImportPreview> {
    let url = reqwest::Url::parse(raw_url.trim()).map_err(|_| Error::bad("playlist url"))?;
    let host = url.host_str().unwrap_or_default().to_ascii_lowercase();
    let (source, name, source_id, items) = if host.contains("spotify.") {
        fetch_spotify(http, raw_url).await?
    } else if host.contains("deezer.") || host.contains("dzr.page.link") {
        fetch_deezer(http, raw_url).await?
    } else if host.contains("music.apple.com") {
        fetch_apple_music(http, raw_url).await?
    } else if host.contains("tidal.com") {
        fetch_tidal(http, raw_url).await?
    } else if host.contains("jiosaavn.com") {
        fetch_jiosaavn(http, raw_url).await?
    } else if host.contains("gaana.com") {
        fetch_gaana(http, raw_url).await?
    } else {
        return Err(Error::bad("unsupported playlist service"));
    };
    match_external_items(catalog, source, source_id, name, items).await
}

/// Parse pasted/uploaded playlist text: 1-wave JSON (`"1-wave/1"`), Looptone JSON (`"looptone/1"`),
/// CSV/TSV, or plain `"Artist - Title"` lines.
pub async fn preview_text(
    catalog: &Catalog,
    name: &str,
    content: &str,
) -> Result<ExternalImportPreview> {
    let trimmed = content.trim();
    if trimmed.is_empty() {
        return Err(Error::bad("empty import content"));
    }
    let (list_name, items) = if trimmed.starts_with('{') || trimmed.starts_with('[') {
        parse_json_import(trimmed, name)?
    } else if trimmed.lines().next().is_some_and(|l| l.contains(',') || l.contains('\t')) {
        (name.to_owned(), parse_delimited_import(trimmed))
    } else {
        (name.to_owned(), parse_plain_lines(trimmed))
    };
    if items.is_empty() {
        return Err(Error::bad("no tracks found in import text"));
    }
    match_external_items(catalog, "text".into(), "text-import".into(), list_name, items).await
}

#[derive(Clone)]
struct RawImportItem {
    title: String,
    artist: String,
    duration_ms: i64,
}

async fn match_external_items(
    catalog: &Catalog,
    source: String,
    source_id: String,
    name: String,
    items: Vec<RawImportItem>,
) -> Result<ExternalImportPreview> {
    let capped: Vec<_> = items.into_iter().take(500).collect();
    let results = stream::iter(capped)
        .map(|item| async move {
            let label = if item.artist.is_empty() {
                item.title.clone()
            } else {
                format!("{} - {}", item.artist, item.title)
            };
            let matched = catalog.match_track(&item.title, &item.artist, item.duration_ms).await;
            (label, matched)
        })
        .buffered(SWAP_SEARCHES)
        .collect::<Vec<_>>()
        .await;
    let mut tracks = Vec::new();
    let mut unmatched = Vec::new();
    for (label, found) in results {
        match found {
            Some(t) => tracks.push(t),
            None => unmatched.push(label),
        }
    }
    let duration_ms = tracks.iter().map(|t| t.duration_ms).sum();
    Ok(ExternalImportPreview { source, source_id, name, tracks, unmatched, duration_ms })
}

async fn fetch_html(http: &reqwest::Client, url: &str) -> Result<String> {
    let resp = http
        .get(url)
        .header("user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36")
        .timeout(std::time::Duration::from_secs(15))
        .send()
        .await
        .map_err(crate::youtube::unreachable)?;
    if !resp.status().is_success() {
        return Err(Error::failed(format!("Source answered {}", resp.status())));
    }
    resp.text().await.map_err(crate::youtube::unreachable)
}

async fn fetch_spotify(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let parsed = reqwest::Url::parse(raw_url).map_err(|_| Error::bad("spotify url"))?;
    let segs: Vec<&str> = parsed.path_segments().map(|s| s.collect()).unwrap_or_default();
    let (kind, id) = segs
        .windows(2)
        .find(|w| matches!(w[0], "playlist" | "album" | "track"))
        .map(|w| (w[0], w[1]))
        .ok_or_else(|| Error::bad("spotify url"))?;
    let embed_url = format!("https://open.spotify.com/embed/{kind}/{id}");
    let html = fetch_html(http, &embed_url).await?;
    let marker = "<script id=\"__NEXT_DATA__\" type=\"application/json\">";
    let start = html.find(marker).ok_or_else(|| Error::failed("Spotify embed format changed"))?
        + marker.len();
    let end =
        html[start..].find("</script>").ok_or_else(|| Error::failed("Invalid Spotify JSON"))?;
    let data: serde_json::Value = serde_json::from_str(&html[start..start + end])?;
    let entity =
        data.pointer("/props/pageProps/state/data/entity").unwrap_or(&serde_json::Value::Null);
    let name = entity["name"].as_str().unwrap_or("Spotify Playlist").to_owned();
    let list = entity["trackList"].as_array().map_or(&[][..], Vec::as_slice);
    let items: Vec<RawImportItem> = list
        .iter()
        .filter_map(|t| {
            let title = t["title"].as_str()?.trim().to_owned();
            let artist = t["subtitle"].as_str().unwrap_or_default().replace('\u{00a0}', " ");
            let duration_ms = t["duration"].as_i64().unwrap_or(0);
            Some(RawImportItem { title, artist, duration_ms })
        })
        .collect();
    Ok(("spotify".into(), name, id.to_owned(), items))
}

async fn fetch_deezer(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let parsed = reqwest::Url::parse(raw_url).map_err(|_| Error::bad("deezer url"))?;
    let segs: Vec<&str> = parsed.path_segments().map(|s| s.collect()).unwrap_or_default();
    let (kind, id) = segs
        .windows(2)
        .find(|w| matches!(w[0], "playlist" | "album"))
        .map(|w| (w[0], w[1]))
        .ok_or_else(|| Error::bad("deezer url"))?;
    let api_url = format!("https://api.deezer.com/{kind}/{id}");
    let resp = http
        .get(&api_url)
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
        .map_err(crate::youtube::unreachable)?;
    let data: serde_json::Value = resp.json().await.map_err(crate::youtube::unreachable)?;
    let name = data["title"].as_str().unwrap_or("Deezer Playlist").to_owned();
    let rows = data
        .pointer("/tracks/data")
        .and_then(serde_json::Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let items = rows
        .iter()
        .filter_map(|t| {
            Some(RawImportItem {
                title: t["title"].as_str()?.to_owned(),
                artist: t
                    .pointer("/artist/name")
                    .and_then(serde_json::Value::as_str)
                    .unwrap_or_default()
                    .to_owned(),
                duration_ms: t["duration"].as_i64().unwrap_or(0) * 1000,
            })
        })
        .collect();
    Ok(("deezer".into(), name, id.to_owned(), items))
}

async fn fetch_apple_music(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let html = fetch_html(http, raw_url).await?;
    let marker = "id=\"serialized-server-data\">";
    let start = html.find(marker).ok_or_else(|| Error::failed("Apple Music data not found"))?
        + marker.len();
    let end =
        html[start..].find("</script>").ok_or_else(|| Error::failed("Invalid Apple Music JSON"))?;
    let data: serde_json::Value = serde_json::from_str(&html[start..start + end])?;
    let mut name = "Apple Music Playlist".to_owned();
    let mut items = Vec::new();
    collect_apple_items(&data, &mut name, &mut items);
    Ok(("apple".into(), name, raw_url.rsplit('/').next().unwrap_or("apple").to_owned(), items))
}

fn collect_apple_items(v: &serde_json::Value, name: &mut String, out: &mut Vec<RawImportItem>) {
    match v {
        serde_json::Value::Object(map) => {
            if let Some(title) = map.get("title").and_then(serde_json::Value::as_str) {
                if let Some(artist) = map.get("artistName").and_then(serde_json::Value::as_str) {
                    let dur = map.get("duration").and_then(serde_json::Value::as_i64).unwrap_or(0);
                    out.push(RawImportItem {
                        title: title.to_owned(),
                        artist: artist.to_owned(),
                        duration_ms: dur,
                    });
                    return;
                } else if *name == "Apple Music Playlist" && map.get("subtitleLinks").is_some() {
                    *name = title.to_owned();
                }
            }
            for inner in map.values() {
                collect_apple_items(inner, name, out);
            }
        }
        serde_json::Value::Array(arr) => {
            for item in arr {
                collect_apple_items(item, name, out);
            }
        }
        _ => {}
    }
}

async fn fetch_tidal(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let html = fetch_html(http, raw_url).await?;
    let name = extract_meta_content(&html, "og:title").unwrap_or_else(|| "Tidal Playlist".into());
    let mut items = Vec::new();
    for seg in html.split("itemprop=\"track\"").skip(1) {
        if let Some(title) = extract_meta_content(seg, "name") {
            let artist = extract_meta_content(seg, "byArtist").unwrap_or_default();
            items.push(RawImportItem { title, artist, duration_ms: 0 });
        }
    }
    Ok(("tidal".into(), name, raw_url.rsplit('/').next().unwrap_or("tidal").to_owned(), items))
}

async fn fetch_jiosaavn(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let token = raw_url.rsplit('/').next().unwrap_or_default();
    let api_url = format!(
        "https://www.jiosaavn.com/api.php?__call=webapi.get&token={token}&type=playlist&includeMetaTags=0&ctx=web6dot0&api_version=4&_format=json"
    );
    let resp = http
        .get(&api_url)
        .timeout(std::time::Duration::from_secs(12))
        .send()
        .await
        .map_err(crate::youtube::unreachable)?;
    let data: serde_json::Value = resp.json().await.map_err(crate::youtube::unreachable)?;
    let name = data["title"].as_str().unwrap_or("JioSaavn Playlist").to_owned();
    let rows = data["list"].as_array().map_or(&[][..], Vec::as_slice);
    let items = rows
        .iter()
        .filter_map(|t| {
            let title = t["title"].as_str()?.to_owned();
            let artist = t
                .pointer("/more_info/artistMap/primary_artists/0/name")
                .and_then(serde_json::Value::as_str)
                .unwrap_or_default()
                .to_owned();
            let dur = t
                .pointer("/more_info/duration")
                .and_then(serde_json::Value::as_str)
                .and_then(|s| s.parse::<i64>().ok())
                .unwrap_or(0)
                * 1000;
            Some(RawImportItem { title, artist, duration_ms: dur })
        })
        .collect();
    Ok(("jiosaavn".into(), name, token.to_owned(), items))
}

async fn fetch_gaana(
    http: &reqwest::Client,
    raw_url: &str,
) -> Result<(String, String, String, Vec<RawImportItem>)> {
    let html = fetch_html(http, raw_url).await?;
    let name = extract_meta_content(&html, "og:title").unwrap_or_else(|| "Gaana Playlist".into());
    let mut items = Vec::new();
    for chunk in html.split("\"track\"").skip(1) {
        if let Some(title) = chunk.split("\"name\":\"").nth(1).and_then(|s| s.split('"').next()) {
            let t = title.trim();
            if !t.is_empty() && t.len() < 160 {
                items.push(RawImportItem {
                    title: t.to_owned(),
                    artist: String::new(),
                    duration_ms: 0,
                });
            }
        }
    }
    Ok(("gaana".into(), name, raw_url.rsplit('/').next().unwrap_or("gaana").to_owned(), items))
}

fn extract_meta_content(html: &str, prop: &str) -> Option<String> {
    let needle = format!("{prop}\" content=\"");
    let start = html.find(&needle)? + needle.len();
    let end = html[start..].find('"')?;
    Some(html[start..start + end].trim().to_owned())
}

fn parse_json_import(text: &str, fallback_name: &str) -> Result<(String, Vec<RawImportItem>)> {
    let v: serde_json::Value = serde_json::from_str(text)?;
    let name =
        v["name"].as_str().filter(|s| !s.trim().is_empty()).unwrap_or(fallback_name).to_owned();
    let arr = v["tracks"]
        .as_array()
        .or_else(|| v["songs"].as_array())
        .or_else(|| v.as_array())
        .ok_or_else(|| Error::bad("invalid playlist JSON"))?;
    let items = arr
        .iter()
        .filter_map(|item| {
            let title = item["title"]
                .as_str()
                .or_else(|| item["trackName"].as_str())
                .or_else(|| item["name"].as_str())?
                .trim()
                .to_owned();
            if title.is_empty() {
                return None;
            }
            let artist = item["artist"]
                .as_str()
                .or_else(|| item["artistName"].as_str())
                .or_else(|| item.pointer("/artists/0/name").and_then(serde_json::Value::as_str))
                .unwrap_or_default()
                .to_owned();
            let duration_ms =
                item["durationMs"].as_i64().or_else(|| item["msPlayed"].as_i64()).unwrap_or(0);
            Some(RawImportItem { title, artist, duration_ms })
        })
        .collect();
    Ok((name, items))
}

fn parse_delimited_import(text: &str) -> Vec<RawImportItem> {
    let mut lines = text.lines();
    let Some(header) = lines.next() else { return Vec::new() };
    let sep = if header.contains('\t') { '\t' } else { ',' };
    let cols: Vec<String> = split_delimited(header, sep)
        .into_iter()
        .map(|s| s.trim().trim_matches('"').to_lowercase())
        .collect();
    let title_idx =
        cols.iter().position(|c| c.contains("track") || c.contains("title") || c == "name");
    let artist_idx = cols.iter().position(|c| c.contains("artist"));
    if title_idx.is_none() {
        return parse_plain_lines(text);
    }
    let ti = title_idx.unwrap();
    lines
        .filter_map(|line| {
            let fields = split_delimited(line, sep);
            let title = fields.get(ti)?.trim().trim_matches('"').to_owned();
            if title.is_empty() {
                return None;
            }
            let artist = artist_idx
                .and_then(|ai| fields.get(ai))
                .map(|s| s.trim().trim_matches('"').to_owned())
                .unwrap_or_default();
            Some(RawImportItem { title, artist, duration_ms: 0 })
        })
        .collect()
}

fn split_delimited(line: &str, sep: char) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut in_quotes = false;
    for ch in line.chars() {
        if ch == '"' {
            in_quotes = !in_quotes;
        } else if ch == sep && !in_quotes {
            out.push(std::mem::take(&mut cur));
        } else {
            cur.push(ch);
        }
    }
    out.push(cur);
    out
}

fn parse_plain_lines(text: &str) -> Vec<RawImportItem> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() {
                return None;
            }
            if let Some((artist, title)) = line.split_once(" - ") {
                Some(RawImportItem {
                    title: title.trim().to_owned(),
                    artist: artist.trim().to_owned(),
                    duration_ms: 0,
                })
            } else {
                Some(RawImportItem {
                    title: line.to_owned(),
                    artist: String::new(),
                    duration_ms: 0,
                })
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{fake_youtube, fake_yt_dlp, page, song, FakeYoutube, Runs};
    use serde_json::json;

    const LIST: &str = "PLmocklist0001";

    async fn setup() -> (Catalog, FakeYoutube, Runs) {
        let youtube = fake_youtube().await;
        let (yt_dlp, runs) = fake_yt_dlp();
        (Catalog::new(youtube.client(), yt_dlp), youtube, runs)
    }

    #[tokio::test]
    async fn a_music_video_becomes_the_official_audio_and_each_song_stays_once() {
        let (catalog, youtube, _) = setup().await;
        let video = |n: usize| Track { kind: TrackKind::MusicVideo, ..song(n, "A") };
        let audio = Track { title: "Mock Song 2".into(), ..song(12, "A") };
        let rows = [song(1, "A"), video(2), song(12, "A"), video(3)];
        let rows = [rows.iter().map(page::song_row).collect(), vec![page::blocked_row()]].concat();
        youtube.page(
            "browse",
            LIST,
            page::playlist("Mock List", "6 songs • 12 minutes", rows, None),
        );
        youtube.page("search", "Mock Song 2", page::search(vec![page::song_row(&audio)]));
        // The search for song 3 fails: the video stays.
        let found = preview(&catalog, LIST).await.unwrap();
        assert_eq!(found.tracks, [song(1, "A"), audio.clone(), video(3)]);
        assert_eq!(found.swaps, [ImportSwap { from: video(2), to: audio }]);
        // One blocked video, and one that only the count on the page knows of.
        assert_eq!((found.skipped, found.duplicates, found.duration_ms), (2, 1, 600_000));
        assert_eq!((found.name.as_str(), found.youtube_playlist_id.as_str()), ("Mock List", LIST));
    }

    #[tokio::test]
    async fn a_playlist_without_songs_or_without_an_answer_says_so() {
        let (catalog, youtube, mut runs) = setup().await;
        youtube.page(
            "browse",
            LIST,
            page::playlist("Mock List", "", vec![page::blocked_row()], None),
        );
        assert_eq!(preview(&catalog, LIST).await, Err(Error::Link(LinkProblem::Empty)));
        youtube.tube().answers.clear();
        let ended = async { runs.recv().await.unwrap().fail("ERROR: Mock trouble") };
        let (found, ()) = tokio::join!(preview(&catalog, LIST), ended);
        assert_eq!(found, Err(Error::Link(LinkProblem::Youtube)));
        // YouTube Music shows an empty page, and YouTube's own site says why.
        let private = json!({ "alerts": [{ "text": "This playlist is private." }] });
        youtube.page("browse", "\"WEB_REMIX\"", json!({}));
        youtube.page("browse", "\"WEB\"", private);
        assert_eq!(preview(&catalog, LIST).await, Err(Error::Link(LinkProblem::Private)));
    }
}
