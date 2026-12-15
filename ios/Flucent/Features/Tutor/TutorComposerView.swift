import SwiftUI
import UIKit

/// Bottom bar of the chat (composer.tsx + suggestion-chips.tsx): suggested replies, any error, the text
/// field, and send / mic. Tap the mic to start and again to stop, or hold it while you talk.
struct TutorComposerView: View {
    @Bindable var model: TutorChatModel
    var inputFocused: FocusState<Bool>.Binding

    private var language: Language { model.language }
    private var recorder: Recorder { model.recorder }

    var body: some View {
        VStack(spacing: 8) {
            if !recorder.isRecording && !model.suggestions.isEmpty {
                suggestionChips
            }
            if let issue = model.issue {
                issueBanner(issue)
            }
            HStack(alignment: .bottom, spacing: 8) {
                if recorder.isRecording {
                    recordingField
                    Button {
                        model.cancelRecording()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(Theme.ink600)
                            .frame(width: 44, height: 44)
                            .background(Theme.ink50, in: Circle())
                    }
                    .accessibilityLabel("Cancel recording")
                } else {
                    textField
                }

                if model.canSend {
                    Button {
                        Task { await model.send() }
                    } label: {
                        Image(systemName: "arrow.up")
                            .font(.system(size: 20, weight: .heavy))
                            .foregroundStyle(Theme.ink950)
                            .frame(width: 44, height: 44)
                            .background(LinearGradient(colors: [Theme.ember300, Theme.ember500], startPoint: .topLeading, endPoint: .bottomTrailing), in: Circle())
                    }
                    .accessibilityLabel("Send")
                    .transition(.scale.combined(with: .opacity))
                } else {
                    TutorMicButton(
                        isRecording: recorder.isRecording,
                        busy: model.transcribing || model.sending,
                        level: recorder.level,
                        onStart: {
                            inputFocused.wrappedValue = false
                            Task { await model.startRecording() }
                        },
                        onStop: { model.stopRecording() }
                    )
                    .transition(.scale.combined(with: .opacity))
                }
            }
            .animation(.spring(response: 0.3, dampingFraction: 0.8), value: model.canSend)
        }
        .padding(.horizontal, 12)
        .padding(.top, 8)
        .padding(.bottom, 8)
        .background(.bar)
        .overlay(alignment: .top) { Divider() }
    }

    // MARK: Pieces

    private var textField: some View {
        TextField(
            model.transcribing ? "Transcribing…" : "Write in \(language.name)…",
            text: Binding(
                get: { model.draft },
                set: { value in
                    // Only the learner's own edits come through here, so an error clears as they type.
                    model.draft = String(value.prefix(TutorText.maxMessageLength))
                    if model.issue != nil { model.clearIssue() }
                }
            ),
            axis: .vertical
        )
        .lineLimit(1...5)
        .focused(inputFocused)
        .disabled(model.transcribing)
        .font(.system(size: 16))
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(inputFocused.wrappedValue ? Theme.ink300 : Theme.ink100, lineWidth: 1.5))
        .overlay(alignment: .trailing) {
            if model.transcribing {
                ProgressView().padding(.trailing, 14)
            }
        }
        .accessibilityLabel("Your message")
    }

    private var recordingField: some View {
        HStack(spacing: 10) {
            Circle().fill(Theme.danger).frame(width: 10, height: 10)
                .opacity(Int(recorder.elapsed * 2) % 2 == 0 ? 1 : 0.35)
            Text("Listening…").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink900)
            TutorLevelMeter(level: recorder.level)
                .frame(maxWidth: .infinity)
            Text(Self.clock(recorder.elapsed))
                .font(.subheadline.monospacedDigit())
                .foregroundStyle(Theme.ink600)
        }
        .padding(.horizontal, 14)
        .frame(height: 44)
        .background(Color.white, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).stroke(Theme.danger.opacity(0.4), lineWidth: 1.5))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Recording, \(Int(recorder.elapsed)) seconds")
    }

    private var suggestionChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(model.suggestions, id: \.text) { suggestion in
                    Button {
                        model.draft = suggestion.text
                        inputFocused.wrappedValue = true
                    } label: {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(suggestion.text)
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(Theme.ink900)
                                .lineLimit(1)
                                .environment(\.layoutDirection, language.rtl ? .rightToLeft : .leftToRight)
                            Text([suggestion.romanization, suggestion.translation].compactMap { $0 }.joined(separator: " · "))
                                .font(.caption2)
                                .foregroundStyle(Theme.ink600)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: 260, alignment: .leading)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 7)
                        .background(Color.white, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Theme.ink100, lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("\(suggestion.text), \(suggestion.translation)")
                    .accessibilityHint("Puts this in your message")
                }
            }
            .padding(.horizontal, 2)
        }
        .scrollClipDisabled()
    }

    private func issueBanner(_ issue: TutorIssue) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "exclamationmark.circle.fill").foregroundStyle(Theme.danger)
            Text(issue.message).font(.footnote).foregroundStyle(Theme.ink900).frame(maxWidth: .infinity, alignment: .leading)
            if issue.canRetry {
                Button {
                    Task { await model.send() }
                } label: {
                    Label("Retry", systemImage: "arrow.clockwise").font(.footnote.weight(.semibold))
                }
                .disabled(!model.canSend)
            } else if issue.needsSettings {
                Button("Settings") {
                    if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
                }
                .font(.footnote.weight(.semibold))
            } else {
                Button {
                    model.clearIssue()
                } label: {
                    Image(systemName: "xmark").font(.caption.weight(.bold)).foregroundStyle(Theme.ink400)
                }
                .accessibilityLabel("Dismiss")
            }
        }
        .padding(10)
        .background(Theme.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }

    private static func clock(_ seconds: TimeInterval) -> String {
        let whole = max(0, Int(seconds))
        return String(format: "%d:%02d", whole / 60, whole % 60)
    }
}

