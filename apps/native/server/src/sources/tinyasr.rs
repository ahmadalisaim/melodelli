//! Optional TinyASR offline voice search model manager (on-demand download + SHA-256 check).

use std::fs;
use std::io::Write;
use std::path::{Path as FilePath, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::error::{Error, Result};
use crate::jobs::lock;
use crate::youtube::unreachable;

const MODEL_HOST: &str =
    "https://raw.githubusercontent.com/dkaraush/tinyasr/b96f6cd1c8d98f86b74098f58cad70a89b64b7c6/models";

struct ModelPart {
    name: &'static str,
    size: u64,
    sha256: &'static str,
}

const PARTS: [ModelPart; 2] = [
    ModelPart {
        name: "hi-mr-ur.tzf.gz",
        size: 31_845_599,
        sha256: "5f537351717b1770462a9d5b5c073e02a8f861b7610afcf517f7b7127cff3840",
    },
    ModelPart {
        name: "silero_vad.onnx.gz",
        size: 1_936_861,
        sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    },
];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct TinyAsrStatus {
    pub state: String,
    pub bytes: u64,
    pub total_bytes: u64,
    pub dir: String,
    pub error: Option<String>,
}

pub struct TinyAsrManager {
    http: Client,
    dir: PathBuf,
    status: Mutex<TinyAsrStatus>,
}

impl TinyAsrManager {
    pub fn new(http: Client, data_dir: &FilePath) -> Arc<TinyAsrManager> {
        let dir = data_dir.join("tinyasr");
        let total_bytes: u64 = PARTS.iter().map(|p| p.size).sum();
        let ready = all_present(&dir);
        let bytes = if ready { dir_bytes(&dir) } else { 0 };
        Arc::new(TinyAsrManager {
            http,
            dir: dir.clone(),
            status: Mutex::new(TinyAsrStatus {
                state: if ready { "ready" } else { "missing" }.to_owned(),
                bytes,
                total_bytes,
                dir: dir.display().to_string(),
                error: None,
            }),
        })
    }

    pub fn status(&self) -> TinyAsrStatus {
        let mut st = lock(&self.status).clone();
        if st.state != "downloading" {
            let ready = all_present(&self.dir);
            st.state = if ready { "ready" } else { "missing" }.to_owned();
            st.bytes = if ready { dir_bytes(&self.dir) } else { 0 };
        }
        st
    }

    pub async fn download(&self) -> Result<TinyAsrStatus> {
        {
            let mut st = lock(&self.status);
            if st.state == "downloading" {
                return Ok(st.clone());
            }
            if all_present(&self.dir) {
                st.state = "ready".to_owned();
                st.bytes = dir_bytes(&self.dir);
                st.error = None;
                return Ok(st.clone());
            }
            st.state = "downloading".to_owned();
            st.bytes = 0;
            st.error = None;
        }

        let res = self.fetch_all().await;
        let mut st = lock(&self.status);
        match res {
            Ok(bytes) => {
                st.state = "ready".to_owned();
                st.bytes = bytes;
                st.error = None;
                Ok(st.clone())
            }
            Err(e) => {
                st.state = "failed".to_owned();
                st.error = Some(format!("{e:?}"));
                Err(e)
            }
        }
    }

    async fn fetch_all(&self) -> Result<u64> {
        fs::create_dir_all(&self.dir)
            .map_err(|e| Error::failed(format!("Cannot create tinyasr dir: {e}")))?;
        let mut done = 0u64;
        for part in PARTS {
            let target = self.dir.join(part.name);
            let tmp = self.dir.join(format!("{}.part", part.name));
            let url = format!("{MODEL_HOST}/{}", part.name);
            let resp = self
                .http
                .get(&url)
                .timeout(Duration::from_secs(180))
                .send()
                .await
                .map_err(unreachable)?;
            if !resp.status().is_success() {
                return Err(Error::failed(format!(
                    "TinyASR download answered {} for {}",
                    resp.status(),
                    part.name
                )));
            }
            let data = resp.bytes().await.map_err(unreachable)?;
            let digest = hex_sha256(&data);
            if digest != part.sha256 {
                return Err(Error::failed(format!("SHA-256 mismatch for {}", part.name)));
            }
            let mut f = fs::File::create(&tmp)
                .map_err(|e| Error::failed(format!("Cannot write {}: {e}", part.name)))?;
            f.write_all(&data)
                .map_err(|e| Error::failed(format!("Cannot write {}: {e}", part.name)))?;
            drop(f);
            fs::rename(&tmp, &target)
                .map_err(|e| Error::failed(format!("Cannot finalize {}: {e}", part.name)))?;
            done += data.len() as u64;
            lock(&self.status).bytes = done;
        }
        Ok(done)
    }

    pub fn remove(&self) -> Result<TinyAsrStatus> {
        if self.dir.exists() {
            fs::remove_dir_all(&self.dir)
                .map_err(|e| Error::failed(format!("Cannot remove tinyasr models: {e}")))?;
        }
        let mut st = lock(&self.status);
        st.state = "missing".to_owned();
        st.bytes = 0;
        st.error = None;
        Ok(st.clone())
    }
}

fn all_present(dir: &FilePath) -> bool {
    PARTS.iter().all(|p| dir.join(p.name).is_file())
}

fn dir_bytes(dir: &FilePath) -> u64 {
    PARTS.iter().filter_map(|p| fs::metadata(dir.join(p.name)).ok().map(|m| m.len())).sum()
}

fn hex_sha256(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_sha256_hex() {
        assert_eq!(
            hex_sha256(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn starts_missing_in_empty_temp_dir() {
        let dir =
            std::env::temp_dir().join(format!("melodelli-tinyasr-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mgr = TinyAsrManager::new(Client::new(), &dir);
        let st = mgr.status();
        assert_eq!(st.state, "missing");
        assert_eq!(st.bytes, 0);
        assert_eq!(st.total_bytes, 31_845_599 + 1_936_861);
        let _ = fs::remove_dir_all(&dir);
    }
}
