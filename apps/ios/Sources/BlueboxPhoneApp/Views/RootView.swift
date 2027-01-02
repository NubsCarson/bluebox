#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

public struct RootView: View {
    @Bindable var store: BlueboxStore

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
                PhoneSignInView(store: store)
                    .transition(.opacity)
            } else {
                mainTabs
                    .transition(.opacity)
            }

            VStack(spacing: 8) {
                if let banner = activeBanner {
                    bannerOverlay(message: banner.message, isError: banner.isError)
                        .transition(.move(edge: .top).combined(with: .opacity))
                } else if let issue = store.connectionIssue, !issue.isEmpty, store.state.session.isSignedIn {
                    quietConnectionPill(issue)
                        .transition(.opacity)
                }
            }
            .padding(.horizontal, 16)
            .padding(.top, 8)
            .zIndex(50)
        }
        .animation(.spring(response: 0.34, dampingFraction: 0.86), value: store.state.session.isSignedIn)
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.bannerError)
        .animation(.spring(response: 0.3, dampingFraction: 0.85), value: store.bannerSuccess)
        .animation(.easeInOut(duration: 0.2), value: store.connectionIssue)
    }

    private var bootstrappingView: some View {
        VStack(spacing: 16) {
            BlueboxMark(size: 62)
            ProgressView()
                .tint(BlueboxTheme.electricBlueGlow)
            Text("Connecting to Bluebox…")
                .font(.subheadline.weight(.medium))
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

    private func quietConnectionPill(_ text: String) -> some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.exclamationmark")
                .foregroundStyle(BlueboxTheme.callerAmber)
            Text(text)
                .font(.footnote.weight(.medium))
                .foregroundStyle(BlueboxTheme.creamMuted)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 7)
        .background(BlueboxTheme.obsidianElevated, in: Capsule())
        .overlay { Capsule().strokeBorder(BlueboxTheme.hairline, lineWidth: 1) }
    }

    private func bannerOverlay(message: String, isError: Bool) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                    .foregroundStyle(isError ? BlueboxTheme.hangupRed : BlueboxTheme.verifiedGreen)
                Text(message)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(BlueboxTheme.cream)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    store.clearBanners()
                } label: {
                    Image(systemName: "xmark")
                        .font(.caption.weight(.bold))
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
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .background(BlueboxTheme.electricBlue, in: Capsule())
                    }
                    .buttonStyle(.plain)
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
