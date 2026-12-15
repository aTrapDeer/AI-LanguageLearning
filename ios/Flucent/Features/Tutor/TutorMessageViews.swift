import SwiftUI

/// The learner's own message (learner-bubble.tsx), on the right.
struct TutorLearnerBubble: View {
    let text: String
    var pending = false

    var body: some View {
        HStack {
            Spacer(minLength: 48)
            Text(text)
                .font(.system(size: 16))
                .foregroundStyle(.white)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Theme.ink500, in: UnevenRoundedRectangle(topLeadingRadius: 18, bottomLeadingRadius: 18, bottomTrailingRadius: 18, topTrailingRadius: 6, style: .continuous))
                .opacity(pending ? 0.65 : 1)
                .textSelection(.enabled)
        }
        .accessibilityLabel("You: \(text)")
    }
}

/// Gentle feedback on the learner's last message (feedback-card.tsx): corrections, or praise.
struct TutorFeedbackCard: View {
    let corrections: [TutorCorrection]
    let praise: String?
    let language: Language

    private static let amberBackground = Color(hex: 0xFFFBEB)
    private static let amberBorder = Color(hex: 0xFDE68A)
    private static let amberText = Color(hex: 0x92400E)
    private static let roseText = Color(hex: 0x9F1239)
    private static let emeraldText = Color(hex: 0x065F46)

    var body: some View {
        HStack {
            Spacer(minLength: 40)
            if !corrections.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    Label(corrections.count == 1 ? "A small fix" : "Small fixes", systemImage: "lightbulb.fill")
                        .font(.caption.weight(.bold))
                        .textCase(.uppercase)
                        .foregroundStyle(Color(hex: 0xB45309))
                    ForEach(Array(corrections.enumerated()), id: \.offset) { _, correction in
                        VStack(alignment: .leading, spacing: 3) {
                            Text("You wrote \(Text(correction.original).strikethrough(color: Color(hex: 0xFB7185)).foregroundStyle(Self.roseText)) → \(Text(correction.corrected).bold().foregroundStyle(Self.emeraldText))")
                                .font(.subheadline)
                                .foregroundStyle(Self.amberText)
                                .accessibilityLabel("You wrote \(correction.original), should be \(correction.corrected)")
                            Text(correction.explanation)
                                .font(.footnote)
                                .foregroundStyle(Self.amberText.opacity(0.85))
                        }
                    }
                }
                .padding(12)
                .background(Self.amberBackground, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Self.amberBorder, lineWidth: 1))
            } else if let praise {
                Label(praise, systemImage: "sparkles")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Self.emeraldText)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(Color(hex: 0xECFDF5), in: Capsule())
                    .overlay(Capsule().stroke(Color(hex: 0xA7F3D0), lineWidth: 1))
            }
        }
    }
}

/// A tutor message (tutor-bubble.tsx): target-language text first; translation and reading a tap away;
/// a Listen button; the tip; and the message's words to save to the review deck.
struct TutorBubble: View {
    let message: TutorMessage
    let language: Language
    let showTranslation: Bool
    let showRomanization: Bool
    let slowAudio: Bool
    let saveState: (TutorVocabulary) -> TutorSaveState
    let onSave: (TutorVocabulary) -> Void

    @State private var revealed = false

    private var player: SpeechPlayer { SpeechPlayer.shared }
    private var payload: TutorReply? { message.payload }
    private var romanization: String? { payload?.romanization }
    private var translation: String? { payload?.translation }

    var body: some View {
        let translationVisible = translation != nil && (revealed || showTranslation)
        let romanizationVisible = romanization != nil && (revealed || showRomanization)
        let prefsShowAll = (translation == nil || showTranslation) && (romanization == nil || showRomanization)
        let hasHidden = translation != nil || romanization != nil

        HStack {
            VStack(alignment: .leading, spacing: 8) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(message.content)
                        .font(.system(size: language.rtl ? 19 : 17))
                        .foregroundStyle(Theme.ink950)
                        .multilineTextAlignment(language.rtl ? .trailing : .leading)
                        .frame(maxWidth: .infinity, alignment: language.rtl ? .trailing : .leading)
                        .textSelection(.enabled)
                    if romanizationVisible, let romanization {
                        Text(romanization).font(.subheadline).italic().foregroundStyle(Theme.ink400)
                    }
                    if translationVisible, let translation {
                        Divider()
                        Text(translation).font(.subheadline).foregroundStyle(Theme.ink600)
                    }
                    HStack(spacing: 6) {
                        listenButton
                        if hasHidden && !prefsShowAll {
                            Button {
                                withAnimation(.easeInOut(duration: 0.2)) { revealed.toggle() }
                            } label: {
                                Label(
                                    revealed ? "Hide" : (romanization != nil && !showRomanization ? "Reading & meaning" : "Translate"),
                                    systemImage: revealed ? "eye.slash" : "eye"
                                )
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(Theme.ink600)
                                .padding(.horizontal, 10)
                                .frame(height: 30)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.top, 2)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 12)
                .background(Color.white, in: UnevenRoundedRectangle(topLeadingRadius: 6, bottomLeadingRadius: 18, bottomTrailingRadius: 18, topTrailingRadius: 18, style: .continuous))
                .overlay(UnevenRoundedRectangle(topLeadingRadius: 6, bottomLeadingRadius: 18, bottomTrailingRadius: 18, topTrailingRadius: 18, style: .continuous).stroke(Theme.ink100, lineWidth: 1))

                if let tip = payload?.tip {
                    Text("\(Text("Tip: ").bold().foregroundStyle(Theme.ember600))\(tip)")
                        .font(.footnote)
                        .foregroundStyle(Theme.ink700)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Theme.ember100.opacity(0.6), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                }

                if let words = payload?.vocabulary, !words.isEmpty {
                    TutorFlowLayout(spacing: 6) {
                        ForEach(words, id: \.word) { item in
                            TutorVocabChip(item: item, state: saveState(item), language: language) { onSave(item) }
                        }
                    }
                    .accessibilityElement(children: .contain)
                    .accessibilityLabel("Words from this message")
                }
            }
            Spacer(minLength: 28)
        }
    }

