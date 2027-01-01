# syntax=docker/dockerfile:1
FROM ruby:4.0-slim-bookworm AS runtime

ENV HOME=/opt/legion GEM_HOME=/opt/legion/gems
ENV PATH="${GEM_HOME}/bin:${PATH}"
WORKDIR /opt/legion
# Debian's MySQL-compatible client library and PostgreSQL libpq stay in the runtime.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates libmariadb3 libpq5 libsnappy1v5 libsqlite3-0 tzdata && \
    rm -rf /var/lib/apt/lists/* && \
    useradd --system --user-group --home-dir "$HOME" legion && \
    mkdir -p /etc/legionio/settings && \
    install -d -o legion -g legion .legionio .legionio/settings data logs

FROM runtime AS build
COPY install-gem.sh /tmp/build/
ARG GEM_VERSION
ARG GEM_SHA256
RUN --mount=type=tmpfs,target=/opt/legion/gems/cache \
    sh /tmp/build/install-gem.sh legionio && \
    gem install --remote --no-document legion-rbac lex-node sqlite3 snappy && \
    gem install --remote --no-document --platform ruby pg -- --with-pg-config=/usr/bin/pg_config && \
    gem install --remote --no-document --platform ruby mysql2 -- --with-mysql-config=/usr/bin/mysql_config

FROM runtime
COPY --from=build /opt/legion/gems /opt/legion/gems
USER legion
CMD ["legionio", "start"]
