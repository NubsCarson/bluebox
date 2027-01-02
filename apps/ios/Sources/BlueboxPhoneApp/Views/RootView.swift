#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

public struct RootView: View {
    @Bindable var store: BlueboxStore
    @Environment(\.openURL) private var openURL

    public init(store: BlueboxStore) {
        self.store = store
    }

    public var body: some View {
        ZStack(alignment: .top) {
            BlueboxTheme.obsidian.ignoresSafeArea()

            if !store.state.session.isSignedIn {
                PhoneSignInView(store: store)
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
        .onChange(of: store.pendingCheckoutURL) { _, url in
            guard let url else { return }
            openURL(url)
            store.pendingCheckoutURL = nil
        }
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
                    Label("Numbers", systemImage: "person.crop.circle.badge.checkmark")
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
        HStack(spacing: 10) {
            Image(systemName: isError ? "exclamationmark.triangle.fill" : "checkmark.circle.fill")
                .foregroundStyle(isError ? BlueboxTheme.hangupRed : BlueboxTheme.verifiedGreen)
            Text(message)
                .font(.system(size: 13.5, weight: .medium))
                .foregroundStyle(BlueboxTheme.cream)
                .lineLimit(3)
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
