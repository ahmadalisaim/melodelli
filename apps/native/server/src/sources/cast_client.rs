//! Google Cast v2 streaming client (TLS + 4-byte length-prefixed 6-field protobuf frames)
//! with a built-in ephemeral LAN HTTP proxy so receivers (like Samsung G70D / Chromecasts) can
//! fetch YouTube / radio / archive audio streams cleanly with CORS and Range support.

use std::collections::HashMap;
use std::io;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, SignatureScheme};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, oneshot, Mutex};
use tokio_rustls::TlsConnector;
use uuid::Uuid;

const NS_CONN: &str = "urn:x-cast:com.google.cast.tp.connection";
const NS_BEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const NS_RECV: &str = "urn:x-cast:com.google.cast.receiver";
const NS_MEDIA: &str = "urn:x-cast:com.google.cast.media";
const RECEIVER_ID: &str = "receiver-0";
const SENDER_ID: &str = "sender-melodelli";
const DEFAULT_MEDIA_APP: &str = "CC1AD845";
const MAX_FRAME: usize = 1 << 20;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastTarget {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub model: String,
    pub address: String,
    #[serde(default = "default_port")]
    pub port: u16,
}

fn default_port() -> u16 {
    8009
}

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct CastStatus {
    pub connected: bool,
    pub device: Option<CastTarget>,
    pub state: String,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub volume: f32,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastLoadRequest {
    pub url: String,
    #[serde(default = "default_content_type")]
    pub content_type: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub artist: String,
    #[serde(default)]
    pub album: String,
    #[serde(default)]
    pub artwork_url: String,
    #[serde(default)]
    pub position_ms: u64,
}

fn default_content_type() -> String {
    "audio/mpeg".to_string()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CastControlRequest {
    pub action: String,
    #[serde(default)]
    pub position_ms: Option<u64>,
    #[serde(default)]
    pub volume: Option<f32>,
}

/// Every Cast device uses its own self-signed LAN certificate (no public CA).
#[derive(Debug)]
struct LanCertVerifier;

impl ServerCertVerifier for LanCertVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, rustls::Error> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, rustls::Error> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::RSA_PKCS1_SHA384,
            SignatureScheme::RSA_PKCS1_SHA512,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::RSA_PSS_SHA384,
            SignatureScheme::RSA_PSS_SHA512,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::ECDSA_NISTP384_SHA384,
            SignatureScheme::ED25519,
        ]
    }
}

struct CastMsg {
    ns: String,
    from: String,
    to: String,
    text: String,
}

impl CastMsg {
    fn encode(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(64 + self.text.len());
        write_varint(&mut out, 1 << 3);
        write_varint(&mut out, 0);
        write_str(&mut out, 2, &self.from);
        write_str(&mut out, 3, &self.to);
        write_str(&mut out, 4, &self.ns);
        write_varint(&mut out, 5 << 3);
        write_varint(&mut out, 0);
        write_str(&mut out, 6, &self.text);
        out
    }

    fn decode(buf: &[u8]) -> io::Result<Self> {
        let mut at = 0;
        let mut from = String::new();
        let mut to = String::new();
        let mut ns = String::new();
        let mut text = String::new();
        while at < buf.len() {
            let tag = read_varint(buf, &mut at)?;
            let field = tag >> 3;
            match tag & 7 {
                0 => {
                    let _ = read_varint(buf, &mut at)?;
                }
                1 => at = at.saturating_add(8),
                5 => at = at.saturating_add(4),
                2 => {
                    let len = read_varint(buf, &mut at)? as usize;
                    if at + len > buf.len() {
                        return Err(io::Error::new(
                            io::ErrorKind::InvalidData,
                            "truncated cast field",
                        ));
                    }
                    let s = String::from_utf8_lossy(&buf[at..at + len]).into_owned();
                    at += len;
                    match field {
                        2 => from = s,
                        3 => to = s,
                        4 => ns = s,
                        6 => text = s,
                        _ => {}
                    }
                }
                _ => {
                    return Err(io::Error::new(
                        io::ErrorKind::InvalidData,
                        "unknown cast wire type",
                    ));
                }
            }
        }
        Ok(Self { ns, from, to, text })
    }
}