/// The mic: tap to start and tap again to stop, or press and hold to talk and let go to finish.
struct TutorMicButton: View {
    let isRecording: Bool
    let busy: Bool
    let level: Float
    let onStart: () -> Void
    let onStop: () -> Void

    @GestureState private var pressing = false
    @State private var pressStartedAt: Date?
    @State private var startedByThisPress = false

    /// A press longer than this is "hold to talk": letting go stops the recording.
    private static let holdThreshold: TimeInterval = 0.5

    var body: some View {
        ZStack {
            if isRecording {
                Circle()
                    .fill(Theme.danger.opacity(0.25))
                    .scaleEffect(1 + CGFloat(level) * 0.6)
                    .animation(.easeOut(duration: 0.1), value: level)
            }
            Circle().fill(isRecording ? Theme.danger : Theme.ink900)
            if busy {
                ProgressView().tint(.white)
            } else {
                Image(systemName: isRecording ? "stop.fill" : "mic.fill")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(.white)
            }
        }
        .frame(width: 44, height: 44)
        .scaleEffect(pressing ? 0.92 : 1)
        .animation(.easeOut(duration: 0.12), value: pressing)
        .opacity(busy ? 0.6 : 1)
        .contentShape(Circle())
        .gesture(
            DragGesture(minimumDistance: 0)
                .updating($pressing) { _, state, _ in state = true },
            including: busy ? .none : .all
        )
        .onChange(of: pressing) { _, isPressing in
            isPressing ? pressBegan() : pressEnded()
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: isRecording)
        .accessibilityElement()
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel(isRecording ? "Stop recording" : "Speak your message")
        .accessibilityHint(isRecording ? "" : "Tap to start recording, or hold while you talk")
        .accessibilityAction {
            guard !busy else { return }
            isRecording ? onStop() : onStart()
        }
    }

    private func pressBegan() {
        pressStartedAt = Date()
        startedByThisPress = !isRecording
        if startedByThisPress { onStart() }
    }

    private func pressEnded() {
        let held = Date().timeIntervalSince(pressStartedAt ?? Date())
        pressStartedAt = nil
        if startedByThisPress {
            // A quick tap keeps recording until the next tap; a hold stops on release.
            if held >= Self.holdThreshold { onStop() }
        } else {
            onStop()
        }
    }
}

/// A small live input-level meter.
struct TutorLevelMeter: View {
    let level: Float
    @State private var history: [Float] = Array(repeating: 0, count: 18)

    var body: some View {
        HStack(alignment: .center, spacing: 2) {
            ForEach(Array(history.enumerated()), id: \.offset) { _, value in
                Capsule()
                    .fill(Theme.danger.opacity(0.75))
                    .frame(width: 3, height: 4 + CGFloat(value) * 20)
            }
        }
        .frame(height: 24)
        .onChange(of: level) { _, value in
            history.removeFirst()
            history.append(value)
        }
        .accessibilityHidden(true)
    }
}
