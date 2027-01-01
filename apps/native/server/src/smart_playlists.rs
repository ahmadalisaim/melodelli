//! Saved smart-playlist definitions. Their tracks are derived from local library metadata only.
use std::collections::HashMap;

use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, patch};
use axum::{Json, Router};
use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::app::{json_in, Answer, AppState, Shared};
use crate::db::now_ms;
use crate::error::{Error, Result};
use crate::library::{all, first, tracks};
use crate::rank::{DAY_MS, SKIP_MS};
use crate::types::{Track, TrackId};

const MAX_PAGE: usize = 50;
const MAX_RULE: usize = 200;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Kind {
    MostPlayed,
    RecentlyAdded,
    ForgottenFavorites,
}

impl Kind {
    fn as_str(self) -> &'static str {
        match self {
            Self::MostPlayed => "mostPlayed",
            Self::RecentlyAdded => "recentlyAdded",
            Self::ForgottenFavorites => "forgottenFavorites",
        }
    }

    fn from_str(raw: &str) -> rusqlite::Result<Self> {
        match raw {
            "mostPlayed" => Ok(Self::MostPlayed),
            "recentlyAdded" => Ok(Self::RecentlyAdded),
            "forgottenFavorites" => Ok(Self::ForgottenFavorites),
            _ => Err(rusqlite::Error::InvalidQuery),
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct Rule {
    kind: Kind,
    days: u32,
    limit: usize,
}

impl Rule {
    fn valid(self) -> bool {
        matches!(self.days, 7 | 30 | 90 | 365) && (25..=MAX_RULE).contains(&self.limit)
    }
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Draft {
    name: String,
    rule: Rule,
}

fn name(raw: &str) -> Option<&str> {
    let name = raw.trim();
    (!name.is_empty() && name.encode_utf16().count() <= 200).then_some(name)
}

impl Draft {
    fn parse(value: Value) -> Result<Self> {
        let mut draft: Draft =
            serde_json::from_value(value).map_err(|_| Error::bad("smart playlist"))?;
        draft.name = name(&draft.name).ok_or_else(|| Error::bad("name"))?.to_owned();
        if !draft.rule.valid() {
            return Err(Error::bad("smart playlist rule"));
        }
        Ok(draft)
    }
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Definition {
    id: String,
    name: String,
    rule: Rule,
    created_at: i64,
    updated_at: i64,
}

fn id_valid(id: &str) -> bool {
    Uuid::parse_str(id).is_ok_and(|parsed| parsed.to_string() == id)
}

fn row(r: &Row<'_>) -> rusqlite::Result<Definition> {
    Ok(Definition {
        id: r.get(0)?,
        name: r.get(1)?,
        rule: Rule {
            kind: Kind::from_str(&r.get::<_, String>(2)?)?,
            days: r.get(3)?,
            limit: r.get(4)?,
        },
        created_at: r.get(5)?,
        updated_at: r.get(6)?,
    })
}

pub fn definitions(c: &Connection) -> Result<Vec<Definition>> {
    all(
        c,
        "SELECT id,name,kind,days,track_limit,created_at,updated_at
        FROM smart_playlists ORDER BY created_at DESC,id",
        [],
        row,
    )
}

fn definition(c: &Connection, id: &str) -> Result<Definition> {
    if !id_valid(id) {
        return Err(Error::bad("smart playlist id"));
    }
    first(
        c,
        "SELECT id,name,kind,days,track_limit,created_at,updated_at
        FROM smart_playlists WHERE id=?1",
        [id],
        row,
    )?
    .ok_or_else(|| Error::missing("Smart playlist not found"))
}

fn insert(c: &Connection, def: &Definition) -> Result<usize> {
    Ok(c.prepare_cached(
        "INSERT INTO smart_playlists (id,name,kind,days,track_limit,created_at,updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7) ON CONFLICT(id) DO NOTHING",
    )?
    .execute(params![
        def.id,
        def.name,
        def.rule.kind.as_str(),
        def.rule.days,
        def.rule.limit,
        def.created_at,
        def.updated_at
    ])?)
}

fn create(c: &Connection, draft: Draft, now: i64) -> Result<Definition> {
    let def = Definition {
        id: Uuid::new_v4().to_string(),
        name: draft.name,
        rule: draft.rule,
        created_at: now,
        updated_at: now,
    };
    if insert(c, &def)? != 1 {
        return Err(Error::failed("Could not create smart playlist"));
    }
    Ok(def)
}

fn update(c: &Connection, id: &str, draft: Draft, now: i64) -> Result<Definition> {
    let old = definition(c, id)?;
    let updated = now.max(old.updated_at);
    c.prepare_cached(
        "UPDATE smart_playlists SET name=?2,kind=?3,days=?4,track_limit=?5,updated_at=?6 WHERE id=?1",
    )?.execute(params![id, draft.name, draft.rule.kind.as_str(), draft.rule.days, draft.rule.limit, updated])?;
    definition(c, id)
}

fn remove(c: &Connection, id: &str) -> Result<()> {
    definition(c, id)?;
    c.prepare_cached("DELETE FROM smart_playlists WHERE id=?1")?.execute([id])?;
    Ok(())
}

/// Additive, idempotent restore; invalid definitions are skipped just as malformed regular
/// playlist entries are. Existing definitions are never overwritten by a backup.
pub fn restore(c: &Connection, values: &[Value]) -> Result<usize> {
    let mut count = 0;
    for value in values {
        let Ok(mut def) = serde_json::from_value::<Definition>(value.clone()) else {
            continue;
        };
        let Some(trimmed) = name(&def.name) else {
            continue;
        };
        if !id_valid(&def.id)
            || !def.rule.valid()
            || def.created_at < 0
            || def.updated_at < def.created_at
        {
            continue;
        }
        def.name = trimmed.to_owned();
        count += insert(c, &def)?;
    }
    Ok(count)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TrackPage {
    tracks: Vec<Track>,
    next_offset: Option<usize>,
}

/// Evaluate a bounded page on demand. Order ties by stored id for each database snapshot.
/// No source, download, playback or external request is needed to evaluate any rule.
fn evaluate(
    c: &Connection,
    id: &str,
    offset: usize,
    page_limit: usize,
    now: i64,
) -> Result<TrackPage> {
    let r = definition(c, id)?.rule;
    let remaining = r.limit.saturating_sub(offset);
    if remaining == 0 {
        return Ok(TrackPage { tracks: Vec::new(), next_offset: None });
    }
    let take = remaining.min(page_limit);
    let probe = remaining.min(take + 1);
    let since = now.saturating_sub(i64::from(r.days) * DAY_MS);
    let mut ids: Vec<TrackId>=match r.kind {
        Kind::MostPlayed => all(c,
            "SELECT track_id FROM plays
             WHERE played_at>=?1 AND played_at<=?2 AND (ended=1 OR ms_listened>=?3)
             GROUP BY track_id ORDER BY count(*) DESC,max(played_at) DESC,track_id
             LIMIT ?4 OFFSET ?5",
            params![since,now,SKIP_MS,probe,offset], |r|r.get(0))?,
        Kind::RecentlyAdded => all(c,
            "SELECT track_id FROM (
                SELECT track_id,at AS added FROM feedback WHERE kind='like' AND at BETWEEN ?1 AND ?2
                UNION ALL SELECT track_id,added_at AS added FROM playlist_tracks WHERE added_at BETWEEN ?1 AND ?2
                UNION ALL SELECT track_id,saved_at AS added FROM downloads WHERE path IS NOT NULL AND saved_at BETWEEN ?1 AND ?2
                UNION ALL SELECT track_id,found_at AS added FROM local_files WHERE found_at BETWEEN ?1 AND ?2
             ) GROUP BY track_id ORDER BY max(added) DESC,track_id LIMIT ?3 OFFSET ?4",
            params![since,now,probe,offset], |r|r.get(0))?,
        Kind::ForgottenFavorites => all(c,
            "SELECT f.track_id FROM feedback f WHERE f.kind='like' AND f.at<=?1
             AND NOT EXISTS (SELECT 1 FROM plays p WHERE p.track_id=f.track_id
                 AND p.played_at BETWEEN ?1 AND ?2 AND (p.ended=1 OR p.ms_listened>=?3))
             ORDER BY f.at,f.track_id LIMIT ?4 OFFSET ?5",
            params![since,now,SKIP_MS,probe,offset], |r|r.get(0))?,
    };
    let next_offset = (ids.len() > take).then_some(offset + take);
    ids.truncate(take);
    Ok(TrackPage { tracks: tracks(c, &ids)?, next_offset })
}

fn page_in(
    query: &HashMap<String, String>,
    key: &str,
    default: usize,
    min: usize,
    max: usize,
) -> Result<usize> {
    let Some(value) = query.get(key) else {
        return Ok(default);
    };
    if value.is_empty() || value.len() > 3 || !value.bytes().all(|b| b.is_ascii_digit()) {
        return Err(Error::bad(key));
    }
    let parsed = value.parse::<usize>().map_err(|_| Error::bad(key))?;
    (min..=max).contains(&parsed).then_some(parsed).ok_or_else(|| Error::bad(key))
}

pub fn routes() -> Router<Shared> {
    Router::new()
        .route("/smart-playlists", get(list_route).post(create_route))
        .route("/smart-playlists/{id}", patch(update_route).delete(delete_route))
        .route("/smart-playlists/{id}/tracks", get(tracks_route))
}
async fn list_route(State(app): AppState) -> Answer<Vec<Definition>> {
    app.db.read(definitions).map(Json)
}
async fn create_route(State(app): AppState, body: Bytes) -> Result<(StatusCode, Json<Definition>)> {
    let draft = Draft::parse(json_in(&body))?;
    app.db.write(|c| create(c, draft, now_ms())).map(|value| (StatusCode::CREATED, Json(value)))
}
async fn update_route(
    State(app): AppState,
    Path(id): Path<String>,
    body: Bytes,
) -> Answer<Definition> {
    let draft = Draft::parse(json_in(&body))?;
    app.db.write(|c| update(c, &id, draft, now_ms())).map(Json)
}
async fn delete_route(State(app): AppState, Path(id): Path<String>) -> Result<StatusCode> {
    app.db.write(|c| remove(c, &id)).map(|()| StatusCode::NO_CONTENT)
}
async fn tracks_route(
    State(app): AppState,
    Path(id): Path<String>,
    Query(query): Query<HashMap<String, String>>,
) -> Answer<TrackPage> {
    let offset = page_in(&query, "offset", 0, 0, MAX_RULE)?;
    let limit = page_in(&query, "limit", MAX_PAGE, 1, MAX_PAGE)?;
    app.db.read(|c| evaluate(c, &id, offset, limit, now_ms())).map(Json)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;
    use crate::library;
    use crate::testing::{app, id, song, TempFolder};
    use crate::types::PlayReport;
    use axum::http::Method;
    use serde_json::json;

    const NOW: i64 = 1000 * DAY_MS;
    fn draft(kind: Kind, limit: usize) -> Draft {
        Draft { name: "Synthetic smart playlist".into(), rule: Rule { kind, days: 30, limit } }
    }
    fn play(c: &Connection, n: usize, run: usize, at: i64, ms: i64, ended: bool) -> Result<()> {
        library::record_play(
            c,
            &format!("synthetic-play-{run}"),
            &PlayReport {
                track: song(n, "A"),
                played_at: at,
                ms_listened: ms,
                position_ms: ms,
                ended,
            },
        )
    }
    fn ids(page: TrackPage) -> Vec<TrackId> {
        page.tracks.into_iter().map(|t| t.id).collect()
    }

    #[test]
    fn definitions_persist_across_open_and_delete_without_affecting_regular_playlists() {
        let folder = TempFolder::new();
        let db_path = folder.path("smart.sqlite");
        let (def, ordinary) = {
            let db = Db::open(&db_path).unwrap();
            db.write(|c| {
                let ordinary =
                    library::create_playlist(c, Some("Ordinary"), &[song(1, "A")], None, NOW)?;
                let def = create(c, draft(Kind::MostPlayed, 100), NOW)?;
                assert_eq!(definitions(c)?, vec![def.clone()]);
                Ok((def, ordinary))
            })
            .unwrap()
        };
        let db = Db::open(&db_path).unwrap();
        db.write(|c| {
            assert_eq!(definition(c, &def.id)?, def);
            let mut changed = draft(Kind::RecentlyAdded, 25);
            changed.name = "Edited".into();
            let changed = update(c, &def.id, changed, NOW + 1)?;
            assert_eq!(changed.created_at, def.created_at);
            assert_eq!(changed.updated_at, NOW + 1);
            assert_eq!(changed.rule.kind, Kind::RecentlyAdded);
            remove(c, &def.id)?;
            assert!(definition(c, &def.id).is_err());
            assert_eq!(library::playlist(c, &ordinary.summary.id)?.tracks[0].track.id, id(1));
            Ok(())
        })
        .unwrap();
    }

    #[test]
    fn rules_select_only_local_metadata_with_deterministic_ties_and_cutoffs() {
        let db = Db::in_memory();
        db.write(|c|{
            let since=NOW-30*DAY_MS;
            for n in 1..=6 {library::like(c,&song(n,"A"),Some(since-1))?;}
            // Equal plays and times: ascending ID. A short play ending naturally counts;
            // skip-only and future plays do not. Exact cutoff counts as within period.
            play(c,2,1,since,1,true)?;
            play(c,1,2,since,30_000,false)?;
            play(c,2,3,NOW-1,30_000,false)?;
            play(c,1,4,NOW-1,30_000,false)?;
            play(c,3,5,NOW-1,29_999,false)?;
            play(c,4,6,NOW+1,60_000,true)?;
            play(c,5,7,since-1,60_000,true)?;
            let most=create(c,draft(Kind::MostPlayed,25),NOW)?;
            assert_eq!(ids(evaluate(c,&most.id,0,50,NOW)?),[id(1),id(2)]);
            let forgotten=create(c,draft(Kind::ForgottenFavorites,25),NOW)?;
            assert_eq!(ids(evaluate(c,&forgotten.id,0,50,NOW)?),[id(3),id(4),id(5),id(6)]);
            library::like(c,&song(7,"A"),Some(NOW-1))?;
            let ordinary=library::create_playlist(c,Some("Ordinary"),&[song(7,"A"),song(8,"A")],None,NOW)?;
            assert_eq!(ordinary.tracks.len(),2);
            library::save_track(c,&song(9,"A"))?;
            c.execute("INSERT INTO downloads(track_id,requested_at,path,bytes,saved_at) VALUES(?1,?2,'synthetic',1,?2)",params![id(9),NOW-1])?;
            library::save_track(c,&song(10,"A"))?;
            c.execute("INSERT INTO local_files(track_id,path,folder,bytes,modified_at,found_at) VALUES(?1,'synthetic path','synthetic',1,?2,?2)",params![id(10),NOW-2])?;
            library::save_track(c,&song(11,"A"))?;
            c.execute("INSERT INTO downloads(track_id,requested_at) VALUES(?1,?2)",params![id(11),NOW])?;
            let recent=create(c,draft(Kind::RecentlyAdded,25),NOW)?;
            assert_eq!(ids(evaluate(c,&recent.id,0,50,NOW)?),[id(7),id(8),id(9),id(10)]);
            library::delete_playlist(c,&ordinary.summary.id)?;
            assert_eq!(ids(evaluate(c,&recent.id,0,50,NOW)?),[id(7),id(9),id(10)]);
            Ok(())
        }).unwrap();
    }

    #[test]
    fn pages_respect_rule_limit_and_empty_results() {
        let db = Db::in_memory();
        db.write(|c| {
            let smart = create(c, draft(Kind::RecentlyAdded, 60), NOW)?;
            let empty = evaluate(c, &smart.id, 0, 50, NOW)?;
            assert!(empty.tracks.is_empty());
            assert_eq!(empty.next_offset, None);
            for n in 1..=100 {
                library::like(c, &song(n, "A"), Some(NOW - n as i64))?;
            }
            let first = evaluate(c, &smart.id, 0, 50, NOW)?;
            assert_eq!(first.next_offset, Some(50));
            let second = evaluate(c, &smart.id, 50, 50, NOW)?;
            assert_eq!(second.next_offset, None);
            assert_eq!(
                ids(first).into_iter().chain(ids(second)).collect::<Vec<_>>(),
                (1..=60).map(id).collect::<Vec<_>>()
            );
            assert!(evaluate(c, &smart.id, 60, 50, NOW)?.tracks.is_empty());
            Ok(())
        })
        .unwrap();
    }

    #[tokio::test]
    async fn routes_validate_rules_and_restore_backup_additively() {
        let s = app().await;
        let path = "/api/smart-playlists";
        let valid =
            json!({"name":"  My rule  ","rule":{"kind":"mostPlayed","days":30,"limit":100}});
        let made = s.ok(Method::POST, path, valid.clone()).await;
        assert_eq!(made["name"], "My rule");
        assert_eq!(s.get(path).await, json!([made.clone()]));
        for bad in [
            json!({"name":" ","rule":{"kind":"mostPlayed","days":30,"limit":100}}),
            json!({"name":"X","rule":{"kind":"unknown","days":30,"limit":100}}),
            json!({"name":"X","rule":{"kind":"mostPlayed","days":8,"limit":100}}),
            json!({"name":"X","rule":{"kind":"mostPlayed","days":30,"limit":24}}),
            json!({"name":"X","rule":{"kind":"mostPlayed","days":30,"limit":201}}),
            json!({"name":"X","rule":{"kind":"mostPlayed","days":30.5,"limit":100}}),
            json!({"name":"X","rule":{"kind":"mostPlayed","days":30,"limit":100,"other":true}}),
        ] {
            assert_eq!(s.status(Method::POST, path, bad).await, 400);
        }
        let item = format!("{path}/{}", made["id"].as_str().unwrap());
        for query in ["limit=0", "limit=51", "offset=201", "offset=-1", "limit=x"] {
            assert_eq!(
                s.status(Method::GET, &format!("{item}/tracks?{query}"), Value::Null).await,
                400
            );
        }
        assert_eq!(s.get(&format!("{item}/tracks")).await, json!({"tracks":[],"nextOffset":null}));
        let backup = s.get("/api/backup").await;
        assert_eq!(backup["smartPlaylists"], json!([made.clone()]));
        let changed = s
            .ok(
                Method::PATCH,
                &item,
                json!({"name":"Edited","rule":{"kind":"forgottenFavorites","days":7,"limit":25}}),
            )
            .await;
        assert_eq!(changed["createdAt"], made["createdAt"]);
        assert_eq!(changed["name"], "Edited");
        let merged = s.ok(Method::POST, "/api/backup/restore", backup.clone()).await;
        assert_eq!(merged["smartPlaylistsAdded"], 0);
        assert_eq!(s.get(path).await, json!([changed]));
        assert_eq!(s.status(Method::DELETE, &item, Value::Null).await, 204);
        assert_eq!(s.status(Method::GET, &format!("{item}/tracks"), Value::Null).await, 404);
        let merged = s.ok(Method::POST, "/api/backup/restore", backup).await;
        assert_eq!(merged["smartPlaylistsAdded"], 1);
        assert_eq!(s.get(path).await, json!([made]));
        s.ok(
            Method::POST,
            "/api/backup/restore",
            json!({"format":"looptone/1","likes":[],"playlists":[]}),
        )
        .await;
        assert_eq!(s.get(path).await.as_array().unwrap().len(), 1);
    }

    #[test]
    #[ignore = "opt-in synthetic index usefulness benchmark"]
    fn smart_playlist_recent_indexes_benchmark() {
        use std::time::Instant;
        let db = Db::in_memory();
        db.write(|c|{
            c.execute_batch(&format!(
                "WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<50000)
                 INSERT INTO tracks(track_id,title,album_id,duration_ms,artwork_url,kind)
                 SELECT printf('%011d',i),'Synthetic song',NULL,180000,'','official-audio' FROM seq;
                 INSERT INTO playlists(id,name,created_at,updated_at) VALUES('synthetic','Ordinary',1,1);
                 INSERT INTO playlist_tracks(playlist_id,position,track_id,added_at)
                 SELECT 'synthetic',CAST(track_id AS INTEGER),track_id,CASE WHEN CAST(track_id AS INTEGER)%100=0 THEN {recent} ELSE {old} END FROM tracks;
                 INSERT INTO downloads(track_id,requested_at,path,bytes,saved_at)
                 SELECT track_id,{old},'synthetic-'||track_id,1,CASE WHEN CAST(track_id AS INTEGER)%100=1 THEN {recent} ELSE {old} END FROM tracks;",
                recent=NOW-DAY_MS,old=NOW-90*DAY_MS))?;
            Ok(())
        }).unwrap();
        let def = db.write(|c| create(c, draft(Kind::RecentlyAdded, 200), NOW)).unwrap();
        let expected = db
            .read(|c| Ok(serde_json::to_vec(&evaluate(c, &def.id, 0, 50, NOW)?).unwrap()))
            .unwrap();
        let mut timings = [Vec::new(), Vec::new(), Vec::new(), Vec::new()];
        for run in 0..10 {
            let variants = if run % 2 == 0 { [0, 1, 2, 3] } else { [3, 2, 1, 0] };
            for variant in variants {
                db.write(|c|{
                    c.execute_batch("DROP INDEX IF EXISTS playlist_tracks_added_at; DROP INDEX IF EXISTS downloads_saved_at;")?;
                    if variant&1!=0 {c.execute_batch("CREATE INDEX playlist_tracks_added_at ON playlist_tracks(added_at);")?;}
                    if variant&2!=0 {c.execute_batch("CREATE INDEX downloads_saved_at ON downloads(saved_at) WHERE path IS NOT NULL;")?;}
                    Ok(())
                }).unwrap();
                let t = Instant::now();
                let page = db.read(|c| evaluate(c, &def.id, 0, 50, NOW)).unwrap();
                let ms = t.elapsed().as_secs_f64() * 1000.0;
                assert_eq!(serde_json::to_vec(&page).unwrap(), expected);
                if run >= 3 {
                    timings[variant].push(ms);
                }
            }
        }
        for samples in &mut timings {
            samples.sort_by(f64::total_cmp);
        }
        println!("index usefulness no-index={:.3}ms playlist-only={:.3}ms download-only={:.3}ms both={:.3}ms samples {timings:?}",timings[0][3],timings[1][3],timings[2][3],timings[3][3]);
    }

    #[test]
    #[ignore = "opt-in 50,000-track/500,000-play local synthetic benchmark"]
    fn smart_playlist_large_benchmark() {
        use std::time::Instant;
        let db = Db::in_memory();
        db.write(|c|{
            c.execute_batch(&format!(
                "WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<50000)
                 INSERT INTO tracks(track_id,title,album_id,duration_ms,artwork_url,kind)
                 SELECT printf('%011d',i),'Synthetic song '||i,NULL,180000,'','official-audio' FROM seq;
                 INSERT INTO track_artists(track_id,position,artist_id,name)
                 SELECT track_id,0,NULL,'Synthetic artist' FROM tracks;
                 INSERT INTO feedback(track_id,kind,at)
                 SELECT track_id,'like',CASE WHEN CAST(track_id AS INTEGER)%2=0 THEN {old} ELSE {recent} END FROM tracks;
                 WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seq WHERE i<500000)
                 INSERT INTO plays(id,track_id,played_at,ms_listened,position_ms,ended)
                 SELECT printf('synthetic-%d',i),printf('%011d',1+(i-1)%50000),CASE WHEN i%4=0 THEN {old} ELSE {recent} END,
                 CASE WHEN i%3=0 THEN 5000 ELSE 180000 END,180000,CASE WHEN i%7=0 THEN 1 ELSE 0 END FROM seq;",
                old=NOW-40*DAY_MS,recent=NOW-DAY_MS))?;
            Ok(())
        }).unwrap();
        for kind in [Kind::MostPlayed, Kind::RecentlyAdded, Kind::ForgottenFavorites] {
            let rule = db.write(|c| create(c, draft(kind, 200), NOW)).unwrap();
            let mut times = Vec::new();
            for run in 0..10 {
                let t = Instant::now();
                let mut next = Some(0);
                let mut count = 0;
                let mut uniq = std::collections::HashSet::new();
                while let Some(offset) = next {
                    let page = db.read(|c| evaluate(c, &rule.id, offset, 50, NOW)).unwrap();
                    for track in page.tracks {
                        assert!(uniq.insert(track.id));
                        count += 1;
                    }
                    next = page.next_offset;
                }
                assert_eq!(count, 200);
                if run >= 3 {
                    times.push(t.elapsed().as_secs_f64() * 1000.0);
                }
            }
            times.sort_by(f64::total_cmp);
            println!("{kind:?} four pages 200 tracks median {:.3}ms samples {times:?}", times[3]);
        }
    }
}
