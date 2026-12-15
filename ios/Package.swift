// swift-tools-version: 5.10
import PackageDescription

// Exercise the same API and pricing code outside an iOS simulator.
let package = Package(name: "SideBetCore", platforms: [.macOS(.v14), .iOS(.v17)], targets: [
    .target(name: "SideBetCore", path: "SideBet/Core"),
    .testTarget(name: "SideBetCoreTests", dependencies: ["SideBetCore"], path: "Tests")
])
