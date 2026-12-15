import SwiftUI
import UIKit

/// Colours the web uses for grades and knowledge statuses (tailwind rose / amber / emerald / sky).
enum ReviewPalette {
    static let rose = Color(hex: 0xF43F5E)
    static let amber = Color(hex: 0xF59E0B)
    static let emerald = Color(hex: 0x10B981)
    static let sky = Color(hex: 0x0EA5E9)

    static func grade(_ grade: ReviewGrade) -> Color {
        switch grade {
        case .again: return rose
        case .hard: return amber
        case .good: return emerald
        case .easy: return sky
        }
    }

    static func status(_ status: WordKnowledgeStatus) -> (background: Color, foreground: Color) {
        switch status {
        case .known: return (Color(hex: 0xD1FAE5), Color(hex: 0x065F46))
        case .learning: return (Color(hex: 0xE0F2FE), Color(hex: 0x075985))
        case .unverified: return (Color(hex: 0xFEF3C7), Color(hex: 0x92400E))
        }
    }

    /// The dark backdrop of a review session.
    static let sessionBackground = LinearGradient(
        colors: [Theme.ink900, Theme.ink700],
        startPoint: .top,
        endPoint: .bottom
    )
}

enum ReviewHaptics {
    static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    static func flip() { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
    static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func warning() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
    static func error() { UINotificationFeedbackGenerator().notificationOccurred(.error) }
}

/// Round speaker button that plays a word through SpeechPlayer (tap again to stop).
struct ReviewSpeakerButton: View {
    let text: String
    let language: String
    var romanization: String? = nil
    var size: CGFloat = 44
    var onDark = false

    private var player: SpeechPlayer { SpeechPlayer.shared }

    var body: some View {
        let playing = player.isPlaying(text)
        Button {
            if playing {
                player.stop()
            } else {
                player.play(text, language: language, romanization: romanization)
            }
        } label: {
            ZStack {
                Circle().fill(onDark ? Color.white.opacity(0.15) : Theme.ink50)
                if playing && player.isLoading {
                    ProgressView().tint(onDark ? .white : Theme.ink500)
                } else {
                    Image(systemName: playing ? "speaker.wave.3.fill" : "speaker.wave.2.fill")
                        .font(.system(size: size * 0.4, weight: .semibold))
                        .foregroundStyle(onDark ? .white : Theme.ink500)
                        .symbolEffect(.variableColor.iterative, isActive: playing && !player.isLoading)
                }
            }
            .frame(width: size, height: size)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(playing ? "Stop audio" : "Listen")
    }
}

/// A word's picture from /api/images/<id> (WebP, sent with the Bearer token). Retries while the
/// server is still drawing it (202), and hides itself when there is none.
struct ReviewPictureView: View {
    let path: String
    var size: CGFloat = 112

    @State private var image: UIImage?
    @State private var failed = false

    private static let cache = NSCache<NSString, UIImage>()

    var body: some View {
        Group {
            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
                    .frame(width: size, height: size)
                    .clipShape(RoundedRectangle(cornerRadius: size * 0.18, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: size * 0.18, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
                    .transition(.opacity.combined(with: .scale(scale: 0.95)))
                    .accessibilityHidden(true)
            } else if !failed {
                RoundedRectangle(cornerRadius: size * 0.18, style: .continuous)
                    .fill(Theme.ink50)
                    .frame(width: size, height: size)
                    .overlay(ProgressView().tint(Theme.ink300))
            }
        }
        .task(id: path) { await load() }
    }

    private var requestPath: String {
        // The API sends a relative "/api/images/<id>"; accept an absolute URL too.
        if let url = URL(string: path), url.scheme != nil {
            return url.path
        }
        return path
    }

    private func load() async {
        let key = requestPath as NSString
        if let cached = Self.cache.object(forKey: key) {
            image = cached
            return
        }
        for attempt in 0..<5 {
            do {
                if let data = try await APIClient.shared.data(requestPath, headers: ["Accept": "image/webp,image/*"]),
                   !data.isEmpty {
                    if let decoded = UIImage(data: data) {
                        Self.cache.setObject(decoded, forKey: key)
                        withAnimation(.easeOut(duration: 0.2)) { image = decoded }
                    } else {
                        failed = true
                    }
                    return
                }
                // 202: still being generated.
                if attempt < 4 { try await Task.sleep(for: .seconds(3)) }
            } catch {
                failed = true
                return
            }
        }
        failed = true
    }
}

/// A small coloured pill ("New word", "Known").
struct ReviewPill: View {
    let text: String
    let background: Color
    let foreground: Color

    var body: some View {
        Text(text)
            .font(.caption2.weight(.bold))
            .textCase(.uppercase)
            .foregroundStyle(foreground)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(background, in: Capsule())
    }
}

extension Language {
    /// Layout direction for text in this language.
    var reviewLayoutDirection: LayoutDirection { rtl ? .rightToLeft : .leftToRight }
}
