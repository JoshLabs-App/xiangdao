// 「想到」Mac 壳：一个窗口 + 看着本机服务。没有业务界面，功能都在网页里，所以几乎不用再发新版。
import AppKit
import WebKit
import ServiceManagement

let env = ProcessInfo.processInfo.environment
let info = Bundle.main.infoDictionary ?? [:]
let port = env["PORT"] ?? "4917"
let code = URL(fileURLWithPath: env["XIANGDAO_CODE"] ?? info["XDCode"] as? String ?? "")   // 改代码的那份
let apps = env["XIANGDAO_APPS"] ?? info["XDApps"] as? String ?? ""
let dbFile = env["XIANGDAO_DB"] ?? code.appendingPathComponent("data/xiangdao.db").path
let home = URL(string: "http://localhost:\(port)/")!
let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(port == "4917" ? "想到" : "想到-\(port)")
let good = support.appendingPathComponent("上一版好的")                                  // 跑稳过的一份，坏了退回它
let log: FileHandle? = {
    try? FileManager.default.createDirectory(at: support, withIntermediateDirectories: true)
    let f = support.appendingPathComponent("日志.txt")
    if let n = try? FileManager.default.attributesOfItem(atPath: f.path)[.size] as? Int, n > 2_000_000 { try? FileManager.default.removeItem(at: f) }
    if !FileManager.default.fileExists(atPath: f.path) { FileManager.default.createFile(atPath: f.path, contents: nil) }
    let h = try? FileHandle(forWritingTo: f); h?.seekToEndOfFile(); return h
}()
func note(_ s: String) { log?.write("[壳 \(Date())] \(s)\n".data(using: .utf8)!) }

/// 拖进窗口的文件夹：网页拿不到路径，这里接住交给网页去「连上」；文件照旧交给网页导入
final class Web: WKWebView {
    override func performDragOperation(_ s: NSDraggingInfo) -> Bool {
        let urls = (s.draggingPasteboard.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL]) ?? []
        let dirs = urls.filter { let v = try? $0.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey]); return v?.isDirectory == true && v?.isPackage != true }.map(\.path)
        guard !dirs.isEmpty, let j = try? JSONSerialization.data(withJSONObject: dirs), let t = String(data: j, encoding: .utf8) else { return super.performDragOperation(s) }
        evaluateJavaScript("window.xdFolders && window.xdFolders(\(t))"); return true
    }
}

