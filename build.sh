#!/bin/sh
set -eu
cd "$(dirname "$0")"
./update-ipathway.sh
ipathway="${IPATHWAY_DIR:-vendor/iPathway}"
classes=build/classes
mkdir -p "$classes"
rm -rf "$classes"/*
find "$ipathway/ipathway-core/src/main/java" src/main/java \
    -name '*.java' -print > build/sources.list

find "$ipathway/ipathway-cli/src/main/java" \
    -name '*.java' ! -name Main.java -print >> build/sources.list
javac --release 17 -d "$classes" @build/sources.list
if [ -d src/main/resources ]; then cp -R src/main/resources/. "$classes"/; fi

git -C "$ipathway" rev-parse --short HEAD > build/ipathway-version
cp build/ipathway-version "$classes/ipathway-version.properties"
jar --create --file build/istudio.jar --main-class com.clementcombier.istudio.StudioServer -C "$classes" .
echo "Built build/istudio.jar"
