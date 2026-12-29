#!/usr/bin/env bash
# Rebuild the road tiles the app routes on (mobile/public/roads). Needs Java 17+ and Python 3.
# Run after editing profiles/moto-twisty.brf, or now and then to pick up new map data
# (delete segments/ first to re-download it). Takes about 2 minutes.
set -euo pipefail
cd "$(dirname "$0")/.."
WEST=-76; SOUTH=40; EAST=-73; NORTH=45      # area covered, in degrees
VER=1.7.10; JAR=dist/brouter-$VER/brouter-$VER-all.jar
if [ ! -f "$JAR" ]; then
  mkdir -p dist
  curl -sfL -o dist/brouter.zip "https://github.com/abrensch/brouter/releases/download/v$VER/brouter-$VER.zip"
  unzip -q -o dist/brouter.zip -d dist && rm dist/brouter.zip
fi
mkdir -p segments
for tile in W75_N40 W80_N40; do             # 5x5 degree files that cover the area
  [ -f "segments/$tile.rd5" ] || curl -sf -o "segments/$tile.rd5" "https://brouter.de/brouter/segments4/$tile.rd5"
done
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
javac -cp "$JAR" -d "$TMP" road-data/ExtractRoads.java
java -Xmx3g -cp "$JAR:$TMP" ExtractRoads segments profiles/moto-twisty.brf $WEST $SOUTH $EAST $NORTH "$TMP/roads.txt"
rm -rf ../mobile/public/roads
python3 road-data/pack.py "$TMP/roads.txt" ../mobile/public/roads
