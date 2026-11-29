#!/bin/sh
# Generate the test PDFs inside the Playwright image, exactly as CI does, so screenshot
# baselines made locally (see CLAUDE.md) come from the same PDFs as in CI.
# Ubuntu's packages, because setup-python doesn't run in this container; same libraries as requirements.txt.
set -e
apt-get update -qq
apt-get install -y -qq --no-install-recommends python3-reportlab python3-pikepdf > /dev/null
python3 tests/fixtures/make_test_pdfs.py
