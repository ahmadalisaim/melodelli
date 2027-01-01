//! The server put together: its parts, and what each address answers.

use std::path::{Path as FilePath, PathBuf};
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::header::{
    ACCEPT_RANGES, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, RANGE,
};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, Uri};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{middleware, Json, Router};
use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::catalog::Catalog;
use crate::db::{now_ms, Db};
use crate::downloads::Downloads;
use crate::error::{Error, Result};
use crate::files::{serve_page, serve_song};
use crate::karaoke::{self, Karaoke, Voices};
use crate::link::{playlist_in, LinkProblem};
use crate::local::LocalFiles;
use crate::lrc::Lyrics;
use crate::lyrics::{LyricsStore, LRCLIB};
use crate::recommend::Recommender;
use crate::reveal::reveal;
use crate::song_order::SongList;
use crate::sources::autoeq::AutoEqSource;
use crate::sources::cast::{self, CastDevice};
use crate::sources::cast_client::{
    CastControlRequest, CastLoadRequest, CastManager, CastStatus, CastTarget,
};
use crate::sources::concerts::ConcertsSource;
use crate::sources::doh::{self, DohResult};
use crate::sources::get_source_url;
use crate::sources::listenbrainz::{ListenBrainzClient, ListenBrainzConfig, ScrobbleRequest};
use crate::sources::radio::RadioSource;
use crate::sources::sponsorblock::{self, SkipSegment};
use crate::sources::subsonic::SubsonicSource;
use crate::sources::tinyasr::{TinyAsrManager, TinyAsrStatus};
use crate::sources::translate::{self, TranslateRequest, TranslateResponse};
use crate::sources::wikimedia::{self, WikimediaImage};
use crate::stats::{self, StatsRange};
use crate::streams::{StreamKind, Streams};
use crate::taste::Taste;
use crate::toolbox::Toolbox;
use crate::tools::{self, Tools};
use crate::types::{
    parse_taste_picks, parse_track, Album, AppSettings, Artist, ArtistSummary, AutoEqCurve,
    AutoEqHeadphone, Charts, ConcertDetail, ConcertSummary, ExploreFeed, ExternalImportPreview,
    HomeFeed, ImportPreview, ListingPage, MoodSection, RadioQuery, RadioStation, SearchKind,
    SearchResults, SearchSuggestions, StreamInfo, SubsonicAlbum, SubsonicAlbumDetail,
    SubsonicConfig, SubsonicSearch, Suggestion, TabbedSearchResults, TastePicks, Track, TrackId,
    VideoId,
};
use crate::youtube::{http_client, Youtube, YOUTUBE};
use crate::ytdlp::YtDlp;
use crate::{import, library_routes, token};

/// The biggest body the page sends besides an instrumental is an import of 5,000 songs.
const MAX_BODY: usize = 32 * 1024 * 1024;
/// At most this many songs warm up per prefetch call: the next 2, plus one spare.
const MAX_PREFETCH: usize = 3;
/// Most songs at once the page may ask about in karaoke: the one playing and the next few.
const MAX_ASKED: usize = 5;

/// What the server talks to outside itself. The tests put stand-ins here.
pub struct Outside {
    pub youtube: String,
    pub lrclib: String,
    /// Says which yt-dlp is the newest.
    pub latest_yt_dlp: String,
    pub karaoke_models: karaoke::Each<karaoke::Model>,
    pub yt_dlp: YtDlp,
    /// Holds yt-dlp when it is Looptone's own.
    pub toolbox: Option<Arc<Toolbox>>,
    /// Opens the file manager.
    pub reveal: Box<dyn Fn(&FilePath) + Send + Sync>,
}

impl Outside {
    pub fn real(yt_dlp: YtDlp, toolbox: Option<Arc<Toolbox>>) -> Outside {
        Outside {
            youtube: YOUTUBE.into(),
            lrclib: LRCLIB.into(),
            latest_yt_dlp: tools::LATEST_URL.into(),
            karaoke_models: karaoke::models(),
            yt_dlp,
            toolbox,
            reveal: Box::new(reveal),
        }
    }
}

/// The app's version and where the library is kept.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct About {
    pub version: String,
    pub data_dir: String,
}

pub struct App {
    pub about: About,
    pub db: Arc<Db>,
    pub http: reqwest::Client,
    pub youtube: Arc<Youtube>,
    pub catalog: Arc<Catalog>,
    pub streams: Arc<Streams>,
    pub downloads: Arc<Downloads>,
    pub local: Arc<LocalFiles>,
    pub lyrics: Arc<LyricsStore>,
    pub karaoke: Karaoke,
    pub taste: Arc<Taste>,
    pub recommender: Recommender,
    pub tools: Arc<Tools>,
    pub radio: Arc<RadioSource>,
    pub concerts: Arc<ConcertsSource>,
    pub subsonic: Arc<SubsonicSource>,
    pub autoeq: Arc<AutoEqSource>,
    pub listenbrainz: Arc<ListenBrainzClient>,
    pub tinyasr: Arc<TinyAsrManager>,
    pub cast: Arc<CastManager>,
    pub reveal: Box<dyn Fn(&FilePath) + Send + Sync>,
}

pub type Shared = Arc<App>;
pub type AppState = State<Shared>;
pub type Answer<T> = Result<Json<T>>;

