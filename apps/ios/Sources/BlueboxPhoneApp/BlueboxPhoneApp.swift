#if canImport(BlueboxPhoneCore)
import BlueboxPhoneCore
#endif
import SwiftUI

@main
struct BlueboxPhoneApp: App {
    @State private var store = BlueboxStore()

    var body: some Scene {
        WindowGroup {
            RootView(store: store)
                .preferredColorScheme(.dark)
                .tint(BlueboxTheme.electricBlue)
        }
    }
}
