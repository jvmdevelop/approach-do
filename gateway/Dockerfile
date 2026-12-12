FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim AS litestream
ADD --checksum=sha256:4e1688865b0b3e064de9ca3c6b4145389c4835b05c416e584f034b9c3bf424f6 https://github.com/benbjohnson/litestream/releases/download/v0.5.20/litestream-0.5.20-linux-x86_64.tar.gz /tmp/litestream.tar.gz
RUN tar -xzf /tmp/litestream.tar.gz -C /usr/local/bin litestream

FROM debian:bookworm-slim
COPY --from=build /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=build /src/target/release/mydoc-gateway /usr/local/bin/
COPY --from=litestream /usr/local/bin/litestream /usr/local/bin/
COPY litestream.yml /etc/litestream.yml
COPY start.sh /usr/local/bin/start.sh
COPY expo-link /srv/expo-link
RUN useradd --create-home --home-dir /data gateway
USER gateway
WORKDIR /data
ENV GATEWAY_DB=/data/gateway.db
ENV GATEWAY_EXPO_DIR=/srv/expo-link
CMD ["sh", "/usr/local/bin/start.sh"]
