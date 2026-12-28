import SwiftUI

// One view per exercise kind (src/components/lesson/exercises/*). Each keeps its own input state, reports
// the answer so far with `onDraft` (or submits at once with `onSubmit`, for matching) and locks once
// `revealed` is set. The player gives every step (and every retry of it) a fresh view.

struct LessonExerciseContext {
    let language: Language
    let showRomanization: Bool
    /// Set once the answer has been checked: inputs lock and the answer is revealed.
    let revealed: LessonGradeResult?
    /// How many times this step has been retried (reshuffles options and tiles).
    let retry: Int
    let onDraft: (LessonAnswer?) -> Void
    let onSubmit: (LessonAnswer) -> Void
    /// Return key on the keyboard: check / continue.
    let onReturn: () -> Void
}

struct LessonStepView: View {
    let step: LessonStep
    let context: LessonExerciseContext

    var body: some View {
        switch step {
        case .intro(let intro): LessonIntroCard(step: intro, context: context)
        case .tip(let tip): LessonTipCard(step: tip)
        case .choice(let choice): LessonChoiceExercise(step: choice, context: context)
        case .listen(let listen): LessonListenExercise(step: listen, context: context)
        case .match(let match): LessonMatchExercise(step: match, context: context)
        case .fill(let fill): LessonFillExercise(step: fill, context: context)
        case .build(let build): LessonBuildExercise(step: build, context: context)
        case .type(let type): LessonTypeExercise(step: type, context: context)
        case .unsupported: EmptyView()
        }
    }
}

// MARK: - Intro

/// Teaches one new word before it is tested: picture, word, sound, reading aid, meaning and an example.
struct LessonIntroCard: View {
    let step: LessonIntroStep
    let context: LessonExerciseContext

    @State private var appeared = false
    @State private var autoPlayed = false

