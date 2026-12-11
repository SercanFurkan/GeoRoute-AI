FROM postgres:17-trixie@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9

ARG POSTGIS_VERSION=3.7.0+dfsg-3.pgdg13+1

RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "postgresql-17-postgis-3=${POSTGIS_VERSION}" \
    && rm -rf /var/lib/apt/lists/*
