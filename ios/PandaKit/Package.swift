// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "PandaKit",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "PandaKit", targets: ["PandaKit"])],
    dependencies: [
        // libsodium 1.0.22 with ristretto255, prebuilt as an xcframework
        .package(url: "https://github.com/jedisct1/swift-sodium.git", exact: "0.11.0"),
    ],
    targets: [
        .target(name: "PandaKit", dependencies: [.product(name: "Clibsodium", package: "swift-sodium")]),
        .testTarget(name: "PandaKitTests", dependencies: ["PandaKit"]),
    ]
)
