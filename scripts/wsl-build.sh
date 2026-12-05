#!/usr/bin/env bash
# Build/test/deploy the Anchor program inside WSL (sources live on the Windows side).
# From Windows:  wsl -d Ubuntu-24.04 -u root --exec bash <repo>/scripts/wsl-build.sh [build|test|deploy]
set -euo pipefail
. /root/.verdictrc
unset CARGO_TARGET_DIR
REPO="$(cd "$(dirname "$0")/.." && pwd)"
B=/root/vbuild
mkdir -p "$B"
# Build in the Linux filesystem (fast); target/ and fixtures/ stay in $B.
rsync -a --delete --exclude target --exclude fixtures --exclude node_modules --exclude app \
  --exclude .git --exclude .next "$REPO/" "$B/"
cd "$B"
case "${1:-build}" in
  build)  anchor build --arch v0 ;;
  test)   anchor build --arch v0 && cargo test -p verdict -- --nocapture --test-threads=1 ;;
  # Devnet only accepts SBPF v3 deployments now (SIMD-0500), which Solana CLI 3.x can't upload:
  # build v3 and upgrade through scripts/upgrade-program.cjs. LiteSVM tests still need v0 above.
  deploy) anchor build --arch v3 && cp "$REPO/scripts/upgrade-program.cjs" /root/vscripts/ &&
          (cd /root/vscripts && node upgrade-program.cjs "$B/target/deploy/verdict.so"             9RxHa1XRtmFbzRuZfdUUgisyDzkNayaqYKJXthdFJ2Po /root/.config/solana/id.json "${RPC:-https://api.devnet.solana.com}") ;;
esac
mkdir -p "$REPO/app/src/idl"
cp target/idl/verdict.json "$REPO/app/src/idl/verdict.json"
cp target/types/verdict.ts "$REPO/app/src/idl/verdict.ts" 2>/dev/null || true
