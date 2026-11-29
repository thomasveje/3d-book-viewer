#!/bin/sh
# Make or update screenshot baselines inside the Playwright image (command in CLAUDE.md).
# A script, not an inline sh -c string, so no host shell gets to mangle the quoting.
sh tests/fixtures/make_test_pdfs.sh && npm ci && xvfb-run -a npx playwright test --update-snapshots
s=$?
# The container runs as root: give the files it wrote back to the repo's owner (matters on a Linux host).
chown -R "$(stat -c %u:%g .)" . 2>/dev/null
exit $s