    var body: some View {
        let word = step.word
        let rtl = context.language.rtl
        VStack(alignment: .leading, spacing: 16) {
            LessonPromptHeader(title: step.again == true ? "Look at this word again" : "Learn this word", badge: step.again == true ? nil : .newWord)
            Spacer(minLength: 4)
            VStack(spacing: 0) {
                LessonPictureView(url: word.picture?.url, size: 136, placeholder: Theme.ink50)
                    .padding(.bottom, 18)
                HStack(spacing: 14) {
                    LessonTargetTextView(
                        text: word.word,
                        romanization: word.romanization,
                        language: context.language,
                        showRomanization: context.showRomanization,
                        font: Theme.display(40),
                        romanizationFont: .body,
                        color: LessonColors.indigo600,
                        romanizationColor: Theme.ink400
                    )
                    LessonSpeakButton(text: word.word, romanization: word.romanization, language: context.language, size: 48, surface: .light, label: "Listen to \(word.word)")
                }
                Text(word.translation)
                    .font(.title2.weight(.bold))
                    .foregroundStyle(Theme.ink950)
                    .multilineTextAlignment(.center)
                    .padding(.top, 14)
                if let partOfSpeech = word.partOfSpeech, !partOfSpeech.isEmpty {
                    Text(partOfSpeech.uppercased())
                        .font(.caption.weight(.semibold))
                        .tracking(1)
                        .foregroundStyle(Theme.ink300)
                        .padding(.top, 4)
                }
                if let example = word.example, !example.isEmpty {
                    HStack(alignment: .top, spacing: 10) {
                        VStack(alignment: rtl ? .trailing : .leading, spacing: 4) {
                            LessonTargetTextView(
                                text: example,
                                romanization: word.exampleRomanization,
                                language: context.language,
                                showRomanization: context.showRomanization,
                                font: .title3.weight(.semibold),
                                romanizationFont: .subheadline,
                                alignment: .leading,
                                color: Theme.ink900,
                                romanizationColor: Theme.ink400
                            )
                            if let translation = word.exampleTranslation, !translation.isEmpty {
                                Text(translation).font(.subheadline).foregroundStyle(Theme.ink600)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: rtl ? .trailing : .leading)
                        LessonSpeakButton(text: example, romanization: word.exampleRomanization, language: context.language, size: 36, surface: .light, label: "Listen to the example")
                    }
                    .padding(14)
                    .background(Theme.paper, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .padding(.top, 22)
                }
            }
            .padding(24)
            .frame(maxWidth: .infinity)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .shadow(color: Color.black.opacity(0.25), radius: 18, y: 8)
            .scaleEffect(appeared ? 1 : 0.94)
            .opacity(appeared ? 1 : 0)
            Spacer(minLength: 4)
        }
        .onAppear {
            withAnimation(.spring(response: 0.45, dampingFraction: 0.75)) { appeared = true }
            // Say the new word once when the card appears; the speaker is right there to hear it again.
            guard !autoPlayed else { return }
            autoPlayed = true
            LessonAudio.play(word.word, language: context.language.code, romanization: word.romanization)
        }
    }
}

// MARK: - Tip

/// The unit's grammar or usage point, shown before the sentence exercises that use it.
struct LessonTipCard: View {
    let step: LessonTipStep
    @State private var appeared = false

    var body: some View {
        VStack {
            Spacer(minLength: 0)
            VStack(alignment: .leading, spacing: 10) {
                Label("QUICK TIP", systemImage: "lightbulb.fill")
                    .font(.subheadline.weight(.bold))
                    .tracking(0.6)
                    .foregroundStyle(LessonColors.amber700)
                Text(step.title)
                    .font(Theme.display(26))
                    .foregroundStyle(Theme.ink950)
                    .fixedSize(horizontal: false, vertical: true)
                Text(step.body)
                    .font(.title3)
                    .foregroundStyle(Theme.ink700)
                    .lineSpacing(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(24)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(LessonColors.amber50, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).stroke(LessonColors.amber200, lineWidth: 2))
            .shadow(color: Color.black.opacity(0.25), radius: 18, y: 8)
            .scaleEffect(appeared ? 1 : 0.96)
            .opacity(appeared ? 1 : 0)
            Spacer(minLength: 0)
        }
        .onAppear { withAnimation(.easeOut(duration: 0.3)) { appeared = true } }
    }
}

// MARK: - Options

enum LessonOptionState {
    case idle, selected, correct, wrong, dimmed
}

/// Large, thumb-friendly answer button with selected / correct / wrong states.
struct LessonOptionButton<Label: View>: View {
    let state: LessonOptionState
    var centered = false
    let action: () -> Void
    @ViewBuilder let label: () -> Label

    private var fill: Color {
        switch state {
        case .idle: return Color.white.opacity(0.08)
        case .selected: return LessonColors.sky400.opacity(0.22)
        case .correct: return LessonColors.emerald400.opacity(0.25)
        case .wrong: return LessonColors.rose400.opacity(0.25)
        case .dimmed: return Color.white.opacity(0.04)
        }
    }

    private var border: Color {
        switch state {
        case .idle: return Color.white.opacity(0.2)
        case .selected: return LessonColors.sky300
        case .correct: return LessonColors.emerald300
        case .wrong: return LessonColors.rose300
        case .dimmed: return Color.white.opacity(0.1)
        }
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                label()
                    .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
                if state == .correct {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(LessonColors.emerald300)
                } else if state == .wrong {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(LessonColors.rose300)
                }
            }
            .font(.title3.weight(.semibold))
            .foregroundStyle(.white)
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(fill, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(border, lineWidth: 2))
            .opacity(state == .dimmed ? 0.5 : 1)
            .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(LessonPressStyle())
        .accessibilityAddTraits(state == .selected ? .isSelected : [])
    }
}

/// A slight press-down on tap.
struct LessonPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

/// Multiple-choice options; reshuffled on a retry so the position can't be memorised.
struct LessonOptionList: View {
    enum Arrangement { case list, grid }

    let stepId: String
    let options: [LessonChoiceOption]
    let answerId: String
    let context: LessonExerciseContext
    var arrangement: Arrangement = .list
    let onSelect: (LessonChoiceOption) -> Void

    @State private var selected: String?

    private var ordered: [LessonChoiceOption] {
        context.retry > 0 ? LessonRandom.shuffled(options, seed: "\(stepId):\(context.retry)") : options
    }

    private func state(for option: LessonChoiceOption) -> LessonOptionState {
        guard context.revealed != nil else { return option.id == selected ? .selected : .idle }
        if option.id == answerId { return .correct }
        if option.id == selected { return .wrong }
        return .dimmed
    }

    var body: some View {
        let columns = arrangement == .grid
            ? [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
            : [GridItem(.flexible())]
        LazyVGrid(columns: columns, spacing: 12) {
            ForEach(ordered) { option in
                LessonOptionButton(state: state(for: option), centered: arrangement == .grid) {
                    guard context.revealed == nil else { return }
                    LessonHaptics.tap()
                    selected = option.id
                    onSelect(option)
                } label: {
                    if option.isTarget {
                        LessonTargetTextView(
                            text: option.text,
                            romanization: option.romanization,
                            language: context.language,
                            showRomanization: context.showRomanization,
                            font: .title3.weight(.semibold),
                            romanizationFont: .caption,
                            alignment: arrangement == .grid ? .center : .leading
                        )
                    } else {
                        Text(option.text).multilineTextAlignment(arrangement == .grid ? .center : .leading)
                    }
                }
                .disabled(context.revealed != nil)
            }
        }
        .animation(.easeOut(duration: 0.15), value: selected)
    }
}

// MARK: - Choice

/// Meaning multiple choice in either direction. `variant` marks answers given to a listening fallback.
struct LessonChoiceExercise: View {
    let step: LessonChoiceStep
    let context: LessonExerciseContext
    var variant: String?

    private var badge: LessonPromptHeader.Badge? {
        if step.quickCheck == true { return .quickCheck }
        if step.isReview == true { return .review }
        return nil
    }

    var body: some View {
        VStack(spacing: 20) {
            LessonPromptHeader(title: step.toEnglish ? "What does this mean?" : "How do you say this?", badge: badge)
            Spacer(minLength: 8)
            if step.toEnglish {
                HStack(spacing: 14) {
                    LessonTargetTextView(
                        text: step.prompt.text,
                        romanization: step.prompt.romanization,
                        language: context.language,
                        showRomanization: context.showRomanization,
                        font: Theme.display(40),
                        romanizationFont: .body
                    )
                    LessonSpeakButton(text: step.prompt.text, romanization: step.prompt.romanization, language: context.language)
                }
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 16) {
                    // Never next to the target word: there the picture would give the meaning away.
                    LessonPictureView(url: step.picture?.url, size: 128)
                        .shadow(color: Color.black.opacity(0.25), radius: 12, y: 6)
                    Text("“\(step.prompt.text)”")
                        .font(Theme.display(32))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity)
            }
            Spacer(minLength: 8)
            LessonOptionList(stepId: step.id, options: step.options, answerId: step.answerId, context: context) { option in
                context.onDraft(.choice(optionId: option.id, variant: variant))
            }
        }
    }
}

// MARK: - Listen

/// Hear the word, pick its meaning. Plays on appear; "Can't listen now" switches to the step's written
/// fallback (a meaning question, graded as the fallback).
struct LessonListenExercise: View {
    let step: LessonListenStep
    let context: LessonExerciseContext

    @State private var fallback = false
    @State private var heard = false
    @State private var lastSlow = false
    @State private var autoPlayed = false

    var body: some View {
        if fallback {
            LessonChoiceExercise(step: step.fallback, context: context, variant: "fallback")
                .transition(.opacity)
        } else {
            listening
        }
    }

    private var listening: some View {
        let player = SpeechPlayer.shared
        let active = player.isPlaying(step.audio.text)
        let loading = active && player.isLoading
        return VStack(spacing: 20) {
            LessonPromptHeader(title: "What did you hear?")
            Spacer(minLength: 8)
            VStack(spacing: 14) {
                HStack(spacing: 18) {
                    Button { play(slow: false) } label: {
                        ZStack {
                            RoundedRectangle(cornerRadius: 30, style: .continuous)
                                .fill(LessonColors.sky400)
                                .shadow(color: LessonColors.sky400.opacity(0.45), radius: 16, y: 8)
                            if loading && !lastSlow {
                                ProgressView().controlSize(.large).tint(.white)
                            } else {
                                Image(systemName: "speaker.wave.3.fill")
                                    .font(.system(size: 42, weight: .bold))
                                    .foregroundStyle(.white)
                                    .symbolEffect(.variableColor.iterative, isActive: active && !lastSlow)
                            }
                        }
                        .frame(width: 112, height: 112)
                    }
                    .buttonStyle(LessonPressStyle())
                    .accessibilityLabel(heard ? "Play the audio again" : "Tap to listen")

                    Button { play(slow: true) } label: {
                        ZStack {
                            RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.white.opacity(0.15))
                            if loading && lastSlow {
                                ProgressView().tint(.white)
                            } else {
                                Image(systemName: "tortoise.fill")
                                    .font(.system(size: 26, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .symbolEffect(.pulse, isActive: active && lastSlow)
                            }
                        }
                        .frame(width: 64, height: 64)
                    }
                    .buttonStyle(LessonPressStyle())
                    .accessibilityLabel("Play slowly")
                }
                Text(loading ? "Getting the audio…" : heard ? "Tap to hear it again" : "Tap to listen")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white.opacity(0.75))
                    .accessibilityHidden(true)
                if context.revealed != nil {
                    LessonTargetTextView(
                        text: step.audio.text,
                        romanization: step.audio.romanization,
                        language: context.language,
                        showRomanization: context.showRomanization,
                        font: Theme.display(30),
                        romanizationFont: .body
                    )
                    .transition(.opacity.combined(with: .scale(scale: 0.95)))
                }
            }
            .frame(maxWidth: .infinity)
            Spacer(minLength: 8)
            VStack(spacing: 14) {
                LessonOptionList(stepId: step.id, options: step.options, answerId: step.answerId, context: context) { option in
                    context.onDraft(.choice(optionId: option.id, variant: nil))
                }
                if context.revealed == nil {
                    Button {
                        SpeechPlayer.shared.stop()
                        context.onDraft(nil)
                        withAnimation(.easeOut(duration: 0.2)) { fallback = true }
                    } label: {
                        Label("Can't listen now", systemImage: "speaker.slash")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white.opacity(0.7))
                            .padding(.vertical, 6)
                    }
                    .buttonStyle(.plain)
                }
            }
        }
        .animation(.easeOut(duration: 0.25), value: context.revealed != nil)
        .onAppear {
            guard !autoPlayed else { return }
            autoPlayed = true
            play(slow: false)
        }
    }

    private func play(slow: Bool) {
        heard = true
        lastSlow = slow
        LessonAudio.play(step.audio.text, language: context.language.code, romanization: step.audio.romanization, slow: slow)
    }
}

// MARK: - Match

/// Tap a word, then its meaning. Every tap pair is recorded; a wrong pair flashes and is tried again.
struct LessonMatchExercise: View {
    let step: LessonMatchStep
    let context: LessonExerciseContext

