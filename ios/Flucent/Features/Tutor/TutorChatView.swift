import Combine
import SwiftUI
import UIKit

/// The conversation: message list (learner right, tutor left, corrections under the learner's message)
/// with the composer pinned above the keyboard.
struct TutorChatView: View {
    @Bindable var model: TutorChatModel
    let showTranslation: Bool
    let showRomanization: Bool
    let slowAudio: Bool

    @FocusState private var inputFocused: Bool
    private static let bottomId = "tutor-bottom"

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(model.messages) { message in
                        row(message)
                            .id(message.id)
                    }
                    if model.sending {
                        TutorTypingIndicator(slow: model.slowReply)
                            .transition(.opacity)
                    }
                    Color.clear.frame(height: 1).id(Self.bottomId)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 16)
                .animation(.easeOut(duration: 0.25), value: model.messages.count)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onChange(of: model.messages.count) { _, _ in scrollToBottom(proxy) }
            .onChange(of: model.sending) { _, _ in scrollToBottom(proxy) }
            .onChange(of: model.slowReply) { _, _ in scrollToBottom(proxy) }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { _ in
                scrollToBottom(proxy)
            }
            .onAppear { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if model.unavailable {
                TutorUnavailableView(compact: true)
                    .padding(12)
                    .background(.bar)
            } else {
                TutorComposerView(model: model, inputFocused: $inputFocused)
            }
        }
    }

    @ViewBuilder
    private func row(_ message: TutorMessage) -> some View {
        if message.isLearner {
            TutorLearnerBubble(text: message.content, pending: message.id == TutorChatModel.pendingId)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                if let payload = message.payload, !payload.corrections.isEmpty || payload.praise != nil {
                    TutorFeedbackCard(corrections: payload.corrections, praise: payload.praise, language: model.language)
                }
                TutorBubble(
                    message: message,
                    language: model.language,
                    showTranslation: showTranslation,
                    showRomanization: showRomanization,
                    slowAudio: slowAudio,
                    saveState: { model.saveState(for: $0) },
                    onSave: { item in Task { await model.save(item, from: message) } }
                )
            }
        }
    }

    private func scrollToBottom(_ proxy: ScrollViewProxy) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(60))
            withAnimation(.easeOut(duration: 0.25)) { proxy.scrollTo(Self.bottomId, anchor: .bottom) }
        }
    }
}
