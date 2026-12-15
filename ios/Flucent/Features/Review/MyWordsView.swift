import SwiftUI

/// "My words" (src/components/review/my-words.tsx): every tracked word by knowledge status, with
/// search, filters, adding a word by hand and removing one.
struct MyWordsView: View {
    let language: Language
    /// Open the add form straight away (e.g. from the empty-deck screen).
    @Binding var startAdding: Bool
    let onDeckChanged: () -> Void

    @State private var query = ""
    @State private var debouncedQuery = ""
    @State private var status: WordKnowledgeStatus?
    @State private var data: VocabularyListResponse?
    @State private var extra: [VocabularyListItem] = []
    @State private var hasMore = false
    @State private var error: String?
    @State private var loadingMore = false
    @State private var adding = false
    @State private var flash: String?
    @State private var pendingDelete: VocabularyListItem?
    @State private var deletingId: String?

    private var items: [VocabularyListItem] { (data?.items ?? []) + extra }
    private var counts: VocabularyKnowledgeCounts? { data?.knowledge }

    var body: some View {
        List {
            summarySection
            if adding {
                Section {
                    ReviewAddWordForm(language: language) { word, created in
                        flash = created ? "Added “\(word)”. It's ready to review now." : "“\(word)” is already in your deck."
                        changed()
                    }
                } header: {
                    Text("Add a word")
                }
            }
            if let flash {
                Section {
                    Label(flash, systemImage: "checkmark.circle.fill")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(Theme.success)
                }
                .listRowBackground(Theme.success.opacity(0.08))
            }
            if let error {
                Section {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(.subheadline)
                        .foregroundStyle(Theme.danger)
                }
            }
            if (counts?.total ?? 0) > 0 {
                Section {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass").foregroundStyle(Theme.ink400)
                        TextField("Search words or meanings", text: $query)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                        if !query.isEmpty {
                            Button {
                                query = ""
                            } label: {
                                Image(systemName: "xmark.circle.fill").foregroundStyle(Theme.ink300)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel("Clear search")
                        }
                    }
                }
            }
            if debouncedQuery.isEmpty, status == nil, let weakest = data?.weakest, !weakest.isEmpty {
                Section {
                    ForEach(weakest) { row($0) }
                } header: {
                    Text("Needs practice").foregroundStyle(ReviewPalette.rose)
                }
            }
            wordsSection
        }
        .listStyle(.insetGrouped)
        .scrollContentBackground(.hidden)
        .scrollDismissesKeyboard(.immediately)
        .background(Theme.paper)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    withAnimation { adding.toggle() }
                } label: {
                    Label(adding ? "Close" : "Add word", systemImage: adding ? "xmark" : "plus")
                }
            }
        }
        .refreshable { await load() }
        .task(id: query) {
            let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed != debouncedQuery {
                try? await Task.sleep(for: .milliseconds(250))
                guard !Task.isCancelled else { return }
                debouncedQuery = trimmed
            }
        }
        .task(id: "\(debouncedQuery)|\(status?.rawValue ?? "")") { await load() }
        .task(id: flash) {
            guard flash != nil else { return }
            try? await Task.sleep(for: .seconds(3.5))
            guard !Task.isCancelled else { return }
            withAnimation { flash = nil }
        }
        .onAppear {
            if startAdding {
                adding = true
                startAdding = false
            }
        }
        .onChange(of: startAdding) { _, value in
            if value {
                withAnimation { adding = true }
                startAdding = false
            }
        }
        .confirmationDialog(
            "Remove “\(pendingDelete?.word ?? "")”?",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            titleVisibility: .visible,
            presenting: pendingDelete
        ) { item in
            Button("Remove", role: .destructive) { Task { await delete(item) } }
            Button("Keep", role: .cancel) {}
        } message: { _ in
            Text("It leaves your review deck and its progress is lost.")
        }
    }

    // MARK: Sections

    @ViewBuilder
    private var summarySection: some View {
        Section {
            if let counts, counts.total > 0 {
                HStack(spacing: 8) {
                    ForEach(WordKnowledgeStatus.allCases) { key in
                        filterTile(key, count: counts.count(key))
                    }
                }
                .listRowInsets(EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12))
                if let status {
                    Text("\(status.hint). Tap again to show every word.")
                        .font(.footnote)
                        .foregroundStyle(Theme.ink600)
                }
            } else if data == nil && error == nil {
                HStack {
                    Spacer()
                    ProgressView()
                    Spacer()
                }
                .padding(.vertical, 20)
            }
        } header: {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text("My words")
                if let counts { Text("\(counts.total)").foregroundStyle(Theme.ink400) }
            }
        }
    }

    @ViewBuilder
    private var wordsSection: some View {
        if data != nil {
            Section {
                if items.isEmpty {
                    Text(debouncedQuery.isEmpty
                        ? (status == nil ? "No words yet. Add one above, or finish a lesson." : "No words here yet.")
                        : "No words match that search.")
                        .font(.subheadline)
                        .foregroundStyle(Theme.ink600)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 16)
                } else {
                    ForEach(items) { row($0) }
                }
                if hasMore {
                    Button {
                        Task { await loadMore() }
                    } label: {
                        HStack(spacing: 8) {
                            Spacer()
                            if loadingMore { ProgressView() }
                            Text("Show more").font(.subheadline.weight(.bold))
                            Spacer()
                        }
                    }
                    .disabled(loadingMore)
                }
            } header: {
                Text(debouncedQuery.isEmpty ? (status.map { "\($0.label) words" } ?? "Recently added") : "Matches for “\(debouncedQuery)”")
            }
        }
    }

    private func filterTile(_ key: WordKnowledgeStatus, count: Int) -> some View {
        let colors = ReviewPalette.status(key)
        let selected = status == key
        return Button {
            ReviewHaptics.tap()
            withAnimation(.easeInOut(duration: 0.2)) { status = selected ? nil : key }
        } label: {
            VStack(spacing: 2) {
                Text(key.label).font(.caption2.weight(.bold)).textCase(.uppercase)
                Text("\(count)").font(.title3.weight(.heavy).monospacedDigit())
            }
            .foregroundStyle(colors.foreground)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 10)
            .background(colors.background, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(selected ? Theme.ink900.opacity(0.7) : .clear, lineWidth: 2))
            .opacity(status != nil && !selected ? 0.6 : 1)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("\(key.label): \(count)")
        .accessibilityHint(key.hint)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }

    private func row(_ item: VocabularyListItem) -> some View {
        let colors = ReviewPalette.status(item.knowledge)
        let due = item.inDeck ? ReviewFormat.dueIn(item.nextReview) : nil
        return HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(item.word)
                        .font(.body.weight(.bold))
                        .foregroundStyle(Theme.ink950)
                        .environment(\.layoutDirection, language.reviewLayoutDirection)
                    if let reading = item.romanization, !reading.isEmpty {
                        Text(reading).font(.footnote).foregroundStyle(Theme.ink400)
                    }
                }
                Text(item.translation).font(.subheadline).foregroundStyle(Theme.ink600).lineLimit(1)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 3) {
                ReviewPill(text: item.knowledge.label, background: colors.background, foreground: colors.foreground)
                if let due {
                    Text(due == "now" ? "review due now" : "review \(due)").font(.caption2).foregroundStyle(Theme.ink400)
                } else if !item.inDeck {
                    Text("met in sentences").font(.caption2).foregroundStyle(Theme.ink400)
                }
            }
            if deletingId == item.id {
                ProgressView()
            } else {
                ReviewSpeakerButton(text: item.word, language: language.code, romanization: item.romanization, size: 34)
            }
        }
        .padding(.vertical, 2)
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                pendingDelete = item
            } label: {
                Label("Remove", systemImage: "trash")
            }
        }
        .contextMenu {
            Button(role: .destructive) {
                pendingDelete = item
            } label: {
                Label("Remove from my words", systemImage: "trash")
            }
        }
    }

    // MARK: Loading

    private func load() async {
        do {
            let next = try await ReviewAPI.vocabulary(language: language.code, query: debouncedQuery, status: status)
            data = next
            extra = []
            hasMore = next.hasMore
            error = nil
        } catch is CancellationError {
            return
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func loadMore() async {
        guard data != nil else { return }
        loadingMore = true
        defer { loadingMore = false }
        do {
            let next = try await ReviewAPI.vocabulary(language: language.code, query: debouncedQuery, status: status, offset: items.count)
            let known = Set(items.map(\.id))
            extra += next.items.filter { !known.contains($0.id) }
            hasMore = next.hasMore
        } catch is CancellationError {
            return
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func delete(_ item: VocabularyListItem) async {
        deletingId = item.id
        defer { deletingId = nil }
        do {
            try await ReviewAPI.deleteWord(id: item.id)
            flash = "Word removed."
            changed()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func changed() {
        onDeckChanged()
        Task { await load() }
    }
}

/// Adding a word by hand (src/components/review/add-word-form.tsx).
struct ReviewAddWordForm: View {
    let language: Language
    let onAdded: (String, Bool) -> Void

    @State private var word = ""
    @State private var translation = ""
    @State private var romanization = ""
    @State private var saving = false
    @State private var error: String?
    @FocusState private var focus: Field?

    private enum Field { case word, translation, romanization }

    var body: some View {
        TextField("Word in \(language.nativeName)", text: $word)
            .focused($focus, equals: .word)
            .submitLabel(.next)
            .onSubmit { focus = .translation }
            .textInputAutocapitalization(.never)
            .environment(\.layoutDirection, language.reviewLayoutDirection)
            .onChange(of: word) { _, value in if value.count > 80 { word = String(value.prefix(80)) } }
        TextField("Meaning in English, e.g. house", text: $translation)
            .focused($focus, equals: .translation)
            .submitLabel(language.needsRomanization ? .next : .done)
            .onSubmit { language.needsRomanization ? (focus = .romanization) : submit() }
            .onChange(of: translation) { _, value in if value.count > 160 { translation = String(value.prefix(160)) } }
        if language.needsRomanization {
            TextField("\(language.romanizationName ?? "Reading") (optional)", text: $romanization)
                .focused($focus, equals: .romanization)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.done)
                .onSubmit(submit)
                .onChange(of: romanization) { _, value in if value.count > 120 { romanization = String(value.prefix(120)) } }
        }
        if let error {
            Text(error).font(.footnote).foregroundStyle(Theme.danger)
        }
        Button(action: submit) {
            HStack(spacing: 8) {
                Spacer()
                if saving { ProgressView() } else { Image(systemName: "plus") }
                Text("Add to my deck").font(.body.weight(.bold))
                Spacer()
            }
        }
        .disabled(saving)
        .onAppear { focus = .word }
    }

    private func submit() {
        let cleanWord = word.trimmingCharacters(in: .whitespacesAndNewlines)
        let cleanTranslation = translation.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanWord.isEmpty, !cleanTranslation.isEmpty else {
            error = cleanWord.isEmpty ? "Enter the word first." : "Add what it means in English."
            return
        }
        let reading = romanization.trimmingCharacters(in: .whitespacesAndNewlines)
        saving = true
        error = nil
        Task {
            defer { saving = false }
            do {
                let result = try await ReviewAPI.addWord(
                    language: language.code,
                    word: cleanWord,
                    translation: cleanTranslation,
                    romanization: language.needsRomanization && !reading.isEmpty ? reading : nil
                )
                ReviewHaptics.success()
                onAdded(result.item.word, result.created)
                word = ""
                translation = ""
                romanization = ""
                focus = .word
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