    private enum Side { case target, english }

    private struct Selection: Equatable {
        let side: Side
        let id: String
    }

    private struct WrongPair: Equatable {
        let target: String
        let english: String
    }

    @State private var selection: Selection?
    @State private var matched: Set<String> = []
    @State private var wrongFlash: WrongPair?
    @State private var attempts: [LessonMatchTap] = []
    @State private var submitted = false
    @State private var shakes: [String: CGFloat] = [:]

    private var byId: [String: LessonMatchPair] {
        Dictionary(step.pairs.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    private func order(_ ids: [String], _ side: String) -> [String] {
        context.retry > 0 ? LessonRandom.shuffled(ids, seed: "\(step.id):\(side):\(context.retry)") : ids
    }

    var body: some View {
        let pairs = byId
        VStack(spacing: 20) {
            LessonPromptHeader(title: "Tap the matching pairs")
            Spacer(minLength: 8)
            HStack(alignment: .top, spacing: 12) {
                VStack(spacing: 12) {
                    ForEach(order(step.targetOrder, "t"), id: \.self) { id in
                        if let pair = pairs[id] {
                            tile(.target, id) {
                                LessonTargetTextView(
                                    text: pair.target.text,
                                    romanization: pair.target.romanization,
                                    language: context.language,
                                    showRomanization: context.showRomanization,
                                    font: .title3.weight(.semibold),
                                    romanizationFont: .caption
                                )
                            }
                        }
                    }
                }
                VStack(spacing: 12) {
                    ForEach(order(step.englishOrder, "e"), id: \.self) { id in
                        if let pair = pairs[id] {
                            tile(.english, id) {
                                Text(pair.english)
                                    .font(.body.weight(.semibold))
                                    .multilineTextAlignment(.center)
                            }
                        }
                    }
                }
            }
            Spacer(minLength: 8)
        }
    }

    @ViewBuilder
    private func tile<Content: View>(_ side: Side, _ id: String, @ViewBuilder content: () -> Content) -> some View {
        let isMatched = matched.contains(id)
        let isSelected = selection == Selection(side: side, id: id)
        let isWrong = wrongFlash.map { side == .target ? $0.target == id : $0.english == id } ?? false
        let fill: Color = isMatched ? LessonColors.emerald400.opacity(0.18)
            : isWrong ? LessonColors.rose400.opacity(0.3)
            : isSelected ? LessonColors.sky400.opacity(0.25)
            : Color.white.opacity(0.08)
        let border: Color = isMatched ? LessonColors.emerald300.opacity(0.6)
            : isWrong ? LessonColors.rose300
            : isSelected ? LessonColors.sky300
            : Color.white.opacity(0.2)
        let shakeKey = "\(side == .target ? "t" : "e"):\(id)"

        Button { tap(side, id) } label: {
            content()
                .foregroundStyle(isMatched ? LessonColors.emerald50 : .white)
                .padding(.horizontal, 10)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 66)
                .background(fill, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(border, lineWidth: 2))
                .opacity(isMatched ? 0.55 : 1)
                .contentShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
        }
        .buttonStyle(LessonPressStyle())
        .disabled(isMatched || context.revealed != nil)
        .modifier(LessonShakeEffect(shakes: shakes[shakeKey] ?? 0, travel: 6))
        .animation(.easeOut(duration: 0.15), value: isSelected)
        .animation(.easeOut(duration: 0.2), value: isMatched)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private func tap(_ side: Side, _ id: String) {
        guard context.revealed == nil, !submitted, !matched.contains(id) else { return }
        if side == .target, let pair = byId[id] {
            LessonAudio.play(pair.target.text, language: context.language.code, romanization: pair.target.romanization)
        }
        guard let current = selection, current.side != side else {
            LessonHaptics.tap()
            selection = Selection(side: side, id: id)
            return
        }

        let targetId = side == .target ? id : current.id
        let englishId = side == .english ? id : current.id
        attempts.append(LessonMatchTap(target: targetId, english: englishId))
        selection = nil

        if targetId == englishId {
            LessonHaptics.soft()
            matched.insert(targetId)
            if matched.count == step.pairs.count, !submitted {
                submitted = true
                let final = attempts
                Task { @MainActor in
                    try? await Task.sleep(nanoseconds: 250_000_000)
                    context.onSubmit(.match(attempts: final))
                }
            }
        } else {
            LessonHaptics.error()
            let pair = WrongPair(target: targetId, english: englishId)
            wrongFlash = pair
            withAnimation(.linear(duration: 0.35)) {
                shakes["t:\(targetId)", default: 0] += 1
                shakes["e:\(englishId)", default: 0] += 1
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 600_000_000)
                if wrongFlash == pair { wrongFlash = nil }
            }
        }
    }
}

// MARK: - Fill

/// Pick the word that completes the sentence; the English meaning makes the answer unambiguous.
struct LessonFillExercise: View {
    let step: LessonFillStep
    let context: LessonExerciseContext

