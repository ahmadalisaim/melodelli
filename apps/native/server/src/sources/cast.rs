//! LAN discovery for Chromecast / Google Cast devices via mDNS (`_googlecast._tcp.local.`).
//! - Binds a `SO_REUSEADDR` multicast socket directly on `<local-ip>:5353` joined to
//!   `224.0.0.251`, and both **sends** queries and **listens** on it. Many Cast devices (such as
//!   Samsung Odyssey / Smart Monitor models) only answer queries arriving from port 5353.
//! - Also sends from a shared `0.0.0.0:5353` listener and ephemeral per-interface sockets.
//! - Keeps a live background cache so opening "Play on" displays discovered devices immediately.

use std::collections::{HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use serde::Serialize;
use socket2::{Domain, Protocol, Socket, Type};

const MDNS_ADDR: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);
const MDNS_PORT: u16 = 5353;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastDevice {
    pub id: String,
    pub name: String,
    pub model: String,
    pub address: String,
    pub port: u16,
    pub screen: bool,
}

type Cache = Arc<Mutex<HashMap<String, (CastDevice, Instant)>>>;

fn global_cache() -> &'static Cache {
    static CACHE: OnceLock<Cache> = OnceLock::new();
    static STARTED: OnceLock<()> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Arc::new(Mutex::new(HashMap::new())));
    STARTED.get_or_init(|| {
        let c = cache.clone();
        thread::Builder::new()
            .name("cast-finder".into())
            .spawn(move || background_loop(c))
            .ok();
    });
    cache
}

/// Immediately returns all recently discovered Cast devices, waiting up to `wait_if_empty` on the
/// first cold call so the UI shows devices right away.
pub fn discover_devices(wait_if_empty: Duration) -> Vec<CastDevice> {
    let cache = global_cache();
    let has_any = cache.lock().map(|m| !m.is_empty()).unwrap_or(false);
    if !has_any && !wait_if_empty.is_zero() {
        let deadline = Instant::now() + wait_if_empty;
        while Instant::now() < deadline {
            thread::sleep(Duration::from_millis(80));
            if cache.lock().map(|m| !m.is_empty()).unwrap_or(false) {
                break;
            }
        }
    }
    let cutoff = Instant::now() - Duration::from_secs(90);
    let mut list: Vec<CastDevice> = cache
        .lock()
        .map(|mut map| {
            map.retain(|_, (_, seen)| *seen >= cutoff);
            map.values().map(|(d, _)| d.clone()).collect()
        })
        .unwrap_or_default();
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

fn spawn_reader(sock: UdpSocket, cache: Cache, name: &'static str) {
    let _ = thread::Builder::new().name(name.into()).spawn(move || {
        let mut buf = [0u8; 9000];
        loop {
            match sock.recv_from(&mut buf) {
                Ok((n, src)) => record_packet(&cache, &buf[..n], &src.ip().to_string()),
                Err(e)
                    if e.kind() == std::io::ErrorKind::WouldBlock
                        || e.kind() == std::io::ErrorKind::TimedOut =>
                {
                    continue;
                }
                Err(_) => break,
            }
        }
    });
}

fn background_loop(cache: Cache) {
    let target = SocketAddrV4::new(MDNS_ADDR, MDNS_PORT);
    let query = build_ptr_query("_googlecast._tcp.local");
    let ifaces = local_ipv4_addrs();
    let mut askers: Vec<UdpSocket> = Vec::new();

    // 1. Bind directly to <local-ip>:5353 and send + receive on it (required by Samsung G70D & similar).
    for ip in &ifaces {
        if let Ok(s) = bind_mdns_on_iface(*ip) {
            if let Ok(reader) = s.try_clone() {
                spawn_reader(reader, cache.clone(), "cast-mcast-if");
            }
            askers.push(s);
        }
    }

    // 2. Shared 0.0.0.0:5353 multicast listener as fallback/complement.
    if let Ok(msock) = bind_multicast_listener(&ifaces) {
        if let Ok(reader) = msock.try_clone() {
            spawn_reader(reader, cache.clone(), "cast-mcast-all");
        }
        askers.push(msock);
    }

    // 3. Ephemeral per-interface sockets for devices that reply unicast to random ports.
    for ip in &ifaces {
        if let Ok(s) = bind_unicast_asker(*ip) {
            if let Ok(reader) = s.try_clone() {
                spawn_reader(reader, cache.clone(), "cast-hear");
            }
            askers.push(s);
        }
    }

    let mut pause = Duration::from_secs(1);
    loop {
        for s in &askers {
            let _ = s.send_to(&query, target);
        }
        thread::sleep(pause);
        pause = (pause * 2).min(Duration::from_secs(10));
    }
}

fn bind_mdns_on_iface(ip: Ipv4Addr) -> std::io::Result<UdpSocket> {
    let sock = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    sock.set_reuse_address(true)?;
    #[cfg(unix)]
    let _ = sock.set_reuse_port(true);
    let _ = sock.set_multicast_ttl_v4(255);
    let _ = sock.set_multicast_if_v4(&ip);
    let _ = sock.set_multicast_loop_v4(false);
    sock.bind(&SocketAddr::from(SocketAddrV4::new(ip, MDNS_PORT)).into())?;
    sock.join_multicast_v4(&MDNS_ADDR, &ip)?;
    let std_sock: UdpSocket = sock.into();
    let _ = std_sock.set_read_timeout(Some(Duration::from_millis(500)));
    Ok(std_sock)
}

fn bind_unicast_asker(ip: Ipv4Addr) -> std::io::Result<UdpSocket> {
    let sock = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    let _ = sock.set_multicast_ttl_v4(255);
    let _ = sock.set_multicast_if_v4(&ip);
    let _ = sock.set_multicast_loop_v4(false);
    sock.bind(&SocketAddr::from(SocketAddrV4::new(ip, 0)).into())?;
    let std_sock: UdpSocket = sock.into();
    let _ = std_sock.set_read_timeout(Some(Duration::from_millis(500)));
    Ok(std_sock)
}

fn bind_multicast_listener(ifaces: &[Ipv4Addr]) -> std::io::Result<UdpSocket> {
    let sock = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
    sock.set_reuse_address(true)?;
    #[cfg(unix)]
    let _ = sock.set_reuse_port(true);
    let _ = sock.set_multicast_ttl_v4(255);
    let _ = sock.set_multicast_loop_v4(false);
    sock.bind(&SocketAddr::from(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, MDNS_PORT)).into())?;
    if ifaces.is_empty() {
        let _ = sock.join_multicast_v4(&MDNS_ADDR, &Ipv4Addr::UNSPECIFIED);
    } else {
        for ip in ifaces {
            let _ = sock.join_multicast_v4(&MDNS_ADDR, ip);
        }
    }
    let std_sock: UdpSocket = sock.into();
    let _ = std_sock.set_read_timeout(Some(Duration::from_millis(500)));
    Ok(std_sock)
}