    private var listenButton: some View {
        let playing = player.isPlaying(message.content)
        return Button {
            if playing {
                player.stop()
            } else {
                player.play(message.content, language: language.code, romanization: romanization, slow: slowAudio)
            }
        } label: {
            HStack(spacing: 5) {
                if playing && player.isLoading {
                    ProgressView().controlSize(.mini).tint(Theme.ink500)
                } else {
                    Image(systemName: playing ? "stop.fill" : "speaker.wave.2.fill")
                }
                Text(playing ? "Stop" : "Listen")
            }
            .font(.caption.weight(.semibold))
            .foregroundStyle(Theme.ink600)
            .padding(.horizontal, 10)
            .frame(height: 30)
            .background(Theme.ink50, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(playing ? "Stop audio" : "Listen")
    }
}

/// A word from the tutor's reply; tap to add it to the review deck (vocab-chip.tsx).
struct TutorVocabChip: View {
    let item: TutorVocabulary
    let state: TutorSaveState
    let language: Language
    let onSave: () -> Void

    var body: some View {
        let saved = state == .saved
        Button(action: onSave) {
            HStack(spacing: 5) {
                Group {
                    switch state {
                    case .saving: ProgressView().controlSize(.mini)
                    case .saved: Image(systemName: "bookmark.fill")
                    case .error: Image(systemName: "exclamationmark.arrow.circlepath")
                    case .idle: Image(systemName: "bookmark")
                    }
                }
                .font(.caption2.weight(.bold))
                Text("\(Text(item.word).bold())\(item.romanization.map { " \($0)" } ?? "") · \(item.translation)")
                    .font(.caption)
                    .lineLimit(1)
            }
            .foregroundStyle(saved ? Color(hex: 0x065F46) : state == .error ? Color(hex: 0x9F1239) : Theme.ink700)
            .padding(.horizontal, 9)
            .padding(.vertical, 6)
            .background(saved ? Color(hex: 0xECFDF5) : state == .error ? Color(hex: 0xFFF1F2) : Theme.ink50, in: Capsule())
            .overlay(Capsule().stroke(saved ? Color(hex: 0xA7F3D0) : state == .error ? Color(hex: 0xFECDD3) : Theme.ink100, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .disabled(saved || state == .saving)
        .accessibilityLabel(saved ? "\(item.word) is in your review deck" : "Save \(item.word), \(item.translation), to your review deck")
        .sensoryFeedback(.success, trigger: saved) { _, now in now }
    }
}

/// "Your tutor is typing" dots (typing-indicator.tsx), with a reassurance after a long wait.
struct TutorTypingIndicator: View {
    var slow = false
    var label = "Your tutor is typing"

    @State private var phase = 0.0

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            HStack(spacing: 5) {
                ForEach(0..<3) { index in
                    Circle()
                        .fill(Theme.ink300)
                        .frame(width: 8, height: 8)
                        .offset(y: dotOffset(index))
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 14)
            .background(Color.white, in: Capsule())
            .overlay(Capsule().stroke(Theme.ink100, lineWidth: 1))
            if slow {
                Text("Still thinking — longer replies take a moment…")
                    .font(.footnote)
                    .foregroundStyle(Theme.ink600)
                    .transition(.opacity)
            }
            Spacer()
        }
        .animation(.easeInOut, value: slow)
        .onAppear {
            withAnimation(.linear(duration: 0.9).repeatForever(autoreverses: false)) { phase = 1 }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private func dotOffset(_ index: Int) -> CGFloat {
        let shifted = (phase + Double(index) * 0.18).truncatingRemainder(dividingBy: 1)
        return CGFloat(-4 * sin(shifted * .pi))
    }
}

/// Lays children out in rows, wrapping like text (for word chips).
struct TutorFlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var rowHeight: CGFloat = 0
        var widest: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: maxWidth, height: nil))
            if x > 0 && x + size.width > maxWidth {
                y += rowHeight + spacing
                x = 0
                rowHeight = 0
            }
            x += size.width + spacing
            widest = max(widest, x - spacing)
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: min(widest, maxWidth), height: y + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var rowHeight: CGFloat = 0
        for subview in subviews {
            let size = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            if x > bounds.minX && x + size.width > bounds.maxX {
                y += rowHeight + spacing
                x = bounds.minX
                rowHeight = 0
            }
            subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(width: min(size.width, bounds.width), height: size.height))
            x += size.width + spacing
            rowHeight = max(rowHeight, size.height)
        }
    }
}
