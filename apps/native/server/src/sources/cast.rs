//! Lightweight LAN discovery for Chromecast / Google Cast devices via mDNS (`_googlecast._tcp.local.`).
//! Uses pure `std::net::UdpSocket` so it works inside desktop WebView2 and Android with zero extra crates.

use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

use serde::Serialize;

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
}

/// Send an mDNS PTR query for `_googlecast._tcp.local.` and collect responses for up to `timeout`.
pub fn discover_devices(timeout: Duration) -> Vec<CastDevice> {
    let sock = match UdpSocket::bind(SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, 0)) {
        Ok(s) => s,
        Err(_) => return Vec::new(),
    };
    let _ = sock.set_read_timeout(Some(Duration::from_millis(200)));
    let _ = sock.set_multicast_loop_v4(false);

    let query = build_ptr_query("_googlecast._tcp.local");
    let target = SocketAddrV4::new(MDNS_ADDR, MDNS_PORT);
    let _ = sock.send_to(&query, target);

    let mut devices: HashMap<String, CastDevice> = HashMap::new();
    let mut buf = [0u8; 4096];
    let deadline = Instant::now() + timeout;

    while Instant::now() < deadline {
        match sock.recv_from(&mut buf) {
            Ok((n, src)) => {
                let ip = src.ip().to_string();
                if let Some(dev) = parse_response(&buf[..n], &ip) {
                    devices.insert(dev.id.clone(), dev);
                }
            }
            Err(e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                continue;
            }
            Err(_) => break,
        }
    }

    let mut list: Vec<CastDevice> = devices.into_values().collect();
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

fn build_ptr_query(name: &str) -> Vec<u8> {
    let mut pkt = vec![
        0x00, 0x00, // Transaction ID
        0x00, 0x00, // Flags
        0x00, 0x01, // QDCOUNT = 1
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
    pkt.push(0x00); // Root label
    pkt.extend_from_slice(&[0x00, 0x0c]); // QTYPE = PTR
    pkt.extend_from_slice(&[0x00, 0x01]); // QCLASS = IN
    pkt
}

/// Read a DNS name starting at `offset`, handling compression pointers.
fn read_name(pkt: &[u8], mut offset: usize) -> Option<(String, usize)> {
    let mut parts = Vec::new();
    let mut jumped = false;
    let mut after_jump = offset;
    let mut guard = 0;

    while offset < pkt.len() && guard < 64 {
        guard += 1;
        let len = pkt[offset] as usize;
        if len == 0 {
            if !jumped {
                after_jump = offset + 1;
            }
            return Some((parts.join("."), after_jump));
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
        if let Ok(s) = std::str::from_utf8(&pkt[offset..offset + len]) {
            parts.push(s.to_string());
        }
        offset += len;
    }
    None
}

fn parse_response(pkt: &[u8], fallback_ip: &str) -> Option<CastDevice> {
    if pkt.len() < 12 {
        return None;
    }
    let qdcount = u16::from_be_bytes([pkt[4], pkt[5]]) as usize;
    let ancount = u16::from_be_bytes([pkt[6], pkt[7]]) as usize;
    let nscount = u16::from_be_bytes([pkt[8], pkt[9]]) as usize;
    let arcount = u16::from_be_bytes([pkt[10], pkt[11]]) as usize;
    let total_rr = ancount + nscount + arcount;

    let mut pos = 12;
    for _ in 0..qdcount {
        let (_, next) = read_name(pkt, pos)?;
        pos = next.checked_add(4)?;
    }

    let mut is_cast = false;
    let mut friendly_name: Option<String> = None;
    let mut model: Option<String> = None;
    let mut id: Option<String> = None;
    let mut port: u16 = 8009;
    let mut ipv4: Option<String> = None;

    for _ in 0..total_rr {
        if pos >= pkt.len() {
            break;
        }
        let (name, next) = match read_name(pkt, pos) {
            Some(v) => v,
            None => break,
        };
        if next + 10 > pkt.len() {
            break;
        }
        let rtype = u16::from_be_bytes([pkt[next], pkt[next + 1]]);
        let rdlen = u16::from_be_bytes([pkt[next + 8], pkt[next + 9]]) as usize;
        let rdata_start = next + 10;
        let rdata_end = rdata_start + rdlen;
        if rdata_end > pkt.len() {
            break;
        }
        let rdata = &pkt[rdata_start..rdata_end];
        if name.contains("_googlecast._tcp") {
            is_cast = true;
        }

        match rtype {
            // PTR
            12 => {
                if let Some((ptr_name, _)) = read_name(pkt, rdata_start) {
                    if ptr_name.contains("_googlecast._tcp") {
                        is_cast = true;
                    }
                }
            }
            // TXT
            16 => {
                let mut tpos = 0;
                while tpos < rdata.len() {
                    let tlen = rdata[tpos] as usize;
                    tpos += 1;
                    if tpos + tlen > rdata.len() {
                        break;
                    }
                    if let Ok(entry) = std::str::from_utf8(&rdata[tpos..tpos + tlen]) {
                        if let Some(val) = entry.strip_prefix("fn=") {
                            friendly_name = Some(val.to_string());
                        } else if let Some(val) = entry.strip_prefix("md=") {
                            model = Some(val.to_string());
                        } else if let Some(val) = entry.strip_prefix("id=") {
                            id = Some(val.to_string());
                        }
                    }
                    tpos += tlen;
                }
            }
            // SRV
            33 if rdlen >= 6 => {
                port = u16::from_be_bytes([rdata[4], rdata[5]]);
            }
            // A
            1 if rdlen == 4 => {
                ipv4 = Some(Ipv4Addr::new(rdata[0], rdata[1], rdata[2], rdata[3]).to_string());
            }
            _ => {}
        }

        pos = rdata_end;
    }

    if !is_cast {
        return None;
    }
    let address = ipv4.unwrap_or_else(|| fallback_ip.to_string());
    let dev_id = id.unwrap_or_else(|| format!("{address}:{port}"));
    let dev_name = friendly_name.unwrap_or_else(|| format!("Cast device ({address})"));
    Some(CastDevice {
        id: dev_id,
        name: dev_name,
        model: model.unwrap_or_else(|| "Google Cast".to_string()),
        address,
        port,
    })
}