fn write_varint(out: &mut Vec<u8>, mut v: u64) {
    while v > 127 {
        out.push(((v as u8) & 0x7f) | 0x80);
        v >>= 7;
    }
    out.push(v as u8);
}

fn write_str(out: &mut Vec<u8>, field: u64, s: &str) {
    write_varint(out, (field << 3) | 2);
    write_varint(out, s.len() as u64);
    out.extend_from_slice(s.as_bytes());
}

fn read_varint(buf: &[u8], at: &mut usize) -> io::Result<u64> {
    let mut val = 0u64;
    let mut shift = 0;
    loop {
        if *at >= buf.len() || shift > 63 {
            return Err(io::Error::new(io::ErrorKind::UnexpectedEof, "bad varint"));
        }
        let b = buf[*at];
        *at += 1;
        val |= ((b & 0x7f) as u64) << shift;
        if (b & 0x80) == 0 {
            return Ok(val);
        }
        shift += 7;
    }
}

#[derive(Clone)]
struct RelayItem {
    url: String,
    content_type: String,
}

#[derive(Clone)]
struct RelayState {
    http: reqwest::Client,
    items: Arc<StdMutex<HashMap<String, RelayItem>>>,
}

async fn relay_handler(
    State(state): State<RelayState>,
    Path(token): Path<String>,
    req_headers: HeaderMap,
) -> Response {
    let item = state.items.lock().ok().and_then(|map| map.get(&token).cloned());
    let Some(item) = item else {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    };

    let mut req = state.http.get(&item.url);
    if let Some(range) = req_headers.get(header::RANGE) {
        req = req.header(header::RANGE, range);
    }
    let upstream = match req.send().await {
        Ok(r) => r,
        Err(_) => return (StatusCode::BAD_GATEWAY, "Upstream error").into_response(),
    };
    if !upstream.status().is_success() && upstream.status() != reqwest::StatusCode::PARTIAL_CONTENT
    {
        return (StatusCode::BAD_GATEWAY, "Upstream rejected").into_response();
    }

    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::OK);
    let mut builder = Response::builder()
        .status(status)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "no-store");

    let ct = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.is_empty())
        .unwrap_or(&item.content_type);
    builder = builder.header(header::CONTENT_TYPE, ct);

    if let Some(cl) = upstream.headers().get(header::CONTENT_LENGTH) {
        builder = builder.header(header::CONTENT_LENGTH, cl);
    }
    if let Some(cr) = upstream.headers().get(header::CONTENT_RANGE) {
        builder = builder.header(header::CONTENT_RANGE, cr);
    }

    let stream = upstream.bytes_stream();
    builder
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Relay error").into_response())
}

struct RelayServer {
    base_url: String,
    items: Arc<StdMutex<HashMap<String, RelayItem>>>,
    _abort: tokio::task::AbortHandle,
}

impl RelayServer {
    async fn start(local_ip: &str, http: reqwest::Client) -> Result<Self, String> {
        let bind_addr = format!("{local_ip}:0");
        let listener = TcpListener::bind(&bind_addr)
            .await
            .map_err(|e| format!("Could not start Cast stream relay: {e}"))?;
        let port =
            listener.local_addr().map_err(|e| format!("Could not read relay port: {e}"))?.port();
        let items = Arc::new(StdMutex::new(HashMap::new()));
        let state = RelayState { http, items: items.clone() };
        let app = Router::new().route("/cast/{token}", get(relay_handler)).with_state(state);
        let task = tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        Ok(Self {
            base_url: format!("http://{local_ip}:{port}"),
            items,
            _abort: task.abort_handle(),
        })
    }

    fn register(&self, url: String, content_type: String) -> String {
        let token = Uuid::new_v4().simple().to_string();
        if let Ok(mut map) = self.items.lock() {
            map.clear();
            map.insert(token.clone(), RelayItem { url, content_type });
        }
        format!("{}/cast/{token}", self.base_url)
    }
}

struct Session {
    device: CastTarget,
    relay: Arc<RelayServer>,
    transport_id: String,
    session_id: String,
    media_session_id: Option<i64>,
    tx: mpsc::UnboundedSender<CastMsg>,
    pending: Arc<StdMutex<HashMap<i64, oneshot::Sender<Value>>>>,
    seq: AtomicI64,
    status: Arc<StdMutex<CastStatus>>,
}

