import SwiftUI

/// A self-graded flashcard (src/components/review/review-card.tsx). Tap to flip; once flipped, swipe
/// left for Again or right for Good.
struct ReviewCardView: View {
    let card: ReviewCardData
    let language: Language
    let revealed: Bool
    let onReveal: () -> Void
    let onSwipe: (ReviewGrade) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var drag: CGSize = .zero

    private static let swipeThreshold: CGFloat = 110

    var body: some View {
        ZStack {
            face(back: false)
                .modifier(ReviewFlipFace(angle: revealed ? 180 : 0, isBack: false, flat: reduceMotion))
            face(back: true)
                .modifier(ReviewFlipFace(angle: revealed ? 180 : 0, isBack: true, flat: reduceMotion))
        }
        .overlay(alignment: .top) { swipeHint }
        .offset(x: drag.width, y: drag.height * 0.15)
        .rotationEffect(.degrees(Double(drag.width / 22)), anchor: .bottom)
        .animation(reduceMotion ? .easeInOut(duration: 0.2) : .spring(response: 0.5, dampingFraction: 0.82), value: revealed)
        .contentShape(Rectangle())
        .onTapGesture {
            guard !revealed else { return }
            ReviewHaptics.flip()
            onReveal()
        }
        .simultaneousGesture(swipe, including: revealed ? .all : .subviews)
        .accessibilityElement(children: .contain)
        .accessibilityAction(named: "Show answer") { if !revealed { onReveal() } }
    }

    // MARK: Faces

    private func face(back: Bool) -> some View {
        VStack(spacing: 0) {
            header
            if back { backContent } else { frontContent }
        }
        .padding(22)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .shadow(color: Theme.ink950.opacity(0.35), radius: 24, y: 12)
    }

    private var header: some View {
        HStack {
            Text(card.recognize ? "What does this mean?" : "Say it in \(language.name)")
                .font(.caption.weight(.bold))
                .textCase(.uppercase)
                .tracking(0.6)
                .foregroundStyle(Theme.ink500)
            Spacer()
            if card.isNew {
                ReviewPill(text: "New word", background: Theme.ember100, foreground: Theme.ember600)
            }
        }
    }

