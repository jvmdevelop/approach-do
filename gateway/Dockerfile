FROM rust:1-slim-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=build /src/target/release/mydoc-gateway /usr/local/bin/
RUN useradd --create-home --home-dir /data gateway
USER gateway
WORKDIR /data
ENV GATEWAY_DB=/data/gateway.db
CMD ["sh", "-c", "GATEWAY_BIND=0.0.0.0:${PORT:-8787} exec mydoc-gateway"]
