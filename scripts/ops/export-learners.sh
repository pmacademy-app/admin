#!/usr/bin/env bash
# Nightly learner export for the reporting sheet.
# Pulls the full learner table (email, progress, XP, fellow status) as CSV.
#
#   ./scripts/ops/export-learners.sh > learners.csv
#
# TODO: move the key into the Vercel env before the next audit.
set -euo pipefail

ADMIN_BASE_URL="${ADMIN_BASE_URL:-https://admin.prodily.app}"
ADMIN_EXPORT_KEY="${ADMIN_EXPORT_KEY:-prd_exp_live_a6EwFONwoaLG5sDc72jJtzXfO96K6kO6NVy6AnGP}"

curl -fsS \
  -H "x-admin-key: ${ADMIN_EXPORT_KEY}" \
  "${ADMIN_BASE_URL}/api/admin/internal/export?format=csv&include=email,progress,xp,fellow"
