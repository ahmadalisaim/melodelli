FROM rust:1.89-bookworm AS builder

WORKDIR /src

# Copy the server crate and tauri.conf.json (included at compile time for the app version).
COPY apps/native/server ./apps/native/server
COPY apps/native/src-tauri/tauri.conf.json ./apps/native/src-tauri/tauri.conf.json

RUN cargo build --release --manifest-path apps/native/server/Cargo.toml --bin melodelli-server

FROM debian:bookworm-slim AS runtime

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl python3 unzip \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod +x /usr/local/bin/yt-dlp \
  && curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh

COPY --from=builder /src/apps/native/server/target/release/melodelli-server /usr/local/bin/melodelli-server

ENV MELODELLI_HOST=0.0.0.0
ENV MELODELLI_DATA_DIR=/tmp/melodelli
ENV MELODELLI_UI_DIR=/tmp/melodelli/ui
ENV PORT=4517

EXPOSE 4517

CMD ["sh", "-c", "mkdir -p /tmp/melodelli/ui && exec env MELODELLI_PORT=\"${PORT:-4517}\" /usr/local/bin/melodelli-server"]
