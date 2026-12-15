import AVFoundation
import Foundation
import Observation

/// Plays Flucent's generated native-speaker clips (GET /api/speech). Falls back to the device voice
/// when a clip can't be generated. One clip at a time; clips are cached in memory for the session.
///
///     SpeechPlayer.shared.play("Guten Morgen", language: "de")
///     SpeechPlayer.shared.play("你好", language: "zh", romanization: "nǐ hǎo", slow: true)
@MainActor
@Observable
final class SpeechPlayer: NSObject {
    static let shared = SpeechPlayer()

    /// The text currently playing (or loading), for "speaking" indicators.
    private(set) var currentText: String?
    private(set) var isLoading = false

    private var player: AVAudioPlayer?
    private let synthesizer = AVSpeechSynthesizer()
    private var cache: [String: Data] = [:]
    private var playTask: Task<Void, Never>?

    private override init() {
        super.init()
        synthesizer.delegate = self
    }

    func isPlaying(_ text: String) -> Bool { currentText == text }

    func play(_ text: String, language: String, romanization: String? = nil, voice: String? = nil, slow: Bool = false) {
        stop()
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        currentText = text
        isLoading = true
        playTask = Task { [weak self] in
            guard let self else { return }
            do {
                let data = try await self.clip(trimmed, language: language, romanization: romanization, voice: voice)
                guard !Task.isCancelled, self.currentText == text else { return }
                self.isLoading = false
                if let data {
                    try self.playData(data, slow: slow)
                } else {
                    self.speakOnDevice(trimmed, language: language, slow: slow)
                }
            } catch is CancellationError {
                return
            } catch {
                guard !Task.isCancelled, self.currentText == text else { return }
                self.isLoading = false
                self.speakOnDevice(trimmed, language: language, slow: slow)
            }
        }
    }

    /// Fetches a clip into the cache without playing it (call for upcoming items).
    func prefetch(_ text: String, language: String, romanization: String? = nil) {
        let key = cacheKey(text, language, romanization, nil)
        guard cache[key] == nil else { return }
        Task { _ = try? await clip(text, language: language, romanization: romanization, voice: nil, prefetchOnly: true) }
    }

    func stop() {
        playTask?.cancel()
        playTask = nil
        player?.stop()
        player = nil
        if synthesizer.isSpeaking { synthesizer.stopSpeaking(at: .immediate) }
        currentText = nil
        isLoading = false
    }

    // MARK: - Private

    private func cacheKey(_ text: String, _ language: String, _ romanization: String?, _ voice: String?) -> String {
        [language, text, romanization ?? "", voice ?? ""].joined(separator: "\u{1F}")
    }

    private func clip(_ text: String, language: String, romanization: String?, voice: String?, prefetchOnly: Bool = false) async throws -> Data? {
        let key = cacheKey(text, language, romanization, voice)
        if let cached = cache[key] { return cached }
        var query: [String: String?] = ["l": language, "t": text, "v": "1"]
        if let romanization, !romanization.isEmpty { query["r"] = romanization }
        if let voice { query["vo"] = voice }
        let data = try await APIClient.shared.data(
            "/api/speech",
            query: query,
            headers: prefetchOnly ? ["x-clip-prefetch": "1"] : [:]
        )
        if let data, !data.isEmpty { cache[key] = data }
        return data
    }

    private func playData(_ data: Data, slow: Bool) throws {
        try Self.activateSession()
        let player = try AVAudioPlayer(data: data)
        player.delegate = self
        player.enableRate = true
        player.rate = slow ? 0.7 : 1.0
        player.prepareToPlay()
        player.play()
        self.player = player
    }

    private func speakOnDevice(_ text: String, language: String, slow: Bool) {
        try? Self.activateSession()
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: Language.find(language)?.speechLocale ?? language)
        utterance.rate = slow ? AVSpeechUtteranceDefaultSpeechRate * 0.7 : AVSpeechUtteranceDefaultSpeechRate
        synthesizer.speak(utterance)
    }

    static func activateSession() throws {
        let session = AVAudioSession.sharedInstance()
        // Plays even with the silent switch on (it's a language app); mixes politely with other audio.
        try session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
        try session.setActive(true)
    }
}

extension SpeechPlayer: AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in
            if self.player === player {
                self.currentText = nil
                self.player = nil
            }
        }
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.currentText = nil }
    }
}
