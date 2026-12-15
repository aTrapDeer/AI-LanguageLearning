import SwiftUI

/// Flucent's palette, matching the web app's ink / ember / paper scales (tailwind.config.ts).
enum Theme {
    static let ink50 = Color(hex: 0xF4F2FB)
    static let ink100 = Color(hex: 0xE9E5F8)
    static let ink200 = Color(hex: 0xD2CBEF)
    static let ink300 = Color(hex: 0xAEA3DE)
    static let ink400 = Color(hex: 0x8678C8)
    static let ink500 = Color(hex: 0x5F50AD)
    static let ink600 = Color(hex: 0x4B4569)
    static let ink700 = Color(hex: 0x342C63)
    static let ink800 = Color(hex: 0x251C58)
    static let ink900 = Color(hex: 0x18123F)
    static let ink950 = Color(hex: 0x0E0A29)

    static let ember100 = Color(hex: 0xFFE9C9)
    static let ember200 = Color(hex: 0xFFD290)
    static let ember300 = Color(hex: 0xFFB957)
    static let ember400 = Color(hex: 0xFF9F2E)
    static let ember500 = Color(hex: 0xF98212)
    static let ember600 = Color(hex: 0xDD6208)

    static let paper = Color(hex: 0xF7F5F0)
    static let paperDeep = Color(hex: 0xEFEBE2)

    static let success = Color(hex: 0x1F9D55)
    static let danger = Color(hex: 0xD64545)

    /// Display type: heavy, tight, like the web's Bricolage Grotesque headings.
    static func display(_ size: CGFloat, weight: Font.Weight = .heavy) -> Font {
        .system(size: size, weight: weight, design: .default)
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

/// Paper-coloured rounded card used across screens.
struct CardBackground: ViewModifier {
    var padding: CGFloat = 16

    func body(content: Content) -> some View {
        content
            .padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
    }
}

extension View {
    func card(padding: CGFloat = 16) -> some View { modifier(CardBackground(padding: padding)) }
}

/// The main call-to-action button: ink fill, white bold label, full width.
struct PrimaryButtonStyle: ButtonStyle {
    var tint: Color = Theme.ink900
    var foreground: Color = .white

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 17, weight: .bold))
            .foregroundStyle(foreground)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(tint.opacity(configuration.isPressed ? 0.85 : 1), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Secondary button: white with an ink outline.
struct SecondaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 17, weight: .semibold))
            .foregroundStyle(Theme.ink900)
            .frame(maxWidth: .infinity, minHeight: 54)
            .background(Color.white.opacity(configuration.isPressed ? 0.8 : 1), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.ink200, lineWidth: 1.5))
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
    }
}

/// Inline error / notice banner.
struct NoticeBanner: View {
    let message: String
    var isError = true

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: isError ? "exclamationmark.triangle.fill" : "info.circle.fill")
            Text(message).frame(maxWidth: .infinity, alignment: .leading)
        }
        .font(.subheadline)
        .foregroundStyle(isError ? Theme.danger : Theme.ink700)
        .padding(12)
        .background((isError ? Theme.danger : Theme.ink500).opacity(0.08), in: RoundedRectangle(cornerRadius: 12))
    }
}

/// Full-screen loading state.
struct LoadingView: View {
    var label: String = "Loading…"

    var body: some View {
        VStack(spacing: 12) {
            ProgressView().controlSize(.large).tint(Theme.ink500)
            Text(label).font(.subheadline).foregroundStyle(Theme.ink600)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// Error state with a retry button.
struct ErrorStateView: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "wifi.exclamationmark").font(.system(size: 40)).foregroundStyle(Theme.ink400)
            Text(message).multilineTextAlignment(.center).foregroundStyle(Theme.ink700)
            Button("Try again", action: retry).buttonStyle(SecondaryButtonStyle()).frame(maxWidth: 220)
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