/// Discovers local non-loopback IPv4 interface addresses without spawning a shell.
fn local_ipv4_addrs() -> Vec<Ipv4Addr> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for probe in [Ipv4Addr::new(8, 8, 8, 8), Ipv4Addr::new(192, 168, 1, 1)] {
        if let Ok(s) = UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0)) {
            if s.connect(SocketAddrV4::new(probe, 80)).is_ok() {
                if let Ok(SocketAddr::V4(addr)) = s.local_addr() {
                    let ip = *addr.ip();
                    if !ip.is_loopback() && !ip.is_unspecified() && seen.insert(ip) {
                        out.push(ip);
                    }
                }
            }
        }
    }
    out
}

fn record_packet(cache: &Cache, pkt: &[u8], sender_ip: &str) {
    let found = parse_response(pkt, sender_ip);
    if found.is_empty() {
        return;
    }
    let now = Instant::now();
    if let Ok(mut map) = cache.lock() {
        for dev in found {
            map.insert(dev.id.clone(), (dev, now));
        }
    }
}

fn build_ptr_query(name: &str) -> Vec<u8> {
    let mut pkt = vec![
        0x00, 0x00, // ID
        0x00, 0x00, // Flags
        0x00, 0x01, // QDCOUNT
        0x00, 0x00, // ANCOUNT
        0x00, 0x00, // NSCOUNT
        0x00, 0x00, // ARCOUNT
    ];
    for label in name.split('.') {
        if label.is_empty() {
            continue;
        }
        pkt.push(label.len() as u8);
        pkt.extend_from_slice(label.as_bytes());
    }
    pkt.push(0x00);
    pkt.extend_from_slice(&[0x00, 0x0c]); // PTR
    pkt.extend_from_slice(&[0x00, 0x01]); // IN
    pkt
}

/// Read a DNS name into labels, handling compression pointers.
fn read_name(pkt: &[u8], mut offset: usize) -> Option<(Vec<String>, usize)> {
    let mut labels = Vec::new();
    let mut jumped = false;
    let mut after_jump = offset;
    let mut steps = 0;

    while offset < pkt.len() && steps < 128 {
        steps += 1;
        let len = pkt[offset] as usize;
        if len == 0 {
            if !jumped {
                after_jump = offset + 1;
            }
            return Some((labels, after_jump));
        }
        if (len & 0xc0) == 0xc0 {
            if offset + 1 >= pkt.len() {
                return None;
            }
            let ptr = ((len & 0x3f) << 8) | pkt[offset + 1] as usize;
            if !jumped {
                after_jump = offset + 2;
                jumped = true;
            }
            offset = ptr;
            continue;
        }
        offset += 1;
        if offset + len > pkt.len() {
            return None;
        }
        labels.push(String::from_utf8_lossy(&pkt[offset..offset + len]).into_owned());
        offset += len;
    }
    None
}

fn is_googlecast_instance(labels: &[String]) -> bool {
    labels.len() == 4
        && labels[1].eq_ignore_ascii_case("_googlecast")
        && labels[2].eq_ignore_ascii_case("_tcp")
        && labels[3].eq_ignore_ascii_case("local")
}

