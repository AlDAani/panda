// Draws the iPhone and Watch apps' pictures from the desktop's own mark, face and tile colours
// (app/src/shared/logo.ts, app/scripts/art.mjs). Run by hand after changing those: swift ios/art.swift
import AppKit

let ios = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
func read(_ path: String) -> String { try! String(contentsOf: ios.appendingPathComponent(path), encoding: .utf8) }
func write(_ text: String, _ path: String) { try! text.write(to: ios.appendingPathComponent(path), atomically: true, encoding: .utf8) }
let logo = read("../app/src/shared/logo.ts")
let mark = String(logo.firstMatch(of: #/MARK = '([^']+)'/#)!.1)
let tile = logo.firstMatch(of: #/TILE = \['(#\w+)', '(#\w+)'\]/#)!
let face = String(read("../app/scripts/art.mjs").firstMatch(of: #/const face = `([^`]+)`/#)!.1)

func image(_ svg: String) -> NSImage { NSImage(data: Data(svg.utf8))! }
func svg(_ box: CGRect, _ body: String) -> String {
    "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"\(n(box.width))\" height=\"\(n(box.height))\" viewBox=\"\(n(box.minX)) \(n(box.minY)) \(n(box.width)) \(n(box.height))\">\(body)</svg>\n"
}
func n(_ v: CGFloat) -> String { String(format: "%g", (Double(v) * 1000).rounded() / 1000) }

func bitmap(_ size: Int, alpha: Bool, _ draw: (CGContext) -> Void) -> CGImage {
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
                      bitmapInfo: (alpha ? CGImageAlphaInfo.premultipliedLast : .noneSkipLast).rawValue)!
    NSGraphicsContext.current = NSGraphicsContext(cgContext: c, flipped: false)
    draw(c)
    return c.makeImage()!
}

// Where the mark's ink is in its 100-unit canvas, so every picture sits centred on what is seen
let box: CGRect = {
    let k = 10, side = 100 * k
    let seen = bitmap(side, alpha: true) { _ in image(svg(CGRect(x: 0, y: 0, width: 100, height: 100), "<path d=\"\(mark)\" fill-rule=\"evenodd\"/>")).draw(in: CGRect(x: 0, y: 0, width: side, height: side)) }
    let data = seen.dataProvider!.data! as Data
    var x0 = side, x1 = 0, y0 = side, y1 = 0
    for y in 0..<side { for x in 0..<side where data[y * seen.bytesPerRow + x * 4 + 3] > 127 { x0 = min(x0, x); x1 = max(x1, x + 1); y0 = min(y0, y); y1 = max(y1, y + 1) } }
    return CGRect(x: CGFloat(x0) / CGFloat(k), y: CGFloat(y0) / CGFloat(k), width: CGFloat(x1 - x0) / CGFloat(k), height: CGFloat(y1 - y0) / CGFloat(k))
}()

func one(_ fill: String) -> String { svg(box, "<path fill=\"\(fill)\" fill-rule=\"evenodd\" d=\"\(mark)\"/>") }
let assets = "Panda/Assets.xcassets/"
write(one("#FFFFFF"), assets + "LaunchMark.imageset/LaunchMark.svg")
// on the dark appearance's light green, as the Record button's words are (Theme.onAccent)
write(one("#1B1B1D"), assets + "LaunchMark.imageset/LaunchMark-dark.svg")
write(one("#000000"), assets + "BrandMark.imageset/BrandMark.svg")
write(one("#000000"), "PandaWatch/Assets.xcassets/WatchMark.imageset/WatchMark.svg")

// The app icon: the whole square without an alpha channel, the system rounds it
let icon = bitmap(1024, alpha: false) { c in
    let colors = [tile.1, tile.2].map { hex -> CGColor in
        let v = Int(hex.dropFirst(), radix: 16)!
        return CGColor(srgbRed: CGFloat(v >> 16) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
    }
    c.drawLinearGradient(CGGradient(colorsSpace: nil, colors: colors as CFArray, locations: nil)!, start: CGPoint(x: 0, y: 1024), end: .zero, options: [])
    let k = 1024 * 0.0078
    c.setShadow(offset: CGSize(width: 0, height: -2 * k), blur: 4.8 * k, color: CGColor(srgbRed: 0x1D / 255, green: 0x5C / 255, blue: 0x39 / 255, alpha: 0.28))
    c.beginTransparencyLayer(auxiliaryInfo: nil)
    // art.mjs centres the face on (50, 51)
    image(svg(CGRect(x: 0, y: 0, width: 100, height: 100), face)).draw(in: CGRect(x: 512 - 50 * k, y: 512 - 49 * k, width: 100 * k, height: 100 * k))
    c.endTransparencyLayer()
}
for path in [assets, "PandaWatch/Assets.xcassets/"] {
    try! NSBitmapImageRep(cgImage: icon).representation(using: .png, properties: [:])!.write(to: ios.appendingPathComponent(path + "AppIcon.appiconset/AppIcon.png"))
}

// The same mark as a symbol, for the Record control and the Live Activity. Symbols fill by winding, not even-odd, so
// the holes (the head's inside, the two eyes) are drawn the other way round.
let parts = mark.split(separator: "Z").enumerated().map { i, part in
    String([3, 5, 7].contains(i) ? part.replacing(" 1 1 ", with: " 1 0 ") : part) + "Z"
}
precondition(parts.count == 9, "the mark's parts changed: say again which of them are holes")
var guides = "", symbols = ""
for (size, base, height) in [("S", 350.0, 78.3), ("M", 750.0, 100.0), ("L", 1150.0, 129.0)] {
    guides += "<line id=\"Baseline-\(size)\" x1=\"0\" x2=\"3000\" y1=\"\(n(base))\" y2=\"\(n(base))\"/>\n<line id=\"Capline-\(size)\" x1=\"0\" x2=\"3000\" y1=\"\(n(base - 100))\" y2=\"\(n(base - 100))\"/>\n"
    let top = base - 50 - height / 2, scale = height / box.height
    for (i, weight) in ["Ultralight", "Thin", "Light", "Regular", "Medium", "Semibold", "Bold", "Heavy", "Black"].enumerated() {
        let left = CGFloat(100 + i * 320), right = left + box.width * scale
        for (side, x) in [("left", left - 6), ("right", right + 6)] {
            guides += "<line id=\"\(side)-margin-\(weight)-\(size)\" x1=\"\(n(x))\" x2=\"\(n(x))\" y1=\"\(n(top - 10))\" y2=\"\(n(top + height + 10))\"/>\n"
        }
        symbols += "<g id=\"\(weight)-\(size)\" transform=\"translate(\(n(left)) \(n(top))) scale(\(String(format: "%.6f", scale))) translate(\(n(-box.minX)) \(n(-box.minY)))\"><path d=\"\(parts.joined())\"/></g>\n"
    }
}
write("""
<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="1300" viewBox="0 0 3000 1300">
<g id="Notes"><rect id="artboard" width="3000" height="1300" fill="white"/><text id="template-version">Template v.3.0</text></g>
<g id="Guides" fill="none" stroke="#00AEEF" stroke-width="0.5">
\(guides)</g>
<g id="Symbols">
\(symbols)</g>
</svg>

""", "RecordingAssets.xcassets/PandaSymbol.symbolset/PandaSymbol.svg")
print("mark: \(n(box.width)) x \(n(box.height)) at \(n(box.minX)), \(n(box.minY))")
