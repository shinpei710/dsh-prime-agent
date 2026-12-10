#!/usr/bin/env bash
set -euo pipefail

candidate=$(mktemp -d)
trap 'rm -rf -- "$candidate"' EXIT
git checkout-index --all --prefix="$candidate/"
docker run --rm --init --network none --user "$(id -u):$(id -g)" \
  --cap-drop ALL --security-opt no-new-privileges --env HOME=/prime-test-home \
  --tmpfs "/prime-test-home:rw,uid=$(id -u),gid=$(id -g),mode=0700" \
  --volume "$candidate:/candidate:ro" --volume "$GITHUB_WORKSPACE/node_modules:/dependencies:ro" \
  node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f sh -ec '
    mkdir /tmp/project
    cp -R /candidate/. /tmp/project
    cp -R /dependencies /tmp/project/node_modules
    cd /tmp/project
    npm run check:all
    diff -qr /candidate/lib lib
    npm pack --dry-run --ignore-scripts --json > /tmp/prime-pack.json
    node -p "require(\"/tmp/prime-pack.json\")[0].filename"
  '
