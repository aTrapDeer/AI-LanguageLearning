import SwiftUI

/// One word from "My words" (src/components/review/word-detail.tsx): how firmly it is held, what is left
/// before it counts as known, its example, answer counts and latest answers, and training just this word.
struct WordDetailView: View {
    let item: VocabularyListItem
    let language: Language
    let onStar: (Bool) -> Void
    let onDelete: () async -> Void

    @Environment(AppState.self) private var appState
    @Environment(\.dismiss) private var dismiss
    @State private var starred: Bool
    @State private var detail: WordDetailResponse?
    @State private var error: String?
    @State private var confirmingDelete = false
    @State private var deleting = false

    init(item: VocabularyListItem, language: Language, starred: Bool, onStar: @escaping (Bool) -> Void, onDelete: @escaping () async -> Void) {
        self.item = item
        self.language = language
        _starred = State(initialValue: starred)
        self.onStar = onStar
        self.onDelete = onDelete
    }

    private var word: VocabularyListItem { detail?.word ?? item }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                heading
                if let detail {
                    example(detail)
                    tallies(detail)
                    if !detail.history.isEmpty { history(detail.history) }
                    footnote(detail)
                } else if let error {
                    NoticeBanner(message: error)
                    Button("Try again") { Task { await load() } }.buttonStyle(SecondaryButtonStyle())
                } else {
                    ProgressView().frame(maxWidth: .infinity, minHeight: 160)
                }
            }
            .padding(16)
        }
        .background(Theme.paper.ignoresSafeArea())
        .safeAreaInset(edge: .bottom) {
            Button {
                appState.startPractice(.words(language, ids: [item.id]), language: language)
            } label: {
                Label("Train this word", systemImage: "dumbbell.fill")
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(deleting)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(Theme.paper)
        }
        .navigationTitle(item.word)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button {
                    starred.toggle()
                    onStar(starred)
                } label: {
                    Image(systemName: starred ? "star.fill" : "star").foregroundStyle(starred ? ReviewPalette.amber : Theme.ink500)
                }
                .accessibilityLabel(starred ? "Take the star off" : "Star this word")
                Button(role: .destructive) {
                    confirmingDelete = true
                } label: {
                    Image(systemName: "trash")
                }
                .disabled(deleting)
                .accessibilityLabel("Remove from my words")
            }
        }
        .confirmationDialog("Remove “\(item.word)”?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Remove", role: .destructive) {
                deleting = true
                Task {
                    await onDelete()
                    dismiss()
                }
            }
            Button("Keep", role: .cancel) {}
        } message: {
            Text("It leaves your review deck and its progress is lost.")
        }
        .task { await load() }
        .onChange(of: appState.practiceRounds) { Task { await load() } }
    }

    // MARK: Sections

    private var heading: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(word.word)
                        .font(Theme.display(32))
                        .foregroundStyle(Theme.ink950)
                        .environment(\.layoutDirection, language.reviewLayoutDirection)
                    if let reading = word.romanization, !reading.isEmpty {
                        Text(reading).font(.body).foregroundStyle(Theme.ink400)
                    }
                    Text(word.translation).font(.title3).foregroundStyle(Theme.ink600)
                }
                Spacer(minLength: 0)
                ReviewSpeakerButton(text: word.word, language: language.code, romanization: word.romanization)
            }
            if let strength = word.strength {
                Divider()
                WordStrengthMeter(strength: strength)
                if let detail {
                    Text(nextStep(detail, strength: strength))
                        .font(.subheadline)
                        .foregroundStyle(Theme.ink700)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .card()
    }

    @ViewBuilder
    private func example(_ detail: WordDetailResponse) -> some View {
        if let sentence = detail.word.exampleSentence, !sentence.isEmpty {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(sentence)
                        .font(.body.weight(.semibold))
                        .foregroundStyle(Theme.ink950)
                        .environment(\.layoutDirection, language.reviewLayoutDirection)
                    if let translation = detail.exampleTranslation, !translation.isEmpty {
                        Text(translation).font(.subheadline).foregroundStyle(Theme.ink600)
                    }
                }
                Spacer(minLength: 0)
                ReviewSpeakerButton(text: sentence, language: language.code, size: 36)
            }
            .card()
        }
    }

    private func tallies(_ detail: WordDetailResponse) -> some View {
        HStack(spacing: 10) {
            tally("Recognised", score(detail.recognition), hint: "Times you picked its meaning correctly")
            tally("Recalled", score(detail.recall), hint: "Times you produced the word from its meaning")
            tally("In sentences", "\(detail.inSentences)", hint: "Times you used it correctly inside a sentence")
        }
    }

    private func score(_ tally: WordDetailResponse.Tally) -> String {
        tally.total == 0 ? "–" : "\(tally.correct)/\(tally.total)"
    }

    private func tally(_ label: String, _ value: String, hint: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.title3.weight(.heavy).monospacedDigit()).foregroundStyle(Theme.ink950)
            Text(label).font(.caption).foregroundStyle(Theme.ink600).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, minHeight: 64)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityHint(hint)
    }

    private func history(_ events: [WordDetailResponse.Event]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Latest answers, newest first").font(.subheadline.weight(.bold)).foregroundStyle(Theme.ink700)
            LessonFlowLayout(spacing: 6, lineSpacing: 6) {
                ForEach(Array(events.enumerated()), id: \.offset) { _, event in
                    let color = event.correct ? Color(hex: 0x065F46) : Color(hex: 0x9F1239)
                    HStack(spacing: 4) {
                        Image(systemName: event.correct ? "checkmark" : "xmark").font(.system(size: 9, weight: .heavy))
                        Text(shortDate(event.at)).font(.caption.weight(.semibold))
                    }
                    .foregroundStyle(color)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                    .background(event.correct ? Color(hex: 0xD1FAE5) : Color(hex: 0xFFE4E6), in: Capsule())
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(event.tier == "recall" ? "Recalled" : "Recognised") \(event.correct ? "correctly" : "wrongly"), \(shortDate(event.at))")
                }
            }
        }
        .card()
    }

    private func footnote(_ detail: WordDetailResponse) -> some View {
        var parts: [String] = []
        if let added = detail.addedAt { parts.append("Added \(shortDate(added))") }
        if !detail.word.inDeck {
            parts.append("only met in sentences so far")
        } else if let due = ReviewFormat.dueIn(detail.word.nextReview) {
            parts.append(due == "now" ? "review due now" : "next review \(due)")
        }
        return Text(parts.joined(separator: " · "))
            .font(.footnote)
            .foregroundStyle(Theme.ink600)
            .padding(.horizontal, 4)
    }

    /// What is left before the word counts as known.
    private func nextStep(_ detail: WordDetailResponse, strength: Int) -> String {
        if strength >= 4 { return "Known. A review now and then keeps it that way." }
        if strength == 1 { return "Missed last time. Recall it in a later session to put that right." }
        if detail.recall.correct == 0 { return "Next: recall the word itself from its meaning." }
        if detail.strongDays >= 2 { return "It's been a while. Recall it once more to make it known again." }
        return "Recalled on one day. Recall it again tomorrow or later and it counts as known."
    }

    private func shortDate(_ iso: String) -> String {
        guard let date = ReviewDates.parse(iso) else { return "" }
        return date.formatted(.dateTime.month(.abbreviated).day())
    }

    private func load() async {
        do {
            detail = try await ReviewAPI.word(id: item.id)
            error = nil
        } catch is CancellationError {
            return
        } catch {
            if detail == nil { self.error = error.localizedDescription }
        }
    }
}