impl Session {
    fn next_id(&self) -> i64 {
        self.seq.fetch_add(1, Ordering::Relaxed)
    }

    fn send(&self, ns: &str, to: &str, body: Value) {
        let _ = self.tx.send(CastMsg {
            ns: ns.to_string(),
            from: SENDER_ID.to_string(),
            to: to.to_string(),
            text: body.to_string(),
        });
    }

    async fn ask(&self, ns: &str, to: &str, mut body: Value) -> Result<Value, String> {
        let id = self.next_id();
        if let Some(obj) = body.as_object_mut() {
            obj.insert("requestId".into(), json!(id));
        }
        let (tx, rx) = oneshot::channel();
        self.pending.lock().map_err(|_| "cast lock poisoned")?.insert(id, tx);
        self.send(ns, to, body);
        tokio::time::timeout(Duration::from_secs(10), rx)
            .await
            .map_err(|_| "Cast device timed out".to_string())?
            .map_err(|_| "Cast connection closed".to_string())
    }
}

pub struct CastManager {
    session: Mutex<Option<Arc<Session>>>,
}

impl Default for CastManager {
    fn default() -> Self {
        Self::new()
    }
}

impl CastManager {
    pub fn new() -> Self {
        Self { session: Mutex::new(None) }
    }

    pub async fn status(&self) -> CastStatus {
        let guard = self.session.lock().await;
        match guard.as_ref() {
            Some(s) => s.status.lock().map(|st| st.clone()).unwrap_or_default(),
            None => CastStatus::default(),
        }
    }

