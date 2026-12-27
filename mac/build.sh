#!/bin/sh
# 打包「想到.app」。只有加系统能力、换图标名字、系统硬要求时才需要重跑；平时改代码不用。
# 用法：sh mac/build.sh 输出目录
set -e
here=$(cd "$(dirname "$0")" && pwd); code=$(cd "$here/../app" && pwd); apps=$(cd "$here/../../.." && pwd); out=${1:?要给输出目录}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; a="$tmp/想到.app"; mkdir -p "$a/Contents/MacOS" "$a/Contents/Resources" "$tmp/i.iconset"
swiftc -O -swift-version 5 -target arm64-apple-macos14 "$here/main.swift" -o "$a/Contents/MacOS/xiangdao"
swiftc "$here/icon.swift" -o "$tmp/icon"; "$tmp/icon" "$tmp/i.iconset"; iconutil -c icns "$tmp/i.iconset" -o "$a/Contents/Resources/icon.icns"
cat > "$a/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>app.joshlabs.xiangdao</string><key>CFBundleName</key><string>想到</string><key>CFBundleDisplayName</key><string>想到</string>
<key>CFBundleExecutable</key><string>xiangdao</string><key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleVersion</key><string>1</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSDesktopFolderUsageDescription</key><string>「想到」要读你桌面上 APP 文件夹里的项目文档，才能画成图。</string>
<key>XDCode</key><string>$code</string><key>XDApps</key><string>$apps</string></dict></plist>
P
plutil -lint "$a/Contents/Info.plist" >/dev/null
codesign --force --sign "Developer ID Application" "$a"; codesign --verify --strict "$a"
mkdir -p "$out"; rm -rf "$out/想到.app"; ditto "$a" "$out/想到.app"; du -sh "$out/想到.app"