    @State private var selectedText: String?

    private var sentence: AttributedString {
        let slot = context.revealed != nil ? step.blank : selectedText
        let color: Color = context.revealed.map { $0.correct ? LessonColors.emerald300 : LessonColors.rose300 } ?? LessonColors.sky300
        var result = AttributedString(step.before)
        if let slot {
            var filled = AttributedString(slot)
            filled.swiftUI.foregroundColor = color
            filled.swiftUI.backgroundColor = color.opacity(0.18)
            filled.swiftUI.underlineStyle = Text.LineStyle(pattern: .solid, color: color)
            result.append(filled)
        } else {
            var empty = AttributedString(LessonText.usesSpaces(context.language.code) ? "\u{2007}\u{2007}\u{2007}\u{2007}\u{2007}\u{2007}" : "\u{3000}\u{3000}")
            empty.swiftUI.backgroundColor = Color.white.opacity(0.12)
            empty.swiftUI.underlineStyle = Text.LineStyle(pattern: .solid, color: Color.white.opacity(0.6))
            result.append(empty)
        }
        result.append(AttributedString(step.after))
        return result
    }

    var body: some View {
        VStack(spacing: 20) {
            LessonPromptHeader(title: "Complete the sentence")
            Spacer(minLength: 8)
            VStack(spacing: 12) {
                Text(sentence)
                    .font(.system(size: 28, weight: .bold))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .lineSpacing(6)
                    .fixedSize(horizontal: false, vertical: true)
                    .animation(.easeOut(duration: 0.15), value: selectedText)
                if context.revealed != nil, context.showRomanization, let romanization = step.sentence.romanization, !romanization.isEmpty {
                    Text(romanization).font(.body).foregroundStyle(.white.opacity(0.8)).multilineTextAlignment(.center)
                }
                Text("“\(step.translation)”")
                    .font(.body)
                    .foregroundStyle(.white.opacity(0.75))
                    .multilineTextAlignment(.center)
            }
            .frame(maxWidth: .infinity)
            Spacer(minLength: 8)
            LessonOptionList(stepId: step.id, options: step.options, answerId: step.answerId, context: context, arrangement: .grid) { option in
                selectedText = option.text
                context.onDraft(.choice(optionId: option.id, variant: nil))
            }
        }
    }
}

// MARK: - Build

/// Build the sentence from a word bank. Tap a tile to place it, tap it again to take it back.
struct LessonBuildExercise: View {
    let step: LessonBuildStep
    let context: LessonExerciseContext