    pub async fn connect(
        &self,
        target: CastTarget,
        http: reqwest::Client,
    ) -> Result<CastStatus, String> {
        self.disconnect().await;

        let addr: SocketAddr = format!("{}:{}", target.address, target.port)
            .parse()
            .map_err(|e| format!("Invalid Cast address: {e}"))?;
        let tcp = tokio::time::timeout(Duration::from_secs(6), TcpStream::connect(addr))
            .await
            .map_err(|_| format!("Timed out connecting to {}", target.name))?
            .map_err(|e| format!("Could not connect to {}: {e}", target.name))?;
        let _ = tcp.set_nodelay(true);
        let local_ip = tcp
            .local_addr()
            .map(|a| a.ip().to_string())
            .unwrap_or_else(|_| "127.0.0.1".to_string());

        let relay = Arc::new(RelayServer::start(&local_ip, http).await?);

        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let config = ClientConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(|e| format!("TLS config error: {e}"))?
            .dangerous()
            .with_custom_certificate_verifier(Arc::new(LanCertVerifier))
            .with_no_client_auth();
        let connector = TlsConnector::from(Arc::new(config));
        let server_name = ServerName::try_from(target.address.clone())
            .unwrap_or_else(|_| ServerName::try_from("chromecast.local").expect("static dns"));
        let tls = tokio::time::timeout(Duration::from_secs(6), connector.connect(server_name, tcp))
            .await
            .map_err(|_| "TLS handshake timed out".to_string())?
            .map_err(|e| format!("TLS handshake failed: {e}"))?;

        let (mut rd, mut wr) = tokio::io::split(tls);
        let (tx, mut rx) = mpsc::unbounded_channel::<CastMsg>();
        let pending: Arc<StdMutex<HashMap<i64, oneshot::Sender<Value>>>> =
            Arc::new(StdMutex::new(HashMap::new()));
        let status = Arc::new(StdMutex::new(CastStatus {
            connected: true,
            device: Some(target.clone()),
            state: "idle".to_string(),
            position_ms: 0,
            duration_ms: 0,
            volume: 1.0,
        }));

        tokio::spawn(async move {
            while let Some(msg) = rx.recv().await {
                let payload = msg.encode();
                let len = (payload.len() as u32).to_be_bytes();
                if wr.write_all(&len).await.is_err() || wr.write_all(&payload).await.is_err() {
                    break;
                }
                let _ = wr.flush().await;
            }
        });

        let tx_pong = tx.clone();
        let pending_rd = pending.clone();
        let status_rd = status.clone();
        tokio::spawn(async move {
            let mut len_buf = [0u8; 4];
            loop {
                if rd.read_exact(&mut len_buf).await.is_err() {
                    break;
                }
                let n = u32::from_be_bytes(len_buf) as usize;
                if n == 0 || n > MAX_FRAME {
                    break;
                }
                let mut frame = vec![0u8; n];
                if rd.read_exact(&mut frame).await.is_err() {
                    break;
                }
                let Ok(msg) = CastMsg::decode(&frame) else {
                    continue;
                };
                let Ok(val) = serde_json::from_str::<Value>(&msg.text) else {
                    continue;
                };
                if msg.ns == NS_BEAT {
                    if val.get("type").and_then(|v| v.as_str()) == Some("PING") {
                        let _ = tx_pong.send(CastMsg {
                            ns: NS_BEAT.to_string(),
                            from: SENDER_ID.to_string(),
                            to: msg.from,
                            text: r#"{"type":"PONG"}"#.to_string(),
                        });
                    }
                    continue;
                }
                if msg.ns == NS_MEDIA
                    && val.get("type").and_then(|v| v.as_str()) == Some("MEDIA_STATUS")
                {
                    if let Some(first) =
                        val.get("status").and_then(|v| v.as_array()).and_then(|a| a.first())
                    {
                        if let Ok(mut st) = status_rd.lock() {
                            if let Some(ps) = first.get("playerState").and_then(|v| v.as_str()) {
                                st.state = ps.to_lowercase();
                            }
                            if let Some(ct) = first.get("currentTime").and_then(|v| v.as_f64()) {
                                st.position_ms = (ct * 1000.0) as u64;
                            }
                            if let Some(d) = first
                                .get("media")
                                .and_then(|m| m.get("duration"))
                                .and_then(|v| v.as_f64())
                            {
                                st.duration_ms = (d * 1000.0) as u64;
                            }
                        }
                    }
                }
                if let Some(req_id) = val.get("requestId").and_then(|v| v.as_i64()) {
                    if req_id != 0 {
                        if let Ok(mut map) = pending_rd.lock() {
                            if let Some(waiter) = map.remove(&req_id) {
                                let _ = waiter.send(val);
                            }
                        }
                    }
                }
            }
            if let Ok(mut st) = status_rd.lock() {
                st.connected = false;
                st.state = "disconnected".to_string();
            }
        });

        let temp = Session {
            device: target.clone(),
            relay: relay.clone(),
            transport_id: String::new(),
            session_id: String::new(),
            media_session_id: None,
            tx,
            pending,
            seq: AtomicI64::new(1),
            status: status.clone(),
        };

        temp.send(NS_CONN, RECEIVER_ID, json!({ "type": "CONNECT", "origin": {} }));
        let launch_res = temp
            .ask(NS_RECV, RECEIVER_ID, json!({ "type": "LAUNCH", "appId": DEFAULT_MEDIA_APP }))
            .await?;

        let app = launch_res
            .get("status")
            .and_then(|s| s.get("applications"))
            .and_then(|a| a.as_array())
            .and_then(|a| a.first())
            .ok_or_else(|| format!("{} did not launch the media receiver", target.name))?;
        let transport_id = app
            .get("transportId")
            .and_then(|v| v.as_str())
            .ok_or_else(|| "Missing transportId from Cast receiver".to_string())?
            .to_string();
        let session_id = app.get("sessionId").and_then(|v| v.as_str()).unwrap_or("").to_string();

        temp.send(NS_CONN, &transport_id, json!({ "type": "CONNECT", "origin": {} }));

        let session = Arc::new(Session {
            device: temp.device,
            relay,
            transport_id,
            session_id,
            media_session_id: None,
            tx: temp.tx,
            pending: temp.pending,
            seq: temp.seq,
            status: status.clone(),
        });
        let out = status.lock().map(|st| st.clone()).unwrap_or_default();
        *self.session.lock().await = Some(session);
        Ok(out)
    }

