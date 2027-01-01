// swift-tools-version: 6.0
import PackageDescription

/// Only copies for other people have the updater inside. `scripts/build.sh --updates` asks for it, and then Swift gets it from GitHub.
let hasUpdates = Context.environment["BLUEBOX_UPDATES"] == "1"

let package = Package(
    name: "Bluebox",
    platforms: [.macOS("14.4")],
    dependencies: hasUpdates ? [.package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.11.2")] : [],
    targets: [
        .target(name: "BlueboxKit"),
        .executableTarget(
            name: "Bluebox",
            dependencies: ["BlueboxKit"] + (hasUpdates ? [.product(name: "Sparkle", package: "Sparkle")] : []),
            linkerSettings: hasUpdates ? [.unsafeFlags(["-Xlinker", "-rpath", "-Xlinker", "@executable_path/../Frameworks"])] : []
        ),
        .testTarget(name: "BlueboxKitTests", dependencies: ["BlueboxKit"], resources: [.copy("Fixtures")]),
    ]
)