    @State private var placed: [String] = []
    @Namespace private var tiles

    private var bank: [LessonBuildTile] {
        context.retry > 0 ? LessonRandom.shuffled(step.tiles, seed: "\(step.id):\(context.retry)") : step.tiles
    }

    private var direction: LayoutDirection { context.language.rtl ? .rightToLeft : .leftToRight }

    var body: some View {
        let byId = Dictionary(step.tiles.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let lineColor: Color = context.revealed.map { $0.correct ? LessonColors.emerald300 : LessonColors.rose300 } ?? Color.white.opacity(0.3)
        VStack(spacing: 22) {
            LessonPromptHeader(title: "Build the sentence")
            Text("“\(step.translation)”")
                .font(.title2.weight(.bold))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .fixedSize(horizontal: false, vertical: true)

            LessonFlowLayout(spacing: 8, lineSpacing: 10) {
                ForEach(placed, id: \.self) { id in
                    if let tile = byId[id] {
                        tileButton(tile) { remove(id) }
                            .matchedGeometryEffect(id: id, in: tiles)
                    }
                }
            }
            .frame(maxWidth: .infinity, minHeight: 110, alignment: .topLeading)
            .padding(.bottom, 10)
            .overlay(alignment: .bottom) { Rectangle().fill(lineColor).frame(height: 2) }
            .environment(\.layoutDirection, direction)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Your answer")

            Spacer(minLength: 0)

            LessonFlowLayout(spacing: 8, lineSpacing: 10, centered: true) {
                ForEach(bank) { tile in
                    ZStack {
                        tileLabel(tile).hidden()
                        if placed.contains(tile.id) {
                            RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.white.opacity(0.14))
                        } else {
                            tileButton(tile) { add(tile.id) }
                                .matchedGeometryEffect(id: tile.id, in: tiles)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity)
            .environment(\.layoutDirection, direction)
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Word bank")
        }
    }

    private func tileLabel(_ tile: LessonBuildTile) -> some View {
        Text(tile.text)
            .font(.title3.weight(.semibold))
            .foregroundStyle(Theme.ink950)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(Color.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.ink200, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.2), radius: 0, y: 3)
    }

    private func tileButton(_ tile: LessonBuildTile, action: @escaping () -> Void) -> some View {
        Button(action: action) { tileLabel(tile) }
            .buttonStyle(LessonPressStyle())
            .disabled(context.revealed != nil)
    }

    private func add(_ id: String) {
        guard context.revealed == nil else { return }
        LessonHaptics.tap()
        withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) { placed.append(id) }
        context.onDraft(.build(tileIds: placed))
    }

    private func remove(_ id: String) {
        guard context.revealed == nil else { return }
        LessonHaptics.tap()
        withAnimation(.spring(response: 0.32, dampingFraction: 0.82)) { placed.removeAll { $0 == id } }
        context.onDraft(placed.isEmpty ? nil : .build(tileIds: placed))
    }
}

// MARK: - Type

/// Typed recall from English. Grading forgives case, punctuation and accents (with a gentle note).
struct LessonTypeExercise: View {
    let step: LessonTypeStep
    let context: LessonExerciseContext

