// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "BazCreoleVoicePack",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
    ],
    products: [
        .library(
            name: "BazCreoleVoicePack",
            targets: ["BazCreoleVoicePack"]
        ),
    ],
    targets: [
        // Zero third-party dependencies: uses native AVFoundation, Speech, and URLSession
        .target(
            name: "BazCreoleVoicePack",
            path: "."
        ),
    ]
)
