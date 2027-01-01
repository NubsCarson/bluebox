import AppKit
import WebKit

private let server = URL(string: "http://127.0.0.1:4290")!
private let dataDir = ProcessInfo.processInfo.environment["BLUEBOX_DATA_DIR"]
    .map { URL(fileURLWithPath: $0) } ?? FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".bluebox")

private let waitingPage = """
<!doctype html><meta charset="utf-8"><title>Bluebox</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 14px/1.5 -apple-system, sans-serif; margin: 48px; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  p { margin: 0 0 20px; opacity: .7; }
  pre { font: 12px/1.5 ui-monospace, monospace; white-space: pre-wrap; opacity: .8; }
</style>
<h1 id="title">Bluebox is starting</h1>
<p id="hint">The Control Panel opens here when it is ready.</p>
<pre id="log"></pre>
<script>
  function say(line) { const log = document.getElementById("log"); log.textContent += line; scrollTo(0, document.body.scrollHeight); }
  function stopped() {
    document.getElementById("title").textContent = "Bluebox stopped";
    document.getElementById("hint").textContent = "What it said is below. Quit and open Bluebox again to start it.";
  }
</script>
"""

final class App: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate {
    private var window: NSWindow!
    private var web: WKWebView!
    private var child: Process?
    private var poll: Timer?
    private var waiting = false

    func applicationDidFinishLaunching(_ note: Notification) {
        NSApp.mainMenu = menu()
        web = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        web.uiDelegate = self
        web.navigationDelegate = self
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 1180, height: 820),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "Bluebox"
        window.appearance = NSAppearance(named: .darkAqua)
        window.isReleasedWhenClosed = false
        window.contentView = web
        window.setFrameAutosaveName("Bluebox")
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)

        waiting = true
        web.loadHTMLString(waitingPage, baseURL: nil)
        ready { running in
            if !running { self.start() }
            self.poll = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { _ in
                self.ready { if $0 { self.showControlPanel() } }
            }
        }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil)
        return true
    }

    func applicationWillTerminate(_ note: Notification) {
        guard let child, child.isRunning else { return }
        child.terminate()
        child.waitUntilExit()
    }

    private func ready(_ then: @escaping (Bool) -> Void) {
        var request = URLRequest(url: server.appendingPathComponent("health"))
        request.timeoutInterval = 2
        URLSession.shared.dataTask(with: request) { _, answer, _ in
            let ok = (answer as? HTTPURLResponse)?.statusCode == 200
            DispatchQueue.main.async { then(ok) }
        }.resume()
    }

    private func start() {
        let process = Process()
        let output = Pipe()
        process.executableURL = URL(fileURLWithPath: "/bin/sh")
        process.arguments = [Bundle.main.path(forResource: "launch", ofType: "sh")!]
        process.currentDirectoryURL = FileManager.default.homeDirectoryForCurrentUser
        process.standardOutput = output
        process.standardError = output
        output.fileHandleForReading.readabilityHandler = { handle in
            guard let text = String(data: handle.availableData, encoding: .utf8), !text.isEmpty else { return }
            DispatchQueue.main.async { self.say(text) }
        }
        process.terminationHandler = { _ in
            DispatchQueue.main.async {
                self.poll?.invalidate()
                if !self.waiting {
                    self.waiting = true
                    self.web.loadHTMLString(waitingPage, baseURL: nil)
                }
                self.web.evaluateJavaScript("stopped()")
            }
        }
        do {
            try process.run()
            child = process
        } catch {
            say("Bluebox could not start: \(error.localizedDescription)\n")
        }
    }

    private func say(_ text: String) {
        guard waiting, let json = try? JSONEncoder().encode(text), let literal = String(data: json, encoding: .utf8) else { return }
        web.evaluateJavaScript("say(\(literal))")
    }

    private func showControlPanel() {
        guard let key = try? String(contentsOf: dataDir.appendingPathComponent("console-key"), encoding: .utf8) else { return }
        poll?.invalidate()
        waiting = false
        var page = URLComponents(url: server.appendingPathComponent("console"), resolvingAgainstBaseURL: false)!
        page.fragment = "key=" + key.trimmingCharacters(in: .whitespacesAndNewlines)
        web.load(URLRequest(url: page.url!))
    }

    func webView(_ view: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url { NSWorkspace.shared.open(url) }
        return nil
    }

    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, action.navigationType == .linkActivated, url.host != server.host else {
            decisionHandler(.allow)
            return
        }
        NSWorkspace.shared.open(url)
        decisionHandler(.cancel)
    }

    private func menu() -> NSMenu {
        let bar = NSMenu()
        let app = NSMenu()
        app.addItem(withTitle: "About Bluebox", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Bluebox", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Bluebox", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = NSMenu(title: "Edit")
        edit.addItem(withTitle: "Undo", action: Selector(("undo:")), keyEquivalent: "z")
        edit.addItem(withTitle: "Redo", action: Selector(("redo:")), keyEquivalent: "Z")
        edit.addItem(.separator())
        edit.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        edit.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        edit.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        edit.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        let view = NSMenu(title: "View")
        view.addItem(withTitle: "Reload", action: #selector(WKWebView.reload(_:)), keyEquivalent: "r")
        let windows = NSMenu(title: "Window")
        windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        for submenu in [app, edit, view, windows] {
            let item = NSMenuItem()
            item.submenu = submenu
            bar.addItem(item)
        }
        NSApp.windowsMenu = windows
        return bar
    }
}

let delegate = App()
signal(SIGTERM, SIG_IGN)
let quit = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
quit.setEventHandler { NSApp.terminate(nil) }
quit.resume()
NSApplication.shared.delegate = delegate
NSApplication.shared.setActivationPolicy(.regular)
NSApplication.shared.run()
