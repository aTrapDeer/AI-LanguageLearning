import SwiftUI
import UIKit

// Building blocks shared by the path and the lesson player.

// MARK: - Colours

/// The lesson screens' "brand night" surface (the web's BrandBackground) and the state colours its
/// exercises use on it. Everything else comes from `Theme`.
enum LessonColors {
    static let nightTop = Color(hex: 0x0F1748)
    static let nightMid = Color(hex: 0x31187A)
    static let nightBottom = Color(hex: 0x601496)

    static let sky300 = Color(hex: 0x7DD3FC)
    static let sky400 = Color(hex: 0x38BDF8)
    static let emerald300 = Color(hex: 0x6EE7B7)
    static let emerald400 = Color(hex: 0x34D399)
    static let emerald50 = Color(hex: 0xECFDF5)
    static let rose300 = Color(hex: 0xFDA4AF)
    static let rose400 = Color(hex: 0xFB7185)
    static let rose50 = Color(hex: 0xFFF1F2)
    static let amber50 = Color(hex: 0xFFFBEB)
    static let amber200 = Color(hex: 0xFDE68A)
    static let amber300 = Color(hex: 0xFCD34D)
    static let amber700 = Color(hex: 0xB45309)
    static let amber900 = Color(hex: 0x78350F)
    static let orange500 = Color(hex: 0xF97316)
    static let orange700 = Color(hex: 0xC2410C)
    static let indigo300 = Color(hex: 0xA5B4FC)
    static let indigo400 = Color(hex: 0x818CF8)
    static let indigo600 = Color(hex: 0x4F46E5)
    static let fuchsia200 = Color(hex: 0xF5D0FE)
}

