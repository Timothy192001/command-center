#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is not installed. Get it from https://nodejs.org and run this again."; read; exit 1; }
[ -d node_modules/electron/dist ] || { echo "First run: downloading the app engine, about 100 MB. One moment..."; npm install && npx install-electron; }
npx electron . &
sleep 3
