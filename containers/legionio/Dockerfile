# syntax=docker/dockerfile:1
FROM ruby:3.4-slim-bookworm AS runtime

ENV HOME=/opt/legion GEM_HOME=/opt/legion/gems
ENV PATH="${GEM_HOME}/bin:${PATH}"
WORKDIR /opt/legion
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates libmariadb3 libpq5 libsnappy1v5 libsqlite3-0 tzdata && \
    rm -rf /var/lib/apt/lists/* && \
    useradd --system --user-group --home-dir "$HOME" legion && \
    mkdir -p /etc/legionio/settings && \
    install -d -o legion -g legion .legionio .legionio/settings data logs

FROM runtime AS build
COPY install-gem.sh *.gem /tmp/build/
RUN sh /tmp/build/install-gem.sh pg mysql2 sqlite3 snappy

FROM runtime
COPY --from=build /opt/legion/gems /opt/legion/gems
USER legion
CMD ["legionio", "start"]