final class Shell: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    var window: NSWindow!, web: WKWebView!, server: Process?
    var onGood = false, quitting = false, shown = false, fails = 0, keepNo = 0, started = Date(), dog: Timer?, tag: NSStatusItem!, told = ""

    func applicationDidFinishLaunching(_ n: Notification) {
        let c = WKWebViewConfiguration()
        c.userContentController.add(self, name: "ready")
        // 高刷屏跑满 120 帧；系统不认这个开关就保持 60
        for f in (WKPreferences.value(forKey: "_features") as? [NSObject]) ?? [] where f.value(forKey: "key") as? String == "PreferPageRenderingUpdatesNear60FPSEnabled" {
            let s = NSSelectorFromString("_setEnabled:forFeature:")
            if c.preferences.responds(to: s) { typealias F = @convention(c) (NSObject, Selector, Bool, NSObject) -> Void; unsafeBitCast(c.preferences.method(for: s), to: F.self)(c.preferences, s, false, f) }
        }
        web = Web(frame: .zero, configuration: c)
        web.navigationDelegate = self; web.uiDelegate = self; web.isInspectable = true
        if let z = UserDefaults.standard.object(forKey: "pageZoom") as? Double { web.pageZoom = CGFloat(z) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 860), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "想到"; window.titleVisibility = .hidden; window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named: .aqua); window.backgroundColor = .white
        window.isReleasedWhenClosed = false; window.minSize = NSSize(width: 380, height: 480)
        window.contentView = web; window.center(); window.setFrameAutosaveName("main" + port)
        window.makeKeyAndOrderFront(nil); NSApp.activate()
        menus()
        tag = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        tag.button?.font = .monospacedDigitSystemFont(ofSize: 12, weight: .regular); tag.button?.title = "想到"; tagMenu([])
        begin()
        Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in self?.look() }
    }
    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows v: Bool) -> Bool { window.makeKeyAndOrderFront(nil); return true }
    func applicationWillTerminate(_ n: Notification) { quitting = true; server?.terminate() }

    // MARK: 服务
    func health(_ done: @escaping (Bool) -> Void) {
        var r = URLRequest(url: home.appendingPathComponent("health")); r.timeoutInterval = 3
        URLSession.shared.dataTask(with: r) { d, _, _ in
            let j = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }, ok = j?["app"] as? String == "xiangdao"
            DispatchQueue.main.async { if ok, let j { self.version(j) }; done(ok) }
        }.resume()
    }
    func begin() { health { ok in if ok { note("服务已经开着，直接用"); self.load() } else { self.start() } } }
    func start() {
        guard !quitting, server == nil else { return }
        let dir = onGood ? good : code
        guard let node = ["/opt/homebrew/bin/node", "/usr/local/bin/node"].first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else { return words("没找到 Node，装好后会自动打开") }
        let p = Process(); p.executableURL = URL(fileURLWithPath: node); p.arguments = ["server.ts"]; p.currentDirectoryURL = dir
        var e = env; for k in e.keys where k.hasPrefix("CLAUDE") || k.hasPrefix("ANTHROPIC") { e[k] = nil }
        e["PATH"] = "/opt/homebrew/bin:/usr/local/bin:\(NSHomeDirectory())/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        e["PORT"] = port; e["XIANGDAO_SHELL"] = "1"; e["XIANGDAO_CODE"] = code.path; e["XIANGDAO_APPS"] = apps; e["XIANGDAO_DB"] = dbFile
        p.environment = e; if let log { p.standardOutput = log; p.standardError = log }
        p.terminationHandler = { q in DispatchQueue.main.async { self.ended(q.terminationStatus) } }
        started = Date()
        do { try p.run(); server = p; note("开服务：\(onGood ? "上一版好的" : "最新")"); wait(40) } catch { note("开不了：\(error)"); later() }
    }
    func wait(_ n: Int) {
        health { ok in
            if ok { if self.shown { self.soonKeep() }; self.load() } else if n > 0, self.server != nil { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.wait(n - 1) } }
            else if let s = self.server { note("服务没反应"); s.terminate() }
        }
    }
    func ended(_ status: Int32) {
        server = nil; if quitting { return }
        if status == 75 { note("换新版"); onGood = false; fails = 0; return start() }   // 代码更新，马上重开；网页自己会重连
        note("服务停了，代码 \(status)")
        if Date().timeIntervalSince(started) < 15 { fails += 1 } else { fails = 0 }
        if !onGood, fails >= 2, FileManager.default.fileExists(atPath: good.appendingPathComponent("server.ts").path) { note("新版起不来，退回上一版好的"); onGood = true; fails = 0 }
        later()
    }
    func later() { DispatchQueue.main.asyncAfter(deadline: .now() + min(30, 0.5 + Double(fails) * 3)) { self.begin() } }
    // 每 5 秒看一眼：版本号跟上；用的是别处开的服务时，它停了就自己接手
    func look() { health { ok in if !ok, self.server == nil, self.shown { self.start() } } }

    // MARK: 网页
    func load() { if shown { return }; web.load(URLRequest(url: home)) }
    func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) {
        guard w.url?.host == "localhost" else { return }
        dog?.invalidate(); dog = Timer.scheduledTimer(withTimeInterval: 6, repeats: false) { _ in self.blank() }   // 6 秒没画出来算坏
    }
    func blank() {
        note("网页 6 秒没画出来"); shown = false
        if !onGood, server != nil, FileManager.default.fileExists(atPath: good.path) { onGood = true; note("退回上一版好的"); server?.terminate() } else { web.load(URLRequest(url: home)) }
    }
    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
        dog?.invalidate(); shown = true; fails = 0; note("网页画出来了")
        soonKeep()
    }
    func soonKeep() {
        keepNo += 1; let no = keepNo, since = Date()
        if !onGood, let s = server { DispatchQueue.main.asyncAfter(deadline: .now() + 20) { if no == self.keepNo, self.server === s, !self.onGood, self.shown, !self.touched(since) { self.keep() } } }
    }
    /// 画出来之后又有人改过文件，这一份就还没验过，不存
    func touched(_ since: Date) -> Bool {
        let fm = FileManager.default, names = ((try? fm.contentsOfDirectory(atPath: code.path)) ?? []).filter { $0.hasSuffix(".ts") || $0.hasSuffix(".json") } + ["web/index.html"]
        return names.contains { ((try? fm.attributesOfItem(atPath: code.appendingPathComponent($0).path)[.modificationDate]) as? Date ?? .distantPast) > since }
    }
    /// 跑稳 20 秒，存成「上一版好的」
    func keep() {
        let fm = FileManager.default, tmp = support.appendingPathComponent("正在存")
        do {
            try? fm.removeItem(at: tmp); try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
            for f in try fm.contentsOfDirectory(atPath: code.path) where f.hasSuffix(".ts") || f.hasSuffix(".json") || f == "web" { try fm.copyItem(at: code.appendingPathComponent(f), to: tmp.appendingPathComponent(f)) }
            if fm.fileExists(atPath: good.path) { _ = try fm.replaceItemAt(good, withItemAt: tmp) } else { try fm.moveItem(at: tmp, to: good) }
            note("存好这一版")
        } catch { note("没存成：\(error)") }
    }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { dog?.invalidate(); shown = false; DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self.begin() } }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { note("网页进程没了，重开"); w.reload() }
    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler d: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return d(.cancel) }
        if u.host == "localhost" || u.scheme == "about" { return d(.allow) }
        if ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }
        d(.cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? { if let u = a.request.url, ["http", "https"].contains(u.scheme ?? "") { NSWorkspace.shared.open(u) }; return nil }
    func words(_ s: String) { web.loadHTMLString("<body style='font:15px -apple-system;display:grid;place-items:center;height:90vh;color:#626a73'>\(s)", baseURL: nil); fails += 1; later() }

    // MARK: 屏幕顶上的版本号：第几版、什么时候换上的
    func version(_ j: [String: Any]) {
        func line(_ v: [String: Any]?, _ f: String) -> String? {
            guard let n = v?["n"] as? Int, n > 0, let at = v?["at"] as? Double else { return nil }
            let d = DateFormatter(); d.locale = Locale(identifier: "en_US_POSIX"); d.dateFormat = f
            return String(format: "V%03d", n) + "  " + d.string(from: Date(timeIntervalSince1970: at / 1000))
        }
        let v = j["v"] as? [String: Any], back = j["back"] as? Bool == true
        guard let top = line(v, "MM-dd HH:mm"), let full = line(v, "yyyy-MM-dd HH:mm") else { return }
        let past = ((j["recent"] as? [[String: Any]]) ?? []).filter { $0["n"] as? Int != v?["n"] as? Int }.prefix(8).compactMap { line($0, "yyyy-MM-dd HH:mm") }
        let all = [full, back ? "新代码有问题，先用这一版" : "已是最新，改好会自动换新"] + past
        if told == all.joined() { return }
        told = all.joined(); tag.button?.title = top; tagMenu(all)
    }
    func tagMenu(_ lines: [String]) {
        let m = NSMenu(); m.autoenablesItems = false
        for (i, s) in lines.enumerated() {
            if i == 2 { m.addItem(.separator()); m.addItem(.sectionHeader(title: "以前的版本")) }
            let l = NSMenuItem(title: s, action: nil, keyEquivalent: ""); l.isEnabled = false; m.addItem(l)
        }
        if !lines.isEmpty { m.addItem(.separator()) }
        let o = NSMenuItem(title: "打开想到", action: #selector(front), keyEquivalent: ""); o.target = self; m.addItem(o)
        m.addItem(NSMenuItem(title: "退出想到", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "")); tag.menu = m
    }
    @objc func front() { window.makeKeyAndOrderFront(nil); NSApp.activate() }

    // MARK: 菜单（只放系统必需的）
    @objc func atLogin(_ i: NSMenuItem) { let s = SMAppService.mainApp; do { if s.status == .enabled { try s.unregister() } else { try s.register() } } catch { note("登录打开没设成：\(error)") }; i.state = s.status == .enabled ? .on : .off }
    @objc func again() { shown = false; begin() }
    // 像别的 Mac 软件一样 ⌘+ / ⌘- / ⌘0 缩放整个界面，大小记住，下次打开照旧
    static let steps: [CGFloat] = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
    func setZoom(_ z: CGFloat) { web.pageZoom = z; UserDefaults.standard.set(Double(z), forKey: "pageZoom") }
    @objc func zoomIn() { setZoom(Shell.steps.first { $0 > web.pageZoom + 0.001 } ?? Shell.steps.last!) }
    @objc func zoomOut() { setZoom(Shell.steps.last { $0 < web.pageZoom - 0.001 } ?? Shell.steps.first!) }
    @objc func zoomReset() { setZoom(1) }
    /// 画布上的剪切/拷贝/粘贴：先交给网页（画布自己处理整枝），网页说不是它的事（正在输入框里打字）再走系统自带的
    func tgt(_ i: NSMenuItem) -> NSMenuItem { i.target = self; return i }
    func clip(_ k: String, _ fallback: Selector) {
        let t = k == "paste" ? (NSPasteboard.general.string(forType: .string) ?? "") : ""
        let arg = (try? JSONSerialization.data(withJSONObject: [t], options: [])).flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        web.evaluateJavaScript("window.xdClip ? window.xdClip('\(k)', \(arg)[0]) : false") { r, _ in
            if (r as? Bool) != true { NSApp.sendAction(fallback, to: nil, from: nil) }
        }
    }
    @objc func clipCut() { clip("cut", #selector(NSText.cut(_:))) }
    @objc func clipCopy() { clip("copy", #selector(NSText.copy(_:))) }
    @objc func clipPaste() { clip("paste", #selector(NSText.paste(_:))) }
    func menus() {
        let bar = NSMenu()
        func add(_ t: String, _ items: [NSMenuItem]) { let i = NSMenuItem(), m = NSMenu(title: t); items.forEach(m.addItem); i.submenu = m; bar.addItem(i) }
        func it(_ t: String, _ a: Selector?, _ k: String = "", _ shift: Bool = false) -> NSMenuItem { let i = NSMenuItem(title: t, action: a, keyEquivalent: k); if shift { i.keyEquivalentModifierMask = [.command, .shift] }; return i }
        let auto = it("登录时自动打开", #selector(atLogin(_:))); auto.target = self; auto.state = SMAppService.mainApp.status == .enabled ? .on : .off
        let re = it("重新载入", #selector(again), "r"); re.target = self
        add("想到", [auto, .separator(), it("隐藏", #selector(NSApplication.hide(_:)), "h"), it("退出想到", #selector(NSApplication.terminate(_:)), "q")])
        add("编辑", [it("撤销", Selector(("undo:")), "z"), it("重做", Selector(("redo:")), "z", true), .separator(), tgt(it("剪切", #selector(clipCut), "x")), tgt(it("拷贝", #selector(clipCopy), "c")), tgt(it("粘贴", #selector(clipPaste), "v")), it("全选", #selector(NSText.selectAll(_:)), "a")])
        let zi = it("放大", #selector(zoomIn), "="), zi2 = it("放大", #selector(zoomIn), "+"), zo = it("缩小", #selector(zoomOut), "-"), z0 = it("实际大小", #selector(zoomReset), "0")
        zi2.isHidden = true; zi2.allowsKeyEquivalentWhenHidden = true
        for i in [zi, zi2, zo, z0] { i.target = self }
        add("显示", [zi, zi2, zo, z0])
        add("窗口", [re, it("最小化", #selector(NSWindow.performMiniaturize(_:)), "m"), it("全屏", #selector(NSWindow.toggleFullScreen(_:)), "f", true), it("关闭窗口", #selector(NSWindow.performClose(_:)), "w")])
        NSApp.mainMenu = bar
    }
}
let app = NSApplication.shared, shell = Shell()
app.delegate = shell; app.setActivationPolicy(.regular); app.run()