    @State private var value = ""
    @FocusState private var focused: Bool

    private static let specialCharacters: [String: [String]] = [
        "de": ["ä", "ö", "ü", "ß"],
        "pt-BR": ["á", "â", "ã", "à", "ç", "é", "ê", "í", "ó", "ô", "õ", "ú"],
        "no": ["æ", "ø", "å"],
    ]

    private var languageName: String {
        context.language.name.replacingOccurrences(of: #" \(.*\)$"#, with: "", options: .regularExpression)
    }

    private var borderColor: Color {
        guard let revealed = context.revealed else { return focused ? LessonColors.sky400 : Color.white }
        return revealed.correct ? LessonColors.emerald400 : LessonColors.rose400
    }

    var body: some View {
        let specials = Self.specialCharacters[context.language.code] ?? []
        VStack(spacing: 20) {
            LessonPromptHeader(
                title: step.quickCheck == true ? "How do you say this in \(languageName)?" : "Type this in \(languageName)",
                badge: step.quickCheck == true ? .quickCheck : nil
            )
            Text("“\(step.prompt)”")
                .font(Theme.display(30))
                .foregroundStyle(.white)
                .multilineTextAlignment(.center)
                .frame(maxWidth: .infinity)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 10)

            VStack(spacing: 12) {
                TextField("", text: $value, prompt: Text("Type in \(languageName)…").foregroundStyle(Theme.ink300))
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(Theme.ink950)
                    .tint(LessonColors.indigo600)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.default)
                    .submitLabel(.done)
                    .focused($focused)
                    .disabled(context.revealed != nil)
                    .onSubmit { context.onReturn() }
                    .environment(\.layoutDirection, context.language.rtl ? .rightToLeft : .leftToRight)
                    .padding(.horizontal, 18)
                    .frame(height: 64)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(borderColor, lineWidth: 3))
                    .accessibilityLabel("Your answer in \(languageName)")

                if !specials.isEmpty && context.revealed == nil {
                    LessonFlowLayout(spacing: 8, lineSpacing: 8) {
                        ForEach(specials, id: \.self) { character in
                            Button {
                                LessonHaptics.tap()
                                value += character
                            } label: {
                                Text(character)
                                    .font(.title3.weight(.semibold))
                                    .foregroundStyle(.white)
                                    .frame(minWidth: 46, minHeight: 46)
                                    .background(Color.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Color.white.opacity(0.25), lineWidth: 1))
                            }
                            .buttonStyle(LessonPressStyle())
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityLabel("Special characters")
                }
            }
            Spacer(minLength: 0)
        }
        .onChange(of: value) { _, text in
            context.onDraft(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : .type(text: text))
        }
        .onChange(of: context.revealed != nil) { _, revealed in
            if revealed { focused = false }
        }
        .task {
            // After the step's slide-in, so the keyboard doesn't fight the transition.
            try? await Task.sleep(nanoseconds: 350_000_000)
            if context.revealed == nil { focused = true }
        }
    }
}