impl App {
    /// `data_dir` holds the library and everything the server saves.
    pub fn new(data_dir: &FilePath, version: String, outside: Outside) -> Result<Shared> {
        let db = Arc::new(Db::open(&data_dir.join("looptone.db"))?);
        let http = http_client()?;
        let youtube = Arc::new(Youtube::at(http.clone(), &outside.youtube));
        let catalog = Arc::new(Catalog::new(youtube.clone(), outside.yt_dlp.clone()));
        let streams = Streams::new(youtube.clone(), outside.yt_dlp.clone());
        let local = LocalFiles::new(db.clone());
        let radio = RadioSource::new(http.clone(), db.clone());
        let concerts = ConcertsSource::new(http.clone(), db.clone());
        let subsonic = SubsonicSource::new(http.clone(), db.clone());
        let autoeq = AutoEqSource::new(http.clone(), data_dir);
        let listenbrainz = ListenBrainzClient::new(http.clone(), db.clone());
        let tinyasr = TinyAsrManager::new(http.clone(), data_dir);
        let cast = Arc::new(CastManager::new());
        // Apply persisted region & quality on startup.
        if let Ok(Some(raw)) = db.read(|c| crate::library::setting(c, "app_settings")) {
            if let Ok(s) = serde_json::from_str::<AppSettings>(&raw) {
                youtube.set_region(&s.region);
                streams.set_quality(s.quality);
            }
        }
        let lyrics = LyricsStore::with_sources(
            db.clone(),
            catalog.clone(),
            local.clone(),
            subsonic.clone(),
            http.clone(),
            &outside.lrclib,
        );
        let of_saved = lyrics.clone();
        // A downloaded song brings its lyrics, so they work offline.
        let on_saved = move |id: TrackId| {
            let lyrics = of_saved.clone();
            tokio::spawn(async move { lyrics.get(&id).await });
        };
        let folder = data_dir.join("downloads");
        let downloads =
            Downloads::new(db.clone(), streams.clone(), outside.yt_dlp.clone(), folder, on_saved)?;
        let karaoke = Karaoke::new(&data_dir.join("karaoke"), &http, outside.karaoke_models)?;
        let taste = Taste::new(db.clone(), catalog.clone());
        Ok(Arc::new(App {
            about: About { version, data_dir: data_dir.display().to_string() },
            recommender: Recommender::new(db.clone(), catalog.clone(), taste.clone()),
            tools: Tools::new(
                outside.yt_dlp,
                outside.toolbox,
                http.clone(),
                &outside.latest_yt_dlp,
            ),
            local,
            reveal: outside.reveal,
            http,
            db,
            youtube,
            catalog,
            streams,
            downloads,
            lyrics,
            karaoke,
            taste,
            radio,
            concerts,
            subsonic,
            autoeq,
            listenbrainz,
            tinyasr,
            cast,
        }))
    }

    /// A song's file when it is on this computer, downloaded or local.
    pub fn file_of(&self, id: &TrackId) -> Result<Option<PathBuf>> {
        Ok(self.downloads.file(id)?.or(self.local.file(id)?))
    }
}

/// Everything the server answers. `ui` is the page's build; `token` the key every request must carry.
pub fn router(app: Shared, ui: PathBuf, token: Option<String>) -> Router {
    let api = library_routes::routes()
        .route("/search", get(search))
        .route("/artist/{id}", get(artist))
        .route("/album/{id}", get(album))
        .route("/song/{id}", get(song))
        .route("/up-next/{id}", get(up_next))
        .route("/import/preview", get(import_preview))
        .route("/prefetch", post(prefetch))
        .route("/loudness/{id}", get(loudness))
        .route("/lyrics/{id}", get(lyrics))
        .route("/charts", get(charts))
        .route("/taste", get(taste).put(save_taste))
        .route("/taste/artists", get(suggested_artists))
        .route("/suggestions/{id}", get(suggestions))
        .route("/radio/{from}/{id}", get(radio))
        .route("/favourite-artists", get(favourite_artists))
        .route("/stats/{range}", get(stats))
        .route("/stats/day/{day}", get(day_stats))
        .route("/karaoke", get(karaoke_setup))
        .route("/karaoke/made", get(instrumentals_made))
        .route("/karaoke/songs", get(instrumentals_ready).delete(clear_instrumentals))
        .route(
            "/karaoke/{voices}/model",
            get(karaoke_model).post(download_model).delete(remove_karaoke),
        )
        .route(
            "/karaoke/{voices}/songs/{id}",
            axum::routing::put(save_instrumental).delete(clear_instrumental),
        )
        .route("/tools/yt-dlp", get(yt_dlp_status))
        .route("/tools/yt-dlp/update", post(update_yt_dlp))
        .route("/about", get(about))
        // 1-wave extended catalog, sources & import APIs
        .route("/home", get(home_feed))
        .route("/explore", get(explore_feed))
        .route("/new-releases", get(new_releases))
        .route("/moods", get(moods))
        .route("/listing/{id}", get(listing))
        .route("/search/suggest", get(search_suggest))
        .route("/search/tabbed", get(search_tabbed))
        .route("/import/external", get(import_external))
        .route("/import/text", post(import_text))
        .route("/stream-info/{id}", get(stream_info))
        .route("/radio/search", get(radio_search))
        .route("/radio/saved", get(radio_saved).post(radio_save))
        .route("/radio/saved/{id}", axum::routing::delete(radio_remove))
        .route("/concerts", get(concerts_browse))
        .route("/concerts/{id}", get(concert_detail))
        .route(
            "/server/config",
            get(server_config).put(server_save_config).delete(server_clear_config),
        )
        .route("/server/ping", get(server_ping))
        .route("/server/albums", get(server_albums))
        .route("/server/album/{id}", get(server_album))
        .route("/server/search", get(server_search))
        .route("/server/cover/{id}", get(server_cover))
        .route("/autoeq/search", get(autoeq_search))
        .route("/autoeq/curve", get(autoeq_curve))
        .route("/sponsorblock/{id}", get(sponsorblock_segments))
        .route("/listenbrainz", get(listenbrainz_status).put(listenbrainz_save_token))
        .route("/listenbrainz/scrobble", post(listenbrainz_scrobble))
        .route("/lyrics/translate", post(lyrics_translate))
        .route("/artist-image", get(artist_image))
        .route("/network/resolve", get(doh_resolve))
        .route("/cast/devices", get(cast_devices))
        .route("/cast/status", get(cast_status))
        .route("/cast/connect", post(cast_connect))
        .route("/cast/load", post(cast_load))
        .route("/cast/control", post(cast_control))
        .route("/cast/disconnect", post(cast_disconnect))
        .route("/tools/tinyasr", get(tinyasr_status).delete(tinyasr_remove))
        .route("/tools/tinyasr/download", post(tinyasr_download))
        .route("/history", axum::routing::delete(clear_history));
    let router = Router::new()
        .nest("/api", api)
        .route("/stream/{id}", get(stream))
        .route("/stream/{id}/karaoke/{voices}", get(instrumental))
        .route("/video/{id}", get(video))
        .with_state(app)
        .fallback(move |method, uri| page(ui, method, uri))
        .layer(DefaultBodyLimit::max(MAX_BODY));
    match token {
        Some(token) => {
            router.layer(middleware::from_fn_with_state(Arc::from(token), token::require))
        }
        None => router,
    }
}