/// The deep indigo-to-violet gradient with two soft glows behind every lesson screen.
struct LessonBackground: View {
    var body: some View {
        GeometryReader { proxy in
            let side = max(proxy.size.width, proxy.size.height)
            ZStack {
                LinearGradient(
                    colors: [LessonColors.nightTop, LessonColors.nightMid, LessonColors.nightBottom],
                    startPoint: UnitPoint(x: 0.15, y: 0),
                    endPoint: UnitPoint(x: 0.85, y: 1)
                )
                Circle()
                    .fill(Color(hex: 0x6366F1).opacity(0.28))
                    .frame(width: side * 0.6, height: side * 0.6)
                    .blur(radius: 70)
                    .position(x: proxy.size.width * 0.05, y: proxy.size.height * 0.05)
                Circle()
                    .fill(Color(hex: 0xD946EF).opacity(0.2))
                    .frame(width: side * 0.55, height: side * 0.55)
                    .blur(radius: 70)
                    .position(x: proxy.size.width * 0.95, y: proxy.size.height * 0.95)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

// MARK: - Levels (src/lib/levels.ts)

enum LearnLevels {
    static let minLevel = 1
    static let maxLevel = 10

    private static let table: [(cefr: String, label: String)] = [
        ("A1", "First Steps"), ("A1", "Beginner"), ("A2", "Elementary"), ("A2", "Pre-Intermediate"),
        ("B1", "Intermediate"), ("B1", "Intermediate Plus"), ("B2", "Upper Intermediate"), ("B2", "Confident"),
        ("C1", "Advanced"), ("C2", "Mastery"),
    ]

    static func clamp(_ level: Int) -> Int { min(maxLevel, max(minLevel, level)) }
    static func cefr(_ level: Int) -> String { table[clamp(level) - 1].cefr }
    static func label(_ level: Int) -> String { table[clamp(level) - 1].label }
}

// MARK: - Haptics

@MainActor
enum LessonHaptics {
    static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    static func soft() { UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.7) }
    static func success() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
    static func error() { UINotificationFeedbackGenerator().notificationOccurred(.error) }
    static func warning() { UINotificationFeedbackGenerator().notificationOccurred(.warning) }
}

// MARK: - Audio

/// Plays and prefetches native-speaker clips through `SpeechPlayer`, asking for each clip only once.
@MainActor
enum LessonAudio {
    private static var prefetched = Set<String>()

    static func prefetch(_ text: String, language: String, romanization: String?) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        let key = [language, trimmed, romanization ?? ""].joined(separator: "\u{1F}")
        guard prefetched.insert(key).inserted else { return }
        SpeechPlayer.shared.prefetch(trimmed, language: language, romanization: romanization)
    }

    static func play(_ text: String, language: String, romanization: String?, slow: Bool = false) {
        SpeechPlayer.shared.play(text, language: language, romanization: romanization, slow: slow)
    }
}

/// A round speaker button. Pulses while its clip plays and spins while it loads.
struct LessonSpeakButton: View {
    enum Surface { case dark, light }

    let text: String
    var romanization: String?
    let language: Language
    var size: CGFloat = 44
    var surface: Surface = .dark
    var label: String?

    var body: some View {
        let player = SpeechPlayer.shared
        let active = player.isPlaying(text)
        Button {
            LessonHaptics.tap()
            LessonAudio.play(text, language: language.code, romanization: romanization)
        } label: {
            ZStack {
                Circle().fill(surface == .dark ? Color.white.opacity(0.12) : Theme.ink50)
                if active && player.isLoading {
                    ProgressView().tint(surface == .dark ? .white : LessonColors.indigo600)
                } else {
                    Image(systemName: "speaker.wave.2.fill")
                        .font(.system(size: size * 0.42, weight: .semibold))
                        .foregroundStyle(surface == .dark ? Color.white : LessonColors.indigo600)
                        .symbolEffect(.variableColor.iterative, isActive: active)
                }
            }
            .frame(width: size, height: size)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label ?? "Listen")
        .onAppear { LessonAudio.prefetch(text, language: language.code, romanization: romanization) }
    }
}

// MARK: - Target-language text

/// Target-language text with its reading aid underneath. Arabic lines up from the right.
struct LessonTargetTextView: View {
    let text: String
    var romanization: String?
    let language: Language
    var showRomanization = true
    var font: Font = .title2.weight(.bold)
    var romanizationFont: Font = .subheadline
    /// `.leading` means "start": the right edge for right-to-left scripts.
    var alignment: HorizontalAlignment = .center
    var color: Color = .white
    var romanizationColor: Color = .white.opacity(0.75)

    private var stackAlignment: HorizontalAlignment {
        alignment == .leading && language.rtl ? .trailing : alignment
    }

    private var textAlignment: TextAlignment {
        switch stackAlignment {
        case .leading: return .leading
        case .trailing: return .trailing
        default: return .center
        }
    }

    var body: some View {
        VStack(alignment: stackAlignment, spacing: 2) {
            Text(text)
                .font(font)
                .foregroundStyle(color)
                .multilineTextAlignment(textAlignment)
                .fixedSize(horizontal: false, vertical: true)
            if showRomanization, let romanization, !romanization.isEmpty {
                Text(romanization)
                    .font(romanizationFont)
                    .foregroundStyle(romanizationColor)
                    .multilineTextAlignment(alignment == .center ? .center : .leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: - Pictures

/// Vocabulary pictures (GET /api/images/<id>, WebP) kept in memory for the session. A picture that is
/// still being drawn answers 202 with no body; it is retried with back-off like the web's VocabPicture.
@MainActor
final class LessonImageCache {
    static let shared = LessonImageCache()

    private let images = NSCache<NSString, UIImage>()
    private var missing = Set<String>()
    private var inflight: [String: Task<UIImage?, Never>] = [:]
    private let retryDelaysMs: [UInt64] = [1500, 3000, 6000, 10000]

    private init() {
        images.countLimit = 300
    }

    func cached(_ url: String) -> UIImage? { images.object(forKey: url as NSString) }

    /// Starts loading without waiting (lessons never wait for pictures).
    func prefetch(_ url: String?) {
        guard let url, !url.isEmpty, cached(url) == nil, !missing.contains(url), inflight[url] == nil else { return }
        Task { _ = await load(url) }
    }

    func load(_ url: String) async -> UIImage? {
        if let image = cached(url) { return image }
        if missing.contains(url) { return nil }
        if let task = inflight[url] { return await task.value }
        let task = Task { await self.fetch(url) }
        inflight[url] = task
        let image = await task.value
        inflight[url] = nil
        if let image { images.setObject(image, forKey: url as NSString) }
        return image
    }

    private func fetch(_ url: String) async -> UIImage? {
        let path = Self.path(for: url)
        var attempt = 0
        while true {
            do {
                if let data = try await APIClient.shared.data(path), !data.isEmpty {
                    if let image = UIImage(data: data) { return image }
                    missing.insert(url)
                    return nil
                }
                // An empty answer is the 202 "still drawing": try again shortly.
            } catch let error as APIError where (400..<500).contains(error.status) {
                missing.insert(url)
                return nil
            } catch is CancellationError {
                return nil
            } catch {
                // Offline or a server hiccup: retry below, then give up for now.
            }
            guard attempt < retryDelaysMs.count else { return nil }
            try? await Task.sleep(nanoseconds: retryDelaysMs[attempt] * 1_000_000)
            attempt += 1
        }
    }

    /// Picture URLs are paths ("/api/images/<id>"); an absolute URL is reduced to its path.
    private static func path(for url: String) -> String {
        if url.hasPrefix("http"), let components = URLComponents(string: url) {
            return components.path
        }
        return url
    }
}

/// A word's picture in a fixed rounded square. Fades in when it arrives; renders nothing if it never does.
struct LessonPictureView: View {
    let url: String?
    var size: CGFloat = 120
    var cornerRadius: CGFloat = 22
    var placeholder: Color = Color.white.opacity(0.12)

    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        if let url, !url.isEmpty, !failed {
            ZStack {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous).fill(placeholder)
                if let image {
                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .transition(.opacity)
                }
            }
            .frame(width: size, height: size)
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
            .accessibilityHidden(true)
            .task(id: url) {
                if let cached = LessonImageCache.shared.cached(url) {
                    image = cached
                    return
                }
                let loaded = await LessonImageCache.shared.load(url)
                guard !Task.isCancelled else { return }
                if let loaded {
                    withAnimation(.easeOut(duration: 0.25)) { image = loaded }
                } else {
                    failed = true
                }
            }
        }
    }
}

// MARK: - Layout

/// Wraps its children onto lines (word tiles, word chips). Mirrors itself for right-to-left scripts.
struct LessonFlowLayout: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 8
    var centered = false

    private struct Line {
        var indices: [Int] = []
        var sizes: [CGSize] = []
        var width: CGFloat = 0
        var height: CGFloat = 0
    }

    private func lines(maxWidth: CGFloat, subviews: Subviews) -> [Line] {
        var result: [Line] = []
        var current = Line()
        for index in subviews.indices {
            var size = subviews[index].sizeThatFits(.unspecified)
            if size.width > maxWidth {
                size = subviews[index].sizeThatFits(ProposedViewSize(width: maxWidth, height: nil))
            }
            let needed = current.indices.isEmpty ? size.width : current.width + spacing + size.width
            if needed > maxWidth, !current.indices.isEmpty {
                result.append(current)
                current = Line()
            }
            current.width = current.indices.isEmpty ? size.width : current.width + spacing + size.width
            current.height = max(current.height, size.height)
            current.indices.append(index)
            current.sizes.append(size)
        }
        if !current.indices.isEmpty { result.append(current) }
        return result
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .greatestFiniteMagnitude
        let lines = lines(maxWidth: maxWidth, subviews: subviews)
        let height = lines.reduce(0) { $0 + $1.height } + lineSpacing * CGFloat(max(0, lines.count - 1))
        let widest = lines.map(\.width).max() ?? 0
        return CGSize(width: proposal.width ?? widest, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for line in lines(maxWidth: bounds.width, subviews: subviews) {
            var x = centered ? bounds.minX + (bounds.width - line.width) / 2 : bounds.minX
            for (offset, index) in line.indices.enumerated() {
                let size = line.sizes[offset]
                subviews[index].place(
                    at: CGPoint(x: x, y: y + (line.height - size.height) / 2),
                    anchor: .topLeading,
                    proposal: ProposedViewSize(size)
                )
                x += size.width + spacing
            }
            y += line.height + lineSpacing
        }
    }
}

// MARK: - Effects

/// Side-to-side shake for a wrong answer; animate `shakes` up by one.
struct LessonShakeEffect: GeometryEffect {
    var shakes: CGFloat
    var travel: CGFloat = 9

    var animatableData: CGFloat {
        get { shakes }
        set { shakes = newValue }
    }

    func effectValue(size: CGSize) -> ProjectionTransform {
        ProjectionTransform(CGAffineTransform(translationX: travel * sin(shakes * .pi * 4), y: 0))
    }
}

// MARK: - Small pieces

struct LessonStarsView: View {
    let stars: Int
    var size: CGFloat = 14
    var onDark = true
    var animated = false

    @State private var shown = 0

    var body: some View {
        HStack(spacing: size * 0.18) {
            ForEach(0..<3, id: \.self) { index in
                let filled = index < (animated ? shown : stars)
                Image(systemName: filled ? "star.fill" : "star")
                    .font(.system(size: size, weight: .bold))
                    .foregroundStyle(filled ? LessonColors.amber300 : (onDark ? Color.white.opacity(0.35) : Theme.ink200))
                    .scaleEffect(animated && filled ? 1 : (animated ? 0.85 : 1))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(stars) of 3 stars")
        .task {
            guard animated else { return }
            for index in 0..<stars {
                try? await Task.sleep(nanoseconds: index == 0 ? 450_000_000 : 280_000_000)
                withAnimation(.spring(response: 0.35, dampingFraction: 0.5)) { shown = index + 1 }
                LessonHaptics.soft()
            }
        }
    }
}

/// The instruction line above every exercise, with an optional badge.
struct LessonPromptHeader: View {
    enum Badge {
        case review, newWord, quickCheck

        var label: String {
            switch self {
            case .review: return "Review"
            case .newWord: return "New word"
            case .quickCheck: return "Quick check"
            }
        }

        var color: Color {
            switch self {
            case .review: return LessonColors.amber200
            case .newWord: return LessonColors.fuchsia200
            case .quickCheck: return LessonColors.sky300
            }
        }
    }

    let title: String
    var badge: Badge?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let badge {
                Text(badge.label.uppercased())
                    .font(.caption.weight(.bold))
                    .tracking(0.6)
                    .foregroundStyle(badge.color)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(badge.color.opacity(0.16), in: Capsule())
            }
            Text(title)
                .font(Theme.display(24, weight: .heavy))
                .foregroundStyle(.white)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityAddTraits(.isHeader)
    }
}

/// A small rounded pill (e.g. "TESTED OUT", "45%").
struct LessonPill: View {
    let text: String
    var foreground: Color = .white
    var background: Color = Color.white.opacity(0.15)

    var body: some View {
        Text(text)
            .font(.system(size: 11, weight: .heavy))
            .tracking(0.5)
            .foregroundStyle(foreground)
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(background, in: Capsule())
    }
}
