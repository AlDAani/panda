import SwiftUI

enum WatchAppearance {
    // The iPhone Theme's brand green, with white on the recording control.
    static let accent = Color(red: 46 / 255, green: 125 / 255, blue: 79 / 255)
    static let signal = Color(red: 185 / 255, green: 235 / 255, blue: 201 / 255)
    // A darker yellow keeps waiting distinct from the lighter green in grayscale.
    static let waiting = Color(red: 173 / 255, green: 145 / 255, blue: 0 / 255)
    // The iPhone dark-theme live status colour.
    static let synced = Color(red: 174 / 255, green: 212 / 255, blue: 181 / 255)
    // The iPhone dark-theme recording status colour.
    static let recording = Color(red: 240 / 255, green: 152 / 255, blue: 165 / 255)
}

struct WatchMark: View {
    var color = WatchAppearance.accent

    var body: some View {
        Image("WatchMark")
            .resizable()
            .renderingMode(.template)
            .scaledToFit()
            .foregroundStyle(color)
            .accessibilityHidden(true)
    }
}

extension View {
    /// Keep touch controls on watchOS 10; expose double tap where the OS supports it.
    @ViewBuilder
    func watchPrimaryAction(isEnabled: Bool = true) -> some View {
        if #available(watchOS 11.0, *) {
            self.handGestureShortcut(.primaryAction, isEnabled: isEnabled)
        } else {
            self
        }
    }
}