/// The JSON in a body, or null when it holds none.
pub fn json_in(body: &[u8]) -> Value {
    serde_json::from_slice(body).unwrap_or_default()
}

pub fn track_id(raw: &str) -> Result<TrackId> {
    TrackId::parse(raw).ok_or_else(|| Error::bad("track id"))
}

fn video_id(raw: &str) -> Result<VideoId> {
    VideoId::parse(raw).ok_or_else(|| Error::bad("video id"))
}

/// The page's build, on every address that is not one of the server's own.
async fn page(ui: PathBuf, method: Method, uri: Uri) -> Response {
    let path = percent_decode_str(uri.path()).decode_utf8_lossy();
    let own = ["/api/", "/stream/", "/video/"].iter().any(|start| path.starts_with(start));
    let asked = matches!(method, Method::GET | Method::HEAD) && !own;
    let found = if asked { serve_page(&ui, &path).await } else { None };
    found.unwrap_or_else(|| Error::missing("Not found").into_response())
}

/// One word or number from the address: `?q=`, `?url=`, `?languages=`, `?ids=`.
#[derive(Default, Deserialize)]
#[serde(default)]
struct Asked {
    q: String,
    url: String,
    languages: String,
    ids: String,
}

async fn search(State(app): AppState, Query(asked): Query<Asked>) -> Answer<SearchResults> {
    let query = asked.q.trim();
    if query.is_empty() {
        return Err(Error::Refused(StatusCode::BAD_REQUEST, "Missing q".into()));
    }
    app.catalog.search(query).await.map(Json)
}

async fn artist(State(app): AppState, Path(id): Path<String>) -> Answer<Artist> {
    app.catalog.artist(&id).await.map(Json)
}

async fn album(State(app): AppState, Path(id): Path<String>) -> Answer<Album> {
    app.catalog.album(&id).await.map(Json)
}

async fn song(State(app): AppState, Path(id): Path<String>) -> Answer<Track> {
    let song = app.catalog.song(&video_id(&id)?).await?;
    song.map(Json).ok_or(Error::Link(LinkProblem::NoSong))
}

async fn up_next(State(app): AppState, Path(id): Path<String>) -> Answer<Vec<Track>> {
    app.catalog.up_next(&video_id(&id)?).await.map(Json)
}

/// What importing a pasted playlist link would save. Saving is POST /api/import.
async fn import_preview(State(app): AppState, Query(asked): Query<Asked>) -> Answer<ImportPreview> {
    let list = playlist_in(&asked.url).map_err(Error::Link)?;
    import::preview(&app.catalog, &list).await.map(Json)
}

/// Get links ahead of time: for the next songs in the queue, or with `guess`, for songs the user may
/// play. Answers at once. Downloaded songs need none.
async fn prefetch(State(app): AppState, body: Bytes) -> Result<StatusCode> {
    let body = json_in(&body);
    let ids =
        body["ids"].as_array().into_iter().flatten().filter_map(|id| VideoId::parse(id.as_str()?));
    let mut wanted = Vec::new();
    for id in ids {
        if app.downloads.file(&id.clone().into())?.is_none() {
            wanted.push(id);
        }
    }
    for id in wanted.into_iter().take(MAX_PREFETCH) {
        if body["guess"] == true {
            app.streams.guess(id);
            continue;
        }
        let streams = app.streams.clone();
        tokio::spawn(async move {
            if let Err(e) = streams.link(&id, StreamKind::Audio).await {
                eprintln!("prefetch {id}: {}", e.message());
            }
        });
    }
    Ok(StatusCode::ACCEPTED)
}

/// How loud YouTube measured a song, for even volume.
async fn loudness(State(app): AppState, Path(id): Path<String>) -> Answer<Value> {
    let loudness = app.streams.loudness(&video_id(&id)?).await;
    Ok(Json(serde_json::json!({ "loudnessDb": loudness })))
}

