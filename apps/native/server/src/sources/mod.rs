//! Additional music sources & integrations:
//! - Radio Browser API (50,000+ live stations with dynamic mirror discovery & failover)
//! - Internet Archive lossless concerts (`etree` FLAC / 24-bit FLAC)
//! - Subsonic / OpenSubsonic / Navidrome personal music servers
//! - AutoEq headphone parametric EQ database (8,800+ models)
//! - SponsorBlock skip segments
//! - ListenBrainz scrobbling
//! - Google Translate lyrics translation
//! - Wikimedia Commons artist imagery
//! - DNS-over-HTTPS (Cloudflare / Google) fallback resolver

pub mod autoeq;
pub mod cast;
pub mod cast_client;
pub mod concerts;
pub mod doh;
pub mod listenbrainz;
pub mod radio;
pub mod sponsorblock;
pub mod subsonic;
pub mod tinyasr;
pub mod translate;
pub mod wikimedia;

use rusqlite::params;

use crate::db::{now_ms, Db};
use crate::error::Result;
use crate::library::first;

/// Save a direct streaming URL for an external track id (`radio:`, `archive:`, `server:`).
pub fn save_source_url(db: &Db, track_id: &str, url: &str, mime: &str, extra: &str) -> Result<()> {
    let now = now_ms();
    db.write(|c| {
        c.prepare_cached(
            "INSERT INTO source_urls (track_id, url, mime, extra, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (track_id) DO UPDATE SET
               url = excluded.url,
               mime = excluded.mime,
               extra = excluded.extra,
               updated_at = excluded.updated_at",
        )?
        .execute(params![track_id, url, mime, extra, now])?;
        Ok(())
    })
}

/// Lookup a saved direct streaming URL and mime type for an external track id.
pub fn get_source_url(db: &Db, track_id: &str) -> Result<Option<(String, String)>> {
    db.read(|c| {
        first(c, "SELECT url, mime FROM source_urls WHERE track_id = ?1", [track_id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
    })
}