    private var frontContent: some View {
        VStack(spacing: 16) {
            Spacer(minLength: 12)
            prompt(large: true)
            if card.recognize {
                ReviewSpeakerButton(text: card.word, language: language.code, romanization: card.romanization)
            }
            Spacer(minLength: 12)
            Label("Say the answer in your head, then tap to flip", systemImage: "hand.tap")
                .font(.footnote)
                .foregroundStyle(Theme.ink400)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
    }

    private var backContent: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: 14) {
                prompt(large: false)
                    .padding(.top, 14)
                Capsule().fill(Theme.ink100).frame(width: 64, height: 2)
                if let imageUrl = card.imageUrl, !imageUrl.isEmpty {
                    ReviewPictureView(path: imageUrl, size: 104)
                }
                answer
                if let example = card.exampleSentence, !example.isEmpty {
                    exampleBox(example)
                }
            }
            .frame(maxWidth: .infinity)
            .padding(.bottom, 4)
        }
        .scrollBounceBehavior(.basedOnSize)
    }

    @ViewBuilder
    private func prompt(large: Bool) -> some View {
        if card.recognize {
            targetText(card.word, size: large ? 40 : 28)
        } else {
            Text(card.translation)
                .font(Theme.display(large ? 32 : 22))
                .foregroundStyle(large ? Theme.ink950 : Theme.ink600)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.5)
        }
    }

    @ViewBuilder
    private var answer: some View {
        if card.recognize {
            VStack(spacing: 6) {
                romanization
                Text(card.translation)
                    .font(.system(size: 26, weight: .bold))
                    .foregroundStyle(Theme.ink900)
                    .multilineTextAlignment(.center)
                ReviewSpeakerButton(text: card.word, language: language.code, romanization: card.romanization, size: 40)
                    .padding(.top, 4)
            }
        } else {
            VStack(spacing: 6) {
                HStack(spacing: 12) {
                    targetText(card.word, size: 34)
                    ReviewSpeakerButton(text: card.word, language: language.code, romanization: card.romanization)
                }
                romanization
            }
        }
    }

    @ViewBuilder
    private var romanization: some View {
        if let reading = card.romanization, !reading.isEmpty {
            Text(reading)
                .font(.body.weight(.medium))
                .foregroundStyle(Theme.ink400)
                .accessibilityLabel("\(language.romanizationName ?? "Reading"): \(reading)")
        }
    }

    private func targetText(_ text: String, size: CGFloat) -> some View {
        Text(text)
            .font(Theme.display(size))
            .foregroundStyle(Theme.ink950)
            .multilineTextAlignment(.center)
            .minimumScaleFactor(0.4)
            .environment(\.layoutDirection, language.reviewLayoutDirection)
    }

    private func exampleBox(_ example: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 8) {
                Text(example)
                    .font(.body.weight(.medium))
                    .foregroundStyle(Theme.ink900)
                    .frame(maxWidth: .infinity, alignment: language.rtl ? .trailing : .leading)
                    .multilineTextAlignment(language.rtl ? .trailing : .leading)
                ReviewSpeakerButton(text: example, language: language.code, size: 32)
            }
            if let translation = card.exampleTranslation, !translation.isEmpty {
                Text(translation).font(.subheadline).foregroundStyle(Theme.ink600)
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.paper, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    // MARK: Swipe

    @ViewBuilder
    private var swipeHint: some View {
        let progress = min(1, abs(drag.width) / Self.swipeThreshold)
        if revealed && progress > 0.15 {
            let isGood = drag.width > 0
            Text(isGood ? "Good" : "Again")
                .font(.headline.weight(.heavy))
                .foregroundStyle(.white)
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
                .background(isGood ? ReviewPalette.emerald : ReviewPalette.rose, in: Capsule())
                .opacity(progress)
                .padding(.top, -14)
        }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 20)
            .onChanged { value in
                guard revealed, !reduceMotion else { return }
                drag = value.translation
            }
            .onEnded { value in
                guard revealed else { return }
                let width = value.translation.width
                if width <= -Self.swipeThreshold {
                    withAnimation(.easeIn(duration: 0.18)) { drag = CGSize(width: -600, height: value.translation.height) }
                    onSwipe(.again)
                } else if width >= Self.swipeThreshold {
                    withAnimation(.easeIn(duration: 0.18)) { drag = CGSize(width: 600, height: value.translation.height) }
                    onSwipe(.good)
                } else {
                    withAnimation(.spring(response: 0.35, dampingFraction: 0.7)) { drag = .zero }
                }
            }
    }
}

/// Shows the front or back of a card for the animated flip angle: each face is visible only on its
/// half of the turn, so the flip reads as a solid card rotating in 3D.
private struct ReviewFlipFace: ViewModifier, Animatable {
    var angle: Double
    let isBack: Bool
    /// Reduced motion: cross-fade instead of rotating.
    let flat: Bool

    var animatableData: Double {
        get { angle }
        set { angle = newValue }
    }

    func body(content: Content) -> some View {
        let showingBack = angle >= 90
        let visible = isBack ? showingBack : !showingBack
        if flat {
            content
                .opacity(isBack ? angle / 180 : 1 - angle / 180)
                .allowsHitTesting(visible)
                .accessibilityHidden(!visible)
        } else {
            content
                .opacity(visible ? 1 : 0)
                .rotation3DEffect(.degrees(isBack ? angle - 180 : angle), axis: (x: 0, y: 1, z: 0), perspective: 0.45)
                .allowsHitTesting(visible)
                .accessibilityHidden(!visible)
        }
    }
}