/// Extracts all Google Cast devices reported in a single mDNS response packet.
pub fn parse_response(pkt: &[u8], sender_ip: &str) -> Vec<CastDevice> {
    if pkt.len() < 12 {
        return Vec::new();
    }
    let flags = u16::from_be_bytes([pkt[2], pkt[3]]);
    if (flags & 0x8000) == 0 {
        return Vec::new();
    }
    let qdcount = u16::from_be_bytes([pkt[4], pkt[5]]) as usize;
    let ancount = u16::from_be_bytes([pkt[6], pkt[7]]) as usize;
    let nscount = u16::from_be_bytes([pkt[8], pkt[9]]) as usize;
    let arcount = u16::from_be_bytes([pkt[10], pkt[11]]) as usize;
    let total_rr = ancount + nscount + arcount;

    let mut pos = 12;
    for _ in 0..qdcount {
        let Some((_, next)) = read_name(pkt, pos) else {
            return Vec::new();
        };
        pos = match next.checked_add(4) {
            Some(p) => p,
            None => return Vec::new(),
        };
    }

    let mut who: Vec<String> = Vec::new();
    let mut who_seen: HashSet<String> = HashSet::new();
    let mut srv_map: HashMap<String, (String, u16)> = HashMap::new();
    let mut txt_map: HashMap<String, HashMap<String, String>> = HashMap::new();
    let mut hosts: HashMap<String, String> = HashMap::new();

    for _ in 0..total_rr {
        if pos >= pkt.len() {
            break;
        }
        let Some((labels, next)) = read_name(pkt, pos) else {
            break;
        };
        if next + 10 > pkt.len() {
            break;
        }
        let rtype = u16::from_be_bytes([pkt[next], pkt[next + 1]]);
        let ttl = u32::from_be_bytes([pkt[next + 4], pkt[next + 5], pkt[next + 6], pkt[next + 7]]);
        let rdlen = u16::from_be_bytes([pkt[next + 8], pkt[next + 9]]) as usize;
        let rdata_start = next + 10;
        let rdata_end = rdata_start + rdlen;
        if rdata_end > pkt.len() {
            break;
        }
        let rdata = &pkt[rdata_start..rdata_end];

        match rtype {
            // SRV
            33 if is_googlecast_instance(&labels) && rdlen >= 6 => {
                let port = u16::from_be_bytes([rdata[4], rdata[5]]);
                if let Some((target_labels, _)) = read_name(pkt, rdata_start + 6) {
                    let instance = labels[0].clone();
                    let host = target_labels.join(".").to_lowercase();
                    srv_map.insert(instance.clone(), (host, port));
                    if ttl > 0 && who_seen.insert(instance.clone()) {
                        who.push(instance);
                    }
                }
            }
            // TXT
            16 if is_googlecast_instance(&labels) => {
                let mut m = HashMap::new();
                let mut tpos = 0;
                while tpos < rdata.len() {
                    let tlen = rdata[tpos] as usize;
                    tpos += 1;
                    if tpos + tlen > rdata.len() {
                        break;
                    }
                    let entry = String::from_utf8_lossy(&rdata[tpos..tpos + tlen]);
                    if let Some((k, v)) = entry.split_once('=') {
                        m.insert(k.to_string(), v.to_string());
                    }
                    tpos += tlen;
                }
                txt_map.insert(labels[0].clone(), m);
            }
            // A
            1 if rdlen == 4 => {
                let host = labels.join(".").to_lowercase();
                let ip = Ipv4Addr::new(rdata[0], rdata[1], rdata[2], rdata[3]).to_string();
                hosts.insert(host, ip);
            }
            _ => {}
        }

        pos = rdata_end;
    }

    who.into_iter()
        .filter_map(|instance| {
            let (host, port) = srv_map.get(&instance)?;
            let about = txt_map.get(&instance);
            let id = about
                .and_then(|m| m.get("id"))
                .cloned()
                .unwrap_or_else(|| instance.clone());
            let name = about
                .and_then(|m| m.get("fn"))
                .filter(|s| !s.trim().is_empty())
                .cloned()
                .unwrap_or_else(|| {
                    instance
                        .rsplit_once('-')
                        .map(|(a, _)| a)
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&instance)
                        .to_string()
                });
            let model = about.and_then(|m| m.get("md")).cloned().unwrap_or_default();
            let address = hosts.get(host).cloned().unwrap_or_else(|| sender_ip.to_string());
            let screen = about
                .and_then(|m| m.get("ca"))
                .and_then(|s| s.parse::<u32>().ok())
                .map(|bits| (bits & 1) == 1)
                .unwrap_or(true);
            Some(CastDevice {
                id,
                name,
                model,
                address,
                port: *port,
                screen,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore]
    fn live_discover() {
        let found = discover_devices(Duration::from_secs(3));
        println!("FOUND: {found:#?}");
    }
}
