#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SafariServices
import SwiftUI

public struct RootView: View {
    @Bindable var store: BlueboxStore
    @State private var presentedAuthURL: URL?

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        ZStack(alignment: .top) {
            BlueboxTheme.obsidian.ignoresSafeArea()

            if store.isBootstrapping && !store.state.session.isSignedIn {
                bootstrappingView
                    .transition(.opacity)
            } else if !store.state.session.isSignedIn {
                PhoneSignInView(store: store, onOpenWebSignIn: openWebSignIn)
                    .transition(.opacity)
            } else {
                mainTabs
                    .transition(.opacity)
            }

            if let banner = activeBanner {
                bannerOverlay(message: banner.message, isError: banner.isError)
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .zIndex(50)
            }
        }
        .animation(.spring(response: 0.34, dampingFraction: 0.86), value: store.state.session.isSignedIn)
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.bannerError)
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.bannerSuccess)
        .onChange(of: store.pendingAuthURL) { _, url in
            guard let url else { return }
            presentedAuthURL = url
            store.pendingAuthURL = nil
        }
        .sheet(isPresented: Binding(
            get: { presentedAuthURL != nil },
            set: { if !$0 { presentedAuthURL = nil } }
        ), onDismiss: {
            Task { await store.handleSceneBecameActive() }
        }) {
            if let url = presentedAuthURL {
                WebAuthSafariSheet(url: url)
                    .ignoresSafeArea()
            }
        }
    }

    private func openWebSignIn() {
        if let url = store.webSignInURL {
            presentedAuthURL = url
        }
    }

    private var bootstrappingView: some View {
        VStack(spacing: 16) {
            BlueboxMark(size: 62)
            ProgressView()
                .tint(BlueboxTheme.electricBlueGlow)
            Text("Connecting to Bluebox…")
                .font(.system(size: 14, weight: .medium))
                .foregroundStyle(BlueboxTheme.creamMuted)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var mainTabs: some View {
        TabView(selection: $store.selectedTab) {
            CallComposerView(store: store)
                .tabItem {
                    Label("Dial", systemImage: "phone.arrow.up.right.fill")
                }
                .tag(AppTab.dial)

            LiveCallsView(store: store)
                .tabItem {
                    Label("Live", systemImage: "waveform")
                }
                .badge(store.state.activeCalls.count)
                .tag(AppTab.live)

            NumbersAndPlanView(store: store)
                .tabItem {
                    Label("Account", systemImage: "person.crop.circle.badge.checkmark")
                }
                .tag(AppTab.numbers)
        }
        .tint(BlueboxTheme.electricBlueGlow)
    }

    private var activeBanner: (message: String, isError: Bool)? {
        if let err = store.bannerError, !err.isEmpty {
            return (err, true)
        }
        if let ok = store.bannerSuccess, !ok.isEmpty {
            return (ok, false)
        }
        return nil
    }

    private func bannerOverlay(message: String, isError: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .foregroundStyle(isError ? BlueboxTheme.hangupRed : BlueboxTheme.verifiedGreen)
                Text(message)
                    .font(.system(size: 13.5, weight: .medium))
                    .foregroundStyle(BlueboxTheme.cream)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    store.clearBanners()
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(BlueboxTheme.creamMuted)
                        .padding(6)
                }
                .accessibilityLabel("Dismiss")
            }

            if isError, let action = store.recoveryAction {
                switch action {
                case .getDedicatedNumber:
                    Button {
                        store.clearBanners()
                        store.selectedTab = .numbers
                    } label: {
                        Label("Set Up Dedicated Bluebox Number", systemImage: "phone.badge.plus")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(BlueboxTheme.electricBlue, in: Capsule())
                    }
                    .buttonStyle(.plain)
                case .openWebSignIn:
                    Button {
                        store.clearBanners()
                        openWebSignIn()
                    } label: {
                        Label("Open Web Sign-In", systemImage: "safari")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(BlueboxTheme.electricBlue, in: Capsule())
                    }
                    .buttonStyle(.plain)
                case .managePlanOnline:
                    // Apple Guideline 3.1.3(b): neutral informational guidance only — no clickable payment/checkout link
                    EmptyView()
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(BlueboxTheme.obsidianElevated)
                .shadow(color: .black.opacity(0.45), radius: 14, y: 6)
        )
        .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(isError ? BlueboxTheme.hangupRed.opacity(0.55) : BlueboxTheme.verifiedGreen.opacity(0.45), lineWidth: 1)
        }
    }
}

private struct WebAuthSafariSheet: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        let vc = SFSafariViewController(url: url)
        vc.preferredBarTintColor = UIColor(red: 0x0F / 255.0, green: 0x0C / 255.0, blue: 0x0A / 255.0, alpha: 1.0)
        vc.preferredControlTintColor = UIColor(red: 0x3D / 255.0, green: 0x73 / 255.0, blue: 0xFF / 255.0, alpha: 1.0)
        return vc
    }

    func updateUIViewController(_ uiViewController: SFSafariViewController, context: Context) {}
}