    pub async fn load(&self, req: CastLoadRequest) -> Result<CastStatus, String> {
        let mut guard = self.session.lock().await;
        let current = guard.as_ref().ok_or("Not connected to a Cast device")?.clone();

        // Proxy the audio through our LAN relay so IP/header-bound YouTube streams play instantly.
        let proxied_url = current.relay.register(req.url, req.content_type.clone());

        let images = if req.artwork_url.is_empty() {
            json!([])
        } else {
            json!([{ "url": req.artwork_url }])
        };
        let body = json!({
            "type": "LOAD",
            "autoplay": true,
            "currentTime": (req.position_ms as f64) / 1000.0,
            "media": {
                "contentId": proxied_url,
                "streamType": "BUFFERED",
                "contentType": req.content_type,
                "metadata": {
                    "metadataType": 3,
                    "title": req.title,
                    "artist": req.artist,
                    "albumName": req.album,
                    "images": images,
                }
            }
        });
        let resp = current.ask(NS_MEDIA, &current.transport_id, body).await?;
        let media_session_id = resp
            .get("status")
            .and_then(|v| v.as_array())
            .and_then(|a| a.first())
            .and_then(|s| s.get("mediaSessionId"))
            .and_then(|v| v.as_i64());

        if let Some(msid) = media_session_id {
            let updated = Arc::new(Session {
                device: current.device.clone(),
                relay: current.relay.clone(),
                transport_id: current.transport_id.clone(),
                session_id: current.session_id.clone(),
                media_session_id: Some(msid),
                tx: current.tx.clone(),
                pending: current.pending.clone(),
                seq: AtomicI64::new(current.next_id()),
                status: current.status.clone(),
            });
            *guard = Some(updated);
        }
        if let Ok(mut st) = current.status.lock() {
            st.state = "playing".to_string();
            st.position_ms = req.position_ms;
        }
        Ok(current.status.lock().map(|st| st.clone()).unwrap_or_default())
    }

    pub async fn control(&self, req: CastControlRequest) -> Result<CastStatus, String> {
        let guard = self.session.lock().await;
        let s = guard.as_ref().ok_or("Not connected to a Cast device")?;
        let msid = s.media_session_id.unwrap_or(1);

        match req.action.as_str() {
            "play" => {
                s.send(
                    NS_MEDIA,
                    &s.transport_id,
                    json!({ "type": "PLAY", "mediaSessionId": msid, "requestId": s.next_id() }),
                );
                if let Ok(mut st) = s.status.lock() {
                    st.state = "playing".into();
                }
            }
            "pause" => {
                s.send(
                    NS_MEDIA,
                    &s.transport_id,
                    json!({ "type": "PAUSE", "mediaSessionId": msid, "requestId": s.next_id() }),
                );
                if let Ok(mut st) = s.status.lock() {
                    st.state = "paused".into();
                }
            }
            "seek" => {
                let ms = req.position_ms.unwrap_or(0);
                s.send(NS_MEDIA, &s.transport_id, json!({ "type": "SEEK", "mediaSessionId": msid, "currentTime": (ms as f64) / 1000.0, "requestId": s.next_id() }));
                if let Ok(mut st) = s.status.lock() {
                    st.position_ms = ms;
                }
            }
            "volume" => {
                let v = req.volume.unwrap_or(1.0).clamp(0.0, 1.0);
                s.send(NS_RECV, RECEIVER_ID, json!({ "type": "SET_VOLUME", "volume": { "level": v }, "requestId": s.next_id() }));
                if let Ok(mut st) = s.status.lock() {
                    st.volume = v;
                }
            }
            "stop" => {
                s.send(
                    NS_MEDIA,
                    &s.transport_id,
                    json!({ "type": "STOP", "mediaSessionId": msid, "requestId": s.next_id() }),
                );
                if let Ok(mut st) = s.status.lock() {
                    st.state = "idle".into();
                }
            }
            other => return Err(format!("Unknown cast action: {other}")),
        }
        Ok(s.status.lock().map(|st| st.clone()).unwrap_or_default())
    }

    pub async fn disconnect(&self) {
        if let Some(s) = self.session.lock().await.take() {
            if !s.session_id.is_empty() {
                s.send(
                    NS_RECV,
                    RECEIVER_ID,
                    json!({ "type": "STOP", "sessionId": s.session_id, "requestId": s.next_id() }),
                );
            }
            s.send(NS_CONN, &s.transport_id, json!({ "type": "CLOSE" }));
            s.send(NS_CONN, RECEIVER_ID, json!({ "type": "CLOSE" }));
            if let Ok(mut st) = s.status.lock() {
                st.connected = false;
                st.state = "disconnected".to_string();
            }
        }
    }
}
