# --------------------------------------------------------------------------
#  This Dockerfile is used to build /apps/renderer.
#
# TODO:
#   - Implement docker-compose and move this file in /apps/renderer.
# --------------------------------------------------------------------------

# --------------------------------------------------------------------------
# NOTE: 
# I tried to optimize this Dockerfile using Turbo pruning but 
# I ran into an issue. Tracking here:
#
# https://github.com/Jordan-Loeser/pixiedust-express/issues/14
# --------------------------------------------------------------------------

# Full (not -slim) image: the pixiedust build runs `git submodule update` for
# fonts, which needs git. No system libraries are needed for the canvas:
# @napi-rs/canvas ships prebuilt Skia binaries.
FROM node:22.12.0 as base

# Add package file
WORKDIR /app
COPY . .

# Install deps
RUN yarn install

# Build dist for renderer
RUN yarn build --filter=renderer

CMD ["node", "apps/renderer/dist/index.js"]
