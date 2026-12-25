import SwiftUI

/// Material only: callers own the clock, audio input and stationary button label.
struct PandaOrb: View {
    let seconds: Double
    let bands: SIMD3<Double>

    var body: some View {
        Canvas { context, size in
            let points = PandaOrbGeometry.points(seconds: seconds, bands: bands)
            var surface = Path()
            surface.addLines(points.map { CGPoint(x: $0.x * size.width, y: $0.y * size.height) })
            surface.closeSubpath()
            Self.draw(surface, in: context, bounds: CGRect(origin: .zero, size: size), seconds: seconds)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    static func draw(_ surface: Path, in context: GraphicsContext, bounds: CGRect, seconds: Double) {
        let size = bounds.size
        let phase = 2 * Double.pi * seconds / PandaOrbGeometry.cycle
        let shadow = green(0.03, 0.19)
        let milk = green(0.50, 0.36)
        let rim = green(0.14, 0.43)
        context.fill(surface, with: .linearGradient(Gradient(colors: [rim, shadow]),
            startPoint: bounds.origin, endPoint: CGPoint(x: bounds.maxX, y: bounds.maxY)))
        context.fill(surface, with: .radialGradient(Gradient(colors: [milk.opacity(0.26), milk.opacity(0)]),
            center: CGPoint(x: bounds.minX + size.width * (0.28 + 0.032 * sin(phase)),
                            y: bounds.minY + size.height * (0.25 + 0.036 * cos(phase))),
            startRadius: 0, endRadius: size.height * 0.70))
        context.fill(surface, with: .radialGradient(Gradient(colors: [shadow.opacity(0.27), shadow.opacity(0)]),
            center: CGPoint(x: bounds.minX + size.width * (0.68 + 0.032 * cos(phase)),
                            y: bounds.minY + size.height * (0.65 + 0.036 * sin(phase))),
            startRadius: 0, endRadius: size.height * 0.5))
        var edge = context
        edge.clip(to: surface)
        // Normalize the overlapping lobes so the rim never draws a seam through the split.
        edge.stroke(surface.normalized(eoFill: false), with: .linearGradient(Gradient(stops: [
            .init(color: .white.opacity(0.42), location: 0),
            .init(color: WatchAppearance.signal.opacity(0.06), location: 0.48),
            .init(color: WatchAppearance.signal.opacity(0.18), location: 1),
        ]), startPoint: bounds.origin, endPoint: CGPoint(x: bounds.maxX, y: bounds.maxY)), lineWidth: 1)
    }

    /// The brand green's hue. Green is the brightest of the three inks, so these stay dark enough for a white symbol.
    private static func green(_ floor: Double, _ chroma: Double) -> Color {
        Color(red: floor, green: floor + chroma, blue: floor + chroma * 33 / 79)
    }
}
