#!/usr/bin/env bash
# Builds the AMS Android app (android/AMS.apk) without Android Studio, with Google's official build tools.
# Needs: Java 17+ and an unzipped Android build-tools 35 folder (aapt2, d8, zipalign, apksigner) and platform 35 android.jar:
#   https://dl.google.com/android/repository/build-tools_r35.0.1_linux.zip
#   https://dl.google.com/android/repository/platform-35_r02.zip
# usage: BT=/path/to/build-tools ANDROID_JAR=/path/to/android.jar KEYSTORE=/path/to/ams-release.p12 KEYPASS=... ./build.sh
# Keep the keystore and its password safe and OUT of git: every future update must be signed with the same key.
set -euo pipefail
cd "$(dirname "$0")"
: "${BT:?set BT}" "${ANDROID_JAR:?set ANDROID_JAR}" "${KEYSTORE:?set KEYSTORE}" "${KEYPASS:?set KEYPASS}"
OUT=build; rm -rf $OUT; mkdir -p $OUT/gen $OUT/classes $OUT/dex

"$BT/aapt2" compile --dir res -o $OUT/res.zip
"$BT/aapt2" link -o $OUT/base.apk -I "$ANDROID_JAR" --manifest AndroidManifest.xml --java $OUT/gen $OUT/res.zip --auto-add-overlay --min-sdk-version 24 --target-sdk-version 35
javac -nowarn --release 11 -cp "$ANDROID_JAR" -d $OUT/classes $(find src $OUT/gen -name '*.java') 2>&1 | grep -v "^warning: \[options\]\|^1 warning" || true
"$BT/d8" --release --min-api 24 --lib "$ANDROID_JAR" --output $OUT/dex $(find $OUT/classes -name '*.class')
cp $OUT/base.apk $OUT/unsigned.apk && (cd $OUT/dex && zip -q -j ../unsigned.apk classes.dex)
"$BT/zipalign" -f -p 4 $OUT/unsigned.apk $OUT/aligned.apk
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYPASS --ks-key-alias ams --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out AMS.apk $OUT/aligned.apk
"$BT/apksigner" verify --verbose AMS.apk | head -5
echo "Built android/AMS.apk"
