// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "BlueboxPhone",
    platforms: [
        .iOS(.v17),
        .macOS(.v14),
    ],
    products: [
        .library(name: "BlueboxPhoneCore", targets: ["BlueboxPhoneCore"]),
    ],
    targets: [
        .target(
            name: "BlueboxPhoneCore",
            path: "Sources/BlueboxPhoneCore"
        ),
        .testTarget(
            name: "BlueboxPhoneTests",
            dependencies: ["BlueboxPhoneCore"],
            path: "Tests/BlueboxPhoneTests"
        ),
    ]
)
