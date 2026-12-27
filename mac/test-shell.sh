#!/bin/sh
# 编一个「测试壳」（不装进 /Applications，不动真壳）：用的是同一份 main.swift，一个字没改；
# 只是 Info.plist 的名字和图标不同（图标上有红色 TEST 条），端口、代码文件夹、库都由启动时的环境变量给（壳本来就认 PORT、XIANGDAO_CODE、XIANGDAO_DB）。
# 用法：sh mac/test-shell.sh 输出目录   → 输出目录/想到测试壳.app；启动用 open -g -n（后台，不抢前台），只按 pid 关。
set -e
here=$(cd "$(dirname "$0")" && pwd); out=${1:?要给输出目录}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT; a="$tmp/想到测试壳.app"; mkdir -p "$a/Contents/MacOS" "$a/Contents/Resources" "$tmp/i.iconset"
nice -n 10 swiftc -O -swift-version 5 -target arm64-apple-macos14 "$here/main.swift" -o "$a/Contents/MacOS/xiangdao"
swiftc "$here/icon.swift" -o "$tmp/icon"; "$tmp/icon" "$tmp/i.iconset"
cat > "$tmp/mark.swift" <<'S'
import AppKit
for f in CommandLine.arguments.dropFirst() {
    guard let img = NSImage(contentsOfFile: f), let rep = NSBitmapImageRep(data: img.tiffRepresentation!) else { continue }
    let w = CGFloat(rep.pixelsWide), h = CGFloat(rep.pixelsHigh), out = NSImage(size: NSSize(width: w, height: h))
    out.lockFocus(); img.draw(in: NSRect(x: 0, y: 0, width: w, height: h))
    NSColor(red: 0.85, green: 0.1, blue: 0.1, alpha: 1).setFill(); NSRect(x: 0, y: h * 0.36, width: w, height: h * 0.28).fill()
    let s = NSAttributedString(string: "TEST", attributes: [.font: NSFont.boldSystemFont(ofSize: h * 0.22), .foregroundColor: NSColor.white]); let z = s.size(); s.draw(at: NSPoint(x: (w - z.width) / 2, y: h * 0.5 - z.height / 2))
    out.unlockFocus(); try? NSBitmapImageRep(data: out.tiffRepresentation!)?.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: f))
}
S
swiftc "$tmp/mark.swift" -o "$tmp/mark"; "$tmp/mark" "$tmp"/i.iconset/*.png; iconutil -c icns "$tmp/i.iconset" -o "$a/Contents/Resources/icon.icns"
cat > "$a/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>app.joshlabs.xiangdao.testshell</string><key>CFBundleName</key><string>想到测试壳</string><key>CFBundleDisplayName</key><string>想到测试壳</string>
<key>CFBundleExecutable</key><string>xiangdao</string><key>CFBundleIconFile</key><string>icon</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>test</string><key>CFBundleVersion</key><string>1</string><key>LSMinimumSystemVersion</key><string>14.0</string><key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>XDCode</key><string>/nonexistent</string><key>XDApps</key><string>/nonexistent</string></dict></plist>
P
plutil -lint "$a/Contents/Info.plist" >/dev/null; codesign --force --sign - "$a"; mkdir -p "$out"; rm -rf "$out/想到测试壳.app"; ditto "$a" "$out/想到测试壳.app"; echo "$out/想到测试壳.app"
