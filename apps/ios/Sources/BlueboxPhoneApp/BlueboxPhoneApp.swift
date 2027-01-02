#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

@main
struct BlueboxPhoneApp: App {
    @State private var store = BlueboxStore()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(store: store)
                .preferredColorScheme(.dark)
                .tint(BlueboxTheme.electricBlue)
                .task {
                    await store.bootstrapIfNeeded()
                }
                .onChange(of: scenePhase) { _, newPhase in
                    if newPhase == .active {
                        Task { await store.handleSceneBecameActive() }
                    }
                }
                .onOpenURL { url in
                    Task { await store.handleDeepLink(url) }
                }
        }
    }
}
