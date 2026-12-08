import SwiftUI
import UIKit
import WebKit

/// The game runs as the same web page as the browser version, bundled in the app (works offline
/// except for online races). The page talks to the app through `window.RTNative.post(...)`.
struct GameView: UIViewRepresentable {
    func makeCoordinator() -> NativeBridge { NativeBridge() }

    func makeUIView(context: Context) -> WKWebView {
        let bridge = context.coordinator
        let contents = WKUserContentController()
        contents.add(bridge, name: "native")
        contents.addUserScript(WKUserScript(source: NativeBridge.bootstrapScript(), injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let config = WKWebViewConfiguration()
        config.userContentController = contents
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()          // keeps name, best times and settings

        let web = WKWebView(frame: .zero, configuration: config)
        let background = UIColor(red: 0x14 / 255, green: 0x14 / 255, blue: 0x2B / 255, alpha: 1)
        web.isOpaque = false
        web.backgroundColor = background
        web.scrollView.backgroundColor = background
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        web.navigationDelegate = bridge
        #if DEBUG
        web.isInspectable = true                      // Safari > Develop > Simulator
        #endif
        bridge.webView = web

        if let index = Bundle.main.url(forResource: "index", withExtension: "html") {
            web.loadFileURL(index, allowingReadAccessTo: Bundle.main.bundleURL)
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

final class NativeBridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    weak var webView: WKWebView?

    /// Defines window.RTNative before the game's scripts run.
    static func bootstrapScript() -> String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        var join = "null"
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-join"), i + 1 < args.count {
            let code = args[i + 1].uppercased().filter { $0.isLetter || $0.isNumber }
            join = "\"\(code.prefix(8))\""
        }
        return """
        window.RTNative = {
          isApp: true, platform: 'ios', version: '\(version)',
          launch: { join: \(join) },
          post: function (m) { window.webkit.messageHandlers.native.postMessage(m); }
        };
        """
    }

    // Messages from the page: haptics, the share sheet, keeping the screen on during a race.
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "haptic":
            haptic(body["style"] as? String ?? "light")
        case "share":
            share(text: body["text"] as? String ?? "", url: body["url"] as? String)
        case "awake":
            UIApplication.shared.isIdleTimerDisabled = (body["on"] as? Bool) ?? false
        default:
            break
        }
    }

    private func haptic(_ style: String) {
        switch style {
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "error": UINotificationFeedbackGenerator().notificationOccurred(.error)
        case "heavy": UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    private func share(text: String, url: String?) {
        var items: [Any] = [text]
        if let url, let u = URL(string: url) { items.append(u) }
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        guard let top = Self.topViewController() else { return }
        if let pop = sheet.popoverPresentationController, let view = webView {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        }
        top.present(sheet, animated: true)
    }

    private static func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.keyWindow?.rootViewController
        while let presented = top?.presentedViewController { top = presented }
        return top
    }

    // Links to the web (none today) open in Safari, not inside the game.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = action.request.url, let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https", action.navigationType == .linkActivated {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    // If iOS kills the page in the background, load it again.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}
