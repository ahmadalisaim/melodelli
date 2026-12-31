//! DNS-over-HTTPS (DoH) resolver with Cloudflare and Google failover.

use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{Error, Result};
use crate::youtube::unreachable;

const DOH_ENDPOINTS: [&str; 2] =
    ["https://cloudflare-dns.com/dns-query", "https://dns.google/dns-query"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DohResult {
    pub host: String,
    pub record_type: String,
    pub addresses: Vec<String>,
    pub provider: String,
}

pub async fn resolve(http: &Client, host: &str, record_type: &str) -> Result<DohResult> {
    let h = host.trim();
    if h.is_empty() || h.len() > 253 || h.contains(char::is_whitespace) {
        return Err(Error::bad("host"));
    }
    let rtype = match record_type.trim().to_ascii_uppercase().as_str() {
        "AAAA" => "AAAA",
        _ => "A",
    };
    let mut last_err = Error::failed("No DoH endpoints configured");
    for endpoint in DOH_ENDPOINTS {
        let resp = http
            .get(endpoint)
            .header("accept", "application/dns-json")
            .timeout(Duration::from_secs(6))
            .query(&[("name", h), ("type", rtype)])
            .send()
            .await;
        match resp {
            Ok(ans) if ans.status().is_success() => {
                let body: Value = ans.json().await.map_err(unreachable)?;
                let addresses = parse_addresses(&body);
                return Ok(DohResult {
                    host: h.to_owned(),
                    record_type: rtype.to_owned(),
                    addresses,
                    provider: endpoint.to_owned(),
                });
            }
            Ok(ans) => {
                last_err = Error::failed(format!("DoH answered {}", ans.status()));
            }
            Err(e) => {
                last_err = unreachable(e);
            }
        }
    }
    Err(last_err)
}

fn parse_addresses(body: &Value) -> Vec<String> {
    body.get("Answer")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter(|item| matches!(item.get("type").and_then(Value::as_u64), Some(1 | 28)))
                .filter_map(|item| item.get("data").and_then(Value::as_str).map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_a_and_aaaa_answers() {
        let raw = json!({
            "Status": 0,
            "Answer": [
                { "name": "example.com.", "type": 5, "data": "alias.example.com." },
                { "name": "alias.example.com.", "type": 1, "data": "93.184.216.34" },
                { "name": "alias.example.com.", "type": 28, "data": "2606:2800:220:1:248:1893:25c8:1946" }
            ]
        });
        let addrs = parse_addresses(&raw);
        assert_eq!(addrs, vec!["93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]);
    }
}
