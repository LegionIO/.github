# syntax=docker/dockerfile:1
ARG BASE_IMAGE=ghcr.io/legionio/legionio:latest
FROM ${BASE_IMAGE} AS worker

# Keep extension dependencies separate and retain Ruby's default gem paths.
ENV GEM_HOME=/opt/legion/lex GEM_PATH=/opt/legion/lex:/opt/legion/gems:
ENV PATH="${GEM_HOME}/bin:${PATH}" \
    LEGION_SETTINGS_DIRS=/opt/legion/defaults:/etc/legionio/settings
COPY worker.json /opt/legion/defaults/worker.json

FROM worker AS build
USER root
COPY install-gem.sh *.gem /tmp/build/
RUN sh /tmp/build/install-gem.sh

FROM worker
COPY --from=build /opt/legion/lex /opt/legion/lex
