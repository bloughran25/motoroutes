#!/usr/bin/env bash
# Local BRouter routing server. Usage: ./start.sh  → http://localhost:17777/brouter
set -euo pipefail
cd "$(dirname "$0")"
VER=1.7.10
JAR=dist/brouter-$VER/brouter-$VER-all.jar
if [ ! -f "$JAR" ]; then
  curl -sL -o /tmp/brouter.zip "https://github.com/abrensch/brouter/releases/download/v$VER/brouter-$VER.zip"
  unzip -q -o /tmp/brouter.zip -d dist && rm /tmp/brouter.zip
fi
mkdir -p segments
# 5x5 degree OSM tiles. W75_N40 = northern/central NJ, NY, CT, MA. Add more as needed.
for tile in W75_N40; do
  [ -f "segments/$tile.rd5" ] || curl -sf -o "segments/$tile.rd5" "https://brouter.de/brouter/segments4/$tile.rd5"
done
# args: segmentdir profiledir customprofiledir port maxthreads
exec java -Xmx1500m -cp "$JAR" btools.server.RouteServer segments profiles customprofiles 17777 8