/// A song's sound: its file when it is on this computer, external source (`radio:`, `archive:`, `server:`), else from YouTube.
async fn stream(
    State(app): AppState,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Response> {
    let id = track_id(&id)?;
    if let Some(file) = app.file_of(&id)? {
        if let Some(served) = serve_song(&file, &headers).await {
            return Ok(served);
        }
    }
    if id.is_server() {
        let ext = id.external_id().ok_or_else(|| Error::bad("server id"))?;
        let url = app.subsonic.stream_url(ext).await?;
        return proxy_url(&app, &url, &headers, None).await;
    }
    if id.is_radio() || id.is_archive() {
        let (url, mime) = get_source_url(&app.db, id.as_str())?.ok_or_else(|| {
            Error::missing("Stream URL not found. Open the station or concert again.")
        })?;
        let fallback_mime = (!mime.is_empty()).then_some(mime.as_str());
        return proxy_url(&app, &url, &headers, fallback_mime).await;
    }
    let video = id.video().ok_or_else(|| Error::missing("This song's file is gone"))?;
    from_youtube(&app, &video, StreamKind::Audio, &headers).await
}

/// Proxy an external HTTP audio stream (Radio Browser, Internet Archive FLAC, Subsonic raw stream).
async fn proxy_url(
    app: &App,
    url: &str,
    headers: &HeaderMap,
    fallback_mime: Option<&str>,
) -> Result<Response> {
    let mut req = app.http.get(url);
    if let Some(range) = headers.get(RANGE).and_then(|r| r.to_str().ok()) {
        req = req.header("range", range);
    }
    let answer = req.send().await.map_err(crate::youtube::unreachable)?;
    let status = answer.status();
    if !status.is_success() {
        return Err(Error::failed(format!("Source answered {}", status.as_u16())));
    }
    let mut passed = HeaderMap::from_iter([(CACHE_CONTROL, HeaderValue::from_static("no-store"))]);
    for name in [CONTENT_TYPE, CONTENT_LENGTH, CONTENT_RANGE, ACCEPT_RANGES] {
        if let Some(value) = answer.headers().get(&name) {
            passed.insert(name, value.clone());
        }
    }
    if !passed.contains_key(CONTENT_TYPE) {
        if let Some(mime) = fallback_mime.and_then(|m| HeaderValue::from_str(m).ok()) {
            passed.insert(CONTENT_TYPE, mime);
        }
    }
    Ok((status, passed, Body::from_stream(answer.bytes_stream())).into_response())
}

/// A song's picture with no sound, for Now Playing's video. Always from YouTube.
async fn video(
    State(app): AppState,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<Response> {
    from_youtube(&app, &video_id(&id)?, StreamKind::Video, &headers).await
}

/// Pass a stream through from YouTube, from where the page asks. A refused link is retried once
/// and then falls back to `yt-dlp` when YouTube still answers 403/410.
async fn from_youtube(
    app: &App,
    id: &VideoId,
    kind: StreamKind,
    headers: &HeaderMap,
) -> Result<Response> {
    let range = headers.get(RANGE).and_then(|range| range.to_str().ok()).unwrap_or("bytes=0-");
    let link = app.streams.link(id, kind).await?;
    let mut answer = app.youtube.file(&link, range).await?;
    if matches!(answer.status().as_u16(), 403 | 410) {
        let code = answer.status().as_u16();
        eprintln!("[stream {id}] YouTube answered {code}, retrying fresh link");
        app.streams.drop_link(id, kind, &link);
        let retry_link = app.streams.link(id, kind).await?;
        answer = app.youtube.file(&retry_link, range).await?;
        if matches!(answer.status().as_u16(), 403 | 410) {
            let retry_code = answer.status().as_u16();
            eprintln!("[stream {id}] retry answered {retry_code}, falling back to yt-dlp");
            app.streams.drop_link(id, kind, &retry_link);
            if let Ok(yt_url) = app.streams.force_yt_dlp_link(id, kind).await {
                answer = app.youtube.file(&yt_url, range).await?;
                if matches!(answer.status().as_u16(), 403 | 410) {
                    app.streams.drop_link(id, kind, &yt_url);
                }
            }
            if matches!(answer.status().as_u16(), 403 | 410) {
                if let Ok(np_url) = app.streams.force_extra_link(id, kind).await {
                    answer = app.youtube.file(&np_url, range).await?;
                    if matches!(answer.status().as_u16(), 403 | 410) {
                        app.streams.drop_link(id, kind, &np_url);
                    }
                }
            }
        }
    }
    let status = answer.status();
    if !status.is_success() {
        eprintln!("[stream {id}] failed: YouTube answered {}", status.as_u16());
        return Err(Error::failed(format!("YouTube answered {}", status.as_u16())));
    }
    // Only what the page needs to play and seek.
    let mut passed = HeaderMap::from_iter([(CACHE_CONTROL, HeaderValue::from_static("no-store"))]);
    for name in [CONTENT_TYPE, CONTENT_LENGTH, CONTENT_RANGE, ACCEPT_RANGES] {
        if let Some(value) = answer.headers().get(&name) {
            passed.insert(name, value.clone());
        }
    }
    Ok((status, passed, Body::from_stream(answer.bytes_stream())).into_response())
}

async fn lyrics(State(app): AppState, Path(id): Path<String>) -> Answer<Lyrics> {
    app.lyrics.get(&track_id(&id)?).await.map(Json)
}

async fn charts(State(app): AppState) -> Answer<Charts> {
    app.taste.charts().await.map(Json)
}

async fn taste(State(app): AppState) -> Answer<Option<TastePicks>> {
    app.taste.picks().map(Json)
}

async fn save_taste(State(app): AppState, body: Bytes) -> Result<StatusCode> {
    let picks = parse_taste_picks(&json_in(&body)).ok_or_else(|| Error::bad("picks"))?;
    app.taste.save(&picks).map(|()| StatusCode::NO_CONTENT)
}

async fn suggested_artists(
    State(app): AppState,
    Query(asked): Query<Asked>,
) -> Answer<Vec<ArtistSummary>> {
    app.taste.suggested_artists(&asked.languages).await.map(Json)
}

/// Ranked songs to follow a song: autoplay's suggestions, each with why it is there.
async fn suggestions(State(app): AppState, Path(id): Path<String>) -> Answer<Vec<Suggestion>> {
    app.recommender.suggestions(&video_id(&id)?).await.map(Json)
}

async fn radio(
    State(app): AppState,
    Path((from, id)): Path<(String, String)>,
) -> Answer<Vec<Suggestion>> {
    match from.as_str() {
        "artist" => app.recommender.artist_radio(&id).await.map(Json),
        "playlist" => app.recommender.playlist_radio(&id).await.map(Json),
        "list" => {
            let list =
                SongList::parse(&id).ok_or_else(|| Error::missing("Nothing to start from"))?;
            app.recommender.list_radio(list).await.map(Json)
        }
        _ => Err(Error::bad("radio source")),
    }
}

async fn favourite_artists(State(app): AppState) -> Answer<Vec<ArtistSummary>> {
    let picked = app.taste.picks()?.unwrap_or_default().artists;
    app.db.read(|c| stats::favourite_artists(c, picked)).map(Json)
}

async fn stats(State(app): AppState, Path(range): Path<String>) -> Answer<stats::Stats> {
    let range = StatsRange::parse(&range).ok_or_else(|| Error::bad("range"))?;
    app.db.read(|c| stats::stats(c, range, now_ms())).map(Json)
}

async fn day_stats(State(app): AppState, Path(day): Path<String>) -> Answer<stats::DayStats> {
    let day = stats::parse_day(&day).ok_or_else(|| Error::bad("day"))?;
    app.db.read(|c| stats::day_stats(c, day)).map(Json)
}

type KaraokeSetup = karaoke::Each<karaoke::Setup>;

async fn karaoke_setup(State(app): AppState) -> Answer<KaraokeSetup> {
    app.karaoke.setup().map(Json)
}

/// The model itself, for the page to run.
async fn karaoke_model(
    State(app): AppState,
    Path(voices): Path<Voices>,
    headers: HeaderMap,
) -> Result<Response> {
    let missing = || Error::missing("The model isn't downloaded");
    let file = app.karaoke.of(voices).model_file().ok_or_else(missing)?;
    serve_song(&file, &headers).await.ok_or_else(missing)
}

/// A body of this type makes a page from another site ask the server first, which it never allows.
/// It also keeps out what isn't the expected file.
fn typed(headers: &HeaderMap, kind: &str) -> Result<()> {
    let sent = headers.get(CONTENT_TYPE).and_then(|sent| sent.to_str().ok()).unwrap_or_default();
    let refused = || Error::Refused(StatusCode::UNSUPPORTED_MEDIA_TYPE, format!("Send {kind}"));
    sent.starts_with(kind).then_some(()).ok_or_else(refused)
}

async fn download_model(
    State(app): AppState,
    Path(voices): Path<Voices>,
    headers: HeaderMap,
) -> Result<(StatusCode, Json<KaraokeSetup>)> {
    typed(&headers, "application/json")?;
    app.karaoke.of(voices).download_model();
    Ok((StatusCode::ACCEPTED, Json(app.karaoke.setup()?)))
}

async fn remove_karaoke(State(app): AppState, Path(voices): Path<Voices>) -> Answer<KaraokeSetup> {
    app.karaoke.of(voices).remove_all()?;
    app.karaoke.setup().map(Json)
}

async fn instrumentals_made(State(app): AppState) -> Answer<Vec<karaoke::Made>> {
    app.karaoke.made().map(Json)
}

async fn instrumentals_ready(State(app): AppState, Query(asked): Query<Asked>) -> Json<Value> {
    let ids: Vec<_> = asked.ids.split(',').filter_map(TrackId::parse).take(MAX_ASKED).collect();
    Json(serde_json::json!(app.karaoke.ready(&ids)))
}

async fn clear_instrumentals(State(app): AppState) -> Answer<KaraokeSetup> {
    app.karaoke.clear_songs()?;
    app.karaoke.setup().map(Json)
}

async fn clear_instrumental(
    State(app): AppState,
    Path((voices, id)): Path<(Voices, String)>,
) -> Answer<KaraokeSetup> {
    app.karaoke.of(voices).clear_song(&track_id(&id)?);
    app.karaoke.setup().map(Json)
}

/// An instrumental the page made. The song it was made from rides in a header: the body is the sound.
async fn save_instrumental(
    State(app): AppState,
    Path((voices, id)): Path<(Voices, String)>,
    headers: HeaderMap,
    body: Body,
) -> Answer<KaraokeSetup> {
    let id = track_id(&id)?;
    typed(&headers, "audio/ogg")?;
    let track =
        headers.get("x-looptone-track").and_then(|track| track.to_str().ok()).unwrap_or_default();
    let track = parse_track(&json_in(&percent_decode_str(track).collect::<Vec<u8>>()));
    app.karaoke.of(voices).save(&id, body, track).await?;
    app.karaoke.setup().map(Json)
}

/// A song's instrumental, with byte ranges for seeking.
async fn instrumental(
    State(app): AppState,
    Path((id, voices)): Path<(String, Voices)>,
    headers: HeaderMap,
) -> Result<Response> {
    let missing = || Error::missing("No instrumental for this song yet");
    let file = app.karaoke.of(voices).file(&track_id(&id)?).ok_or_else(missing)?;
    serve_song(&file, &headers).await.ok_or_else(missing)
}

async fn yt_dlp_status(State(app): AppState) -> Json<tools::Status> {
    Json(app.tools.status().await)
}

async fn update_yt_dlp(State(app): AppState) -> Result<(StatusCode, Json<tools::Update>)> {
    let update = app.tools.update().await?;
    Ok((if update.ok { StatusCode::OK } else { StatusCode::CONFLICT }, Json(update)))
}

async fn about(State(app): AppState) -> Json<About> {
    Json(app.about.clone())
}

// ---------- 1-wave extended route handlers ----------

#[derive(Default, Deserialize)]
#[serde(default)]
struct ExtQuery {
    q: String,
    params: String,
    continuation: String,
    kind: String,
    url: String,
    shelf: String,
    page: u32,
    size: u32,
    offset: u32,
    path: String,
    name: String,
}

async fn home_feed(State(app): AppState, Query(q): Query<ExtQuery>) -> Answer<HomeFeed> {
    let params = (!q.params.is_empty()).then_some(q.params.as_str());
    let cont = (!q.continuation.is_empty()).then_some(q.continuation.as_str());
    app.catalog.home(params, cont).await.map(Json)
}

async fn explore_feed(State(app): AppState) -> Answer<ExploreFeed> {
    app.catalog.explore().await.map(Json)
}

async fn new_releases(State(app): AppState) -> Answer<ListingPage> {
    app.catalog.new_releases().await.map(Json)
}

async fn moods(State(app): AppState) -> Answer<Vec<MoodSection>> {
    app.catalog.moods().await.map(Json)
}

async fn listing(
    State(app): AppState,
    Path(id): Path<String>,
    Query(q): Query<ExtQuery>,
) -> Answer<ListingPage> {
    let params = (!q.params.is_empty()).then_some(q.params.as_str());
    app.catalog.listing(&id, params).await.map(Json)
}

async fn search_suggest(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<SearchSuggestions> {
    if q.q.trim().is_empty() {
        return Ok(Json(SearchSuggestions { queries: Vec::new(), hits: Vec::new() }));
    }
    app.catalog.suggest(q.q.trim()).await.map(Json)
}

async fn search_tabbed(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<TabbedSearchResults> {
    let kind = SearchKind::parse(&q.kind);
    let cont = (!q.continuation.is_empty()).then_some(q.continuation.as_str());
    if q.q.trim().is_empty() && cont.is_none() {
        return Err(Error::Refused(StatusCode::BAD_REQUEST, "Missing q".into()));
    }
    app.catalog.search_tabbed(q.q.trim(), kind, cont).await.map(Json)
}

async fn import_external(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<ExternalImportPreview> {
    import::preview_external(&app.catalog, &app.http, &q.url).await.map(Json)
}

async fn import_text(State(app): AppState, body: Bytes) -> Answer<ExternalImportPreview> {
    let v = json_in(&body);
    let name = v["name"].as_str().unwrap_or("Imported Playlist");
    let content = v["content"].as_str().unwrap_or_default();
    import::preview_text(&app.catalog, name, content).await.map(Json)
}

async fn stream_info(State(app): AppState, Path(id): Path<String>) -> Answer<StreamInfo> {
    let id = track_id(&id)?;
    if id.is_local() {
        let ext = app
            .local
            .file(&id)?
            .and_then(|p| p.extension().map(|e| e.to_string_lossy().to_uppercase()))
            .unwrap_or_else(|| "FILE".into());
        let lossless = matches!(ext.as_str(), "FLAC" | "WAV" | "ALAC" | "AIFF" | "APE" | "WV");
        return Ok(Json(StreamInfo {
            codec: ext,
            bitrate_kbps: 0,
            mime_type: "audio/local".into(),
            lossless,
            source: "local".into(),
        }));
    }
    if id.is_radio() {
        return Ok(Json(StreamInfo {
            codec: "LIVE".into(),
            bitrate_kbps: 0,
            mime_type: "audio/mpeg".into(),
            lossless: false,
            source: "radio".into(),
        }));
    }
    if id.is_archive() {
        let (_, mime) = get_source_url(&app.db, id.as_str())?.unwrap_or_default();
        let lossless = mime.contains("flac");
        return Ok(Json(StreamInfo {
            codec: if lossless { "FLAC" } else { "MP3" }.into(),
            bitrate_kbps: 0,
            mime_type: mime,
            lossless,
            source: "archive".into(),
        }));
    }
    if id.is_server() {
        return Ok(Json(StreamInfo {
            codec: "RAW".into(),
            bitrate_kbps: 0,
            mime_type: "audio/raw".into(),
            lossless: true,
            source: "server".into(),
        }));
    }
    let vid = id.video().ok_or_else(|| Error::bad("track id"))?;
    app.streams.info(&vid).await.map(Json)
}

async fn radio_search(
    State(app): AppState,
    Query(query): Query<RadioQuery>,
) -> Answer<Vec<RadioStation>> {
    app.radio.search(&query).await.map(Json)
}

async fn radio_saved(State(app): AppState) -> Answer<Vec<RadioStation>> {
    app.radio.saved().map(Json)
}

async fn radio_save(State(app): AppState, body: Bytes) -> Result<StatusCode> {
    let station: RadioStation = serde_json::from_slice(&body).map_err(|_| Error::bad("station"))?;
    app.radio.save(&station)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn radio_remove(State(app): AppState, Path(id): Path<String>) -> Result<StatusCode> {
    app.radio.remove(&id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn concerts_browse(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<Vec<ConcertSummary>> {
    let shelf = if q.shelf.is_empty() { "loved" } else { q.shelf.as_str() };
    let search = (!q.q.trim().is_empty()).then_some(q.q.trim());
    app.concerts.browse(shelf, search, q.page.max(1)).await.map(Json)
}

async fn concert_detail(State(app): AppState, Path(id): Path<String>) -> Answer<ConcertDetail> {
    app.concerts.detail(&id).await.map(Json)
}

async fn server_config(State(app): AppState) -> Answer<SubsonicConfig> {
    app.subsonic.public_config().map(Json)
}

async fn server_save_config(State(app): AppState, body: Bytes) -> Answer<SubsonicConfig> {
    let cfg: SubsonicConfig =
        serde_json::from_slice(&body).map_err(|_| Error::bad("server config"))?;
    app.subsonic.save_config(cfg).map(Json)
}

async fn server_clear_config(State(app): AppState) -> Result<StatusCode> {
    app.subsonic.clear_config()?;
    Ok(StatusCode::NO_CONTENT)
}

async fn server_ping(State(app): AppState) -> Answer<Value> {
    let ok = app.subsonic.ping().await?;
    Ok(Json(serde_json::json!({ "ok": ok })))
}

async fn server_albums(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<Vec<SubsonicAlbum>> {
    let kind = if q.kind.is_empty() { "newest" } else { q.kind.as_str() };
    let size = if q.size == 0 { 30 } else { q.size };
    app.subsonic.album_list(kind, size, q.offset).await.map(Json)
}

async fn server_album(State(app): AppState, Path(id): Path<String>) -> Answer<SubsonicAlbumDetail> {
    app.subsonic.album(&id).await.map(Json)
}

async fn server_search(State(app): AppState, Query(q): Query<ExtQuery>) -> Answer<SubsonicSearch> {
    app.subsonic.search(q.q.trim()).await.map(Json)
}

async fn server_cover(State(app): AppState, Path(id): Path<String>) -> Result<Response> {
    let (bytes, mime) = app.subsonic.cover(&id, 512).await?;
    let mut headers = HeaderMap::new();
    if let Ok(ct) = HeaderValue::from_str(&mime) {
        headers.insert(CONTENT_TYPE, ct);
    }
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("private, max-age=86400"));
    Ok((StatusCode::OK, headers, bytes).into_response())
}

async fn autoeq_search(
    State(app): AppState,
    Query(q): Query<ExtQuery>,
) -> Answer<Vec<AutoEqHeadphone>> {
    app.autoeq.search(&q.q).await.map(Json)
}

async fn autoeq_curve(State(app): AppState, Query(q): Query<ExtQuery>) -> Answer<AutoEqCurve> {
    app.autoeq.curve(&q.path, &q.name).await.map(Json)
}

async fn sponsorblock_segments(
    State(app): AppState,
    Path(id): Path<String>,
) -> Answer<Vec<SkipSegment>> {
    sponsorblock::fetch_segments(&app.http, &id).await.map(Json)
}

#[derive(Deserialize)]
struct TokenBody {
    #[serde(default)]
    token: String,
}

async fn listenbrainz_status(State(app): AppState) -> Answer<ListenBrainzConfig> {
    app.listenbrainz.status().await.map(Json)
}

async fn listenbrainz_save_token(
    State(app): AppState,
    Json(body): Json<TokenBody>,
) -> Result<StatusCode> {
    app.listenbrainz.save_token(&body.token)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn listenbrainz_scrobble(
    State(app): AppState,
    Json(body): Json<ScrobbleRequest>,
) -> Result<StatusCode> {
    app.listenbrainz.submit(&body).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn lyrics_translate(
    State(app): AppState,
    Json(body): Json<TranslateRequest>,
) -> Answer<TranslateResponse> {
    translate::translate(&app.http, &body).await.map(Json)
}

#[derive(Deserialize)]
struct ArtistImageQuery {
    #[serde(default)]
    artist: String,
}

async fn artist_image(
    State(app): AppState,
    Query(q): Query<ArtistImageQuery>,
) -> Answer<Option<WikimediaImage>> {
    wikimedia::search_artist_image(&app.http, &q.artist).await.map(Json)
}

#[derive(Deserialize)]
struct DohQuery {
    #[serde(default)]
    host: String,
    #[serde(rename = "type", default)]
    record_type: String,
}

async fn doh_resolve(State(app): AppState, Query(q): Query<DohQuery>) -> Answer<DohResult> {
    doh::resolve(&app.http, &q.host, &q.record_type).await.map(Json)
}

async fn cast_devices() -> Json<Vec<CastDevice>> {
    // On Android, native NsdManager (CastFinder.kt) handles discovery without raw port-5353 sockets.
    #[cfg(target_os = "android")]
    {
        return Json(Vec::new());
    }
    #[cfg(not(target_os = "android"))]
    {
        let devices = tokio::task::spawn_blocking(|| {
            cast::discover_devices(std::time::Duration::from_millis(1800))
        })
        .await
        .unwrap_or_default();
        Json(devices)
    }
}

async fn cast_status(State(app): AppState) -> Json<CastStatus> {
    Json(app.cast.status().await)
}

async fn cast_connect(State(app): AppState, Json(target): Json<CastTarget>) -> Answer<CastStatus> {
    app.cast.connect(target, app.http.clone()).await.map(Json).map_err(Error::failed)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CastLoadByTrack {
    track_id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    artist: String,
    #[serde(default)]
    album: String,
    #[serde(default)]
    artwork_url: String,
    #[serde(default)]
    position_ms: u64,
}

async fn cast_load(State(app): AppState, Json(req): Json<CastLoadByTrack>) -> Answer<CastStatus> {
    // Resolve direct stream URL for external sources (radio/archive/server) or YouTube.
    let raw_id = req.track_id.strip_prefix("yt:").unwrap_or(&req.track_id);
    let (url, content_type) =
        if let Some((direct_url, mime)) = get_source_url(&app.db, &req.track_id).ok().flatten() {
            let ct = if mime.is_empty() { "audio/mpeg".to_string() } else { mime };
            (direct_url, ct)
        } else if let Some(vid) = VideoId::parse(raw_id) {
            let url = app.streams.link(&vid, StreamKind::Audio).await?;
            let ct = if url.contains("mime=audio%2Fmp4") || url.contains("mime=audio/mp4") {
                "audio/mp4".to_string()
            } else {
                "audio/webm".to_string()
            };
            (url, ct)
        } else {
            return Err(Error::missing(
                "Local files require LAN streaming; try a YouTube or radio track first.",
            ));
        };

    app.cast
        .load(CastLoadRequest {
            url,
            content_type,
            title: req.title,
            artist: req.artist,
            album: req.album,
            artwork_url: req.artwork_url,
            position_ms: req.position_ms,
        })
        .await
        .map(Json)
        .map_err(Error::failed)
}

async fn cast_control(
    State(app): AppState,
    Json(req): Json<CastControlRequest>,
) -> Answer<CastStatus> {
    app.cast.control(req).await.map(Json).map_err(Error::failed)
}

async fn cast_disconnect(State(app): AppState) -> Json<CastStatus> {
    app.cast.disconnect().await;
    Json(app.cast.status().await)
}

async fn tinyasr_status(State(app): AppState) -> Json<TinyAsrStatus> {
    Json(app.tinyasr.status())
}

async fn tinyasr_download(State(app): AppState) -> Answer<TinyAsrStatus> {
    app.tinyasr.download().await.map(Json)
}

async fn tinyasr_remove(State(app): AppState) -> Answer<TinyAsrStatus> {
    app.tinyasr.remove().map(Json)
}

async fn clear_history(State(app): AppState) -> Result<StatusCode> {
    app.db.write(|c| {
        c.execute("DELETE FROM plays", [])?;
        Ok(())
    })?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testing::{app, id, page, read, song, until};
    use serde_json::json;

    #[tokio::test]
    async fn search_gives_songs_and_artists() {
        let s = app().await;
        s.youtube.page("search", "EgWKAQIIAQ", page::search(vec![page::song_row(&song(1, "A"))]));
        s.youtube.page(
            "search",
            "EgWKAQIgAQ",
            page::search(vec![page::artist_row("UC1", "Mock Artist")]),
        );
        let found = s.get("/api/search?q=%20mock%20song").await;
        assert_eq!(found["songs"], json!([song(1, "A")]));
        assert_eq!(
            found["artists"],
            json!([{ "id": "UC1", "name": "Mock Artist", "artworkUrl": "" }])
        );
        // The search for the top result failed, which costs nothing else.
        assert_eq!(found["topArtist"], Value::Null);
        assert_eq!(s.youtube.tube().asked[0].1["query"], "mock song");

        s.youtube.page("search", "mock song", page::top_result("UC1", "Mock Artist", "ARTIST"));
        let found = s.get("/api/search?q=mock%20song").await;
        assert_eq!(found["songs"], json!([song(1, "A")]));
        assert_eq!(found["topArtist"], found["artists"][0]);
        assert_eq!(s.status(Method::GET, "/api/search?q=%20", Value::Null).await, 400);
    }

    #[tokio::test]
    async fn a_page_youtube_does_not_have_says_so() {
        let s = app().await;
        s.youtube.page("next", "video_00001", json!({}));
        let gone = s.send(Method::GET, "/api/song/video_00001", &[], "").await;
        assert_eq!(gone.status(), 404);
        assert_eq!(json_in(&read(gone).await)["problem"], "no-song");
        for (path, status) in [
            ("/api/song/bad", 400),
            ("/api/up-next/bad", 400),
            ("/api/loudness/bad", 400),
            ("/api/suggestions/bad", 400),
            ("/api/lyrics/bad", 400),
            ("/api/artist/bad", 400),
            ("/api/album/MPRE1", 502),
            ("/api/radio/song/video_00001", 400),
            ("/api/radio/playlist/none", 404),
            ("/api/radio/list/mixes", 404),
            ("/api/radio/list/liked", 200),
            ("/api/stats/decade", 400),
            ("/api/stats/day/2026-02-30", 400),
            ("/api/import/preview?url=https://example.test/", 400),
            ("/api/nothing", 404),
        ] {
            assert_eq!(s.status(Method::GET, path, Value::Null).await, status, "{path}");
        }
    }

    #[tokio::test]
    async fn a_stream_passes_the_range_on_and_a_refused_link_is_made_again() {
        let mut s = app().await;
        s.youtube.put(1, b"0123456789");
        s.youtube.refuse(403, 1);
        // The same network would refuse a second direct link too, so yt-dlp makes it.
        let mut runs = std::mem::replace(&mut s.runs, tokio::sync::mpsc::unbounded_channel().1);
        let s = &s;
        let ask = |range: &'static str| async move {
            s.send(Method::GET, "/stream/video_00001", &[("range", range)], "").await
        };
        let link = format!("{}/media/video_00001?yt-dlp", s.youtube.base);
        let ended = async { runs.recv().await.unwrap().end(&link) };
        let (part, ()) = tokio::join!(ask("bytes=2-4"), ended);
        assert_eq!(
            (part.status().as_u16(), &part.headers()[CONTENT_RANGE]),
            (206, &"bytes 2-4/10".parse().unwrap())
        );
        assert_eq!(part.headers()[CACHE_CONTROL], "no-store");
        assert_eq!(read(part).await, b"234");
        assert_eq!(read(ask("bytes=9-").await).await, b"9");
        let whole = s.send(Method::GET, "/stream/video_00001", &[], "").await;
        assert_eq!(read(whole).await, b"0123456789");
        assert_eq!(s.youtube.tube().ranges, ["bytes=2-4", "bytes=2-4", "bytes=9-", "bytes=0-"]);
        assert_eq!(s.get("/api/loudness/video_00001").await, json!({ "loudnessDb": -3.5 }));
        assert_eq!(
            read(s.send(Method::GET, "/video/video_00001", &[], "").await).await,
            b"0123456789"
        );
        assert_eq!(s.status(Method::GET, "/stream/local:0123456789abcdef", Value::Null).await, 404);
        assert_eq!(s.status(Method::GET, "/stream/bad", Value::Null).await, 400);
    }

    #[tokio::test]
    async fn prefetch_warms_up_songs_that_are_not_on_this_computer() {
        let s = app().await;
        (1..=5).for_each(|n| s.youtube.put(n, b"song"));
        s.app.downloads.request(&[song(1, "A")], false).unwrap();
        until(|| s.app.downloads.file(&id(1)).unwrap().is_some()).await;
        s.youtube.tube().asked.clear();
        let ids = json!([id(1), "bad", 7, id(2), id(3), id(4), id(5)]);
        assert_eq!(s.status(Method::POST, "/api/prefetch", json!({ "ids": ids })).await, 202);
        assert_eq!(
            s.status(Method::POST, "/api/prefetch", json!({ "ids": [id(5)], "guess": true })).await,
            202
        );
        until(|| s.youtube.tube().asked.len() == 4).await;
        let mut asked: Vec<_> =
            s.youtube.tube().asked.iter().map(|(_, body)| body["videoId"].clone()).collect();
        asked.sort_by_key(Value::to_string);
        assert_eq!(json!(asked), json!([id(2), id(3), id(4), id(5)]));
        assert_eq!(s.status(Method::POST, "/api/prefetch", Value::Null).await, 202);
    }

    #[tokio::test]
    async fn the_page_and_the_small_answers() {
        let s = app().await;
        let home = s.send(Method::GET, "/playlist/7", &[], "").await;
        assert_eq!(read(home).await, b"the page");
        let outside = s.send(Method::GET, "/%2e%2e/looptone.db", &[], "").await;
        assert_eq!(read(outside).await, b"the page");
        assert_eq!(s.status(Method::POST, "/playlist/7", Value::Null).await, 404);
        assert_eq!(s.get("/api/about").await["version"], "9.9.9");
        assert_eq!(s.get("/api/taste").await, Value::Null);
        let picks = json!({ "languages": ["malay"], "artists": [{ "id": "UC1", "name": "A", "artworkUrl": "" }] });
        assert_eq!(s.status(Method::PUT, "/api/taste", picks.clone()).await, 204);
        assert_eq!(s.status(Method::PUT, "/api/taste", json!({})).await, 400);
        assert_eq!(s.get("/api/taste").await, picks);
        assert_eq!(s.get("/api/favourite-artists").await, picks["artists"]);
        assert_eq!(s.get("/api/stats/week").await["plays"], 0);
        assert_eq!(s.get("/api/stats/day/2026-12-01").await["day"], "2026-12-01");
        assert_eq!(s.get("/api/lyrics/video_00001").await, json!({ "kind": "offline" }));
    }

    #[tokio::test]
    async fn an_instrumental_is_sent_as_ogg_then_streams() {
        let s = app().await;
        let path = "/api/karaoke/all/songs/video_00001";
        let put = |kind: &'static str, body: &'static str| {
            let track = percent_encoding::utf8_percent_encode(
                &json!(Track { title: "Mock Söng".into(), ..song(1, "A") }).to_string(),
                percent_encoding::NON_ALPHANUMERIC,
            )
            .to_string();
            let s = &s;
            async move {
                let headers = [("content-type", kind), ("x-looptone-track", track.as_str())];
                s.send(Method::PUT, path, &headers, body).await.status().as_u16()
            }
        };
        assert_eq!(put("text/plain", "OggS mock").await, 415);
        assert_eq!(put("audio/ogg", "<html>").await, 400);
        assert_eq!(put("audio/ogg", "OggS mock").await, 200);
        let made = s.get("/api/karaoke/made").await;
        assert_eq!(
            (&made[0]["track"]["title"], &made[0]["bytes"]),
            (&json!("Mock Söng"), &json!(9))
        );
        let ready = s.get("/api/karaoke/songs?ids=video_00001,video_00002,bad").await;
        assert_eq!(ready, json!({ "video_00001": ["all"] }));
        let served = s.send(Method::GET, "/stream/video_00001/karaoke/all", &[], "").await;
        assert_eq!(served.headers()[CONTENT_TYPE], "audio/ogg");
        assert_eq!(
            s.status(Method::GET, "/stream/video_00002/karaoke/all", Value::Null).await,
            404
        );
        assert_eq!(
            s.status(Method::GET, "/stream/video_00001/karaoke/lead", Value::Null).await,
            404
        );
        assert_eq!(s.status(Method::GET, "/api/karaoke/lead/model", Value::Null).await, 404);
        assert_eq!(s.status(Method::GET, "/api/karaoke/nobody/model", Value::Null).await, 400);
        assert_eq!(s.send(Method::POST, "/api/karaoke/lead/model", &[], "").await.status(), 415);
        assert_eq!(s.ok(Method::DELETE, path, Value::Null).await["all"]["songs"], 0);
        let missing = json!({ "model": { "state": "missing" }, "songs": 0, "bytes": 0 });
        let missing = json!({ "all": missing, "lead": missing });
        assert_eq!(s.ok(Method::DELETE, "/api/karaoke/songs", Value::Null).await, missing);
        assert_eq!(s.ok(Method::DELETE, "/api/karaoke/all/model", Value::Null).await, missing);
    }
}
