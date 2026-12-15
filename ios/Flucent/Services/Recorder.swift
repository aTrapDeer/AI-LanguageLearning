import AVFoundation
import Foundation
import Observation

/// A finished microphone recording: AAC in an .m4a container, ready for /api/transcribe.
struct Recording {
    let data: Data
    let duration: TimeInterval
    let fileName = "speech.m4a"
    /// /api/transcribe maps this to the .m4a extension (src/app/api/transcribe/route.ts).
    let mimeType = "audio/mp4"
}

enum RecorderError: LocalizedError {
    case permissionDenied
    case unavailable

    var errorDescription: String? {
        switch self {
        case .permissionDenied:
            return "Microphone access is off. Turn it on in Settings › Flucent › Microphone, then try again."
        case .unavailable:
            return "Couldn't start the microphone. If another app is using it, close it there and try again."
        }
    }
}

/// Records speech from the microphone (push-to-talk). Switches the audio session to play-and-record
/// while recording and back to playback afterwards; stops any clip SpeechPlayer is playing first.
///
///     try await recorder.start()
///     …
///     if let clip = recorder.stop() { upload(clip.data) }
@MainActor
@Observable
final class Recorder: NSObject {
    enum State: Equatable {
        case idle
        case recording
    }

    private(set) var state: State = .idle
    /// Input level 0…1 while recording, for a live meter.
    private(set) var level: Float = 0
    /// Seconds recorded so far.
    private(set) var elapsed: TimeInterval = 0

    /// Recording stops on its own after this long.
    @ObservationIgnored var maxDuration: TimeInterval = 60
    /// Called when recording stops by itself (time limit, interruption) with what was captured.
    @ObservationIgnored var onAutoStop: ((Recording?) -> Void)?

    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var isStarting = false
    @ObservationIgnored private var fileURL: URL?
    @ObservationIgnored private var meterTask: Task<Void, Never>?
    @ObservationIgnored private var interruptionObserver: NSObjectProtocol?

    var isRecording: Bool { state == .recording }

    /// Whether the app may use the microphone, asking the first time.
    static func requestPermission() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted: return true
        case .denied: return false
        default: return await AVAudioApplication.requestRecordPermission()
        }
    }

    func start() async throws {
        guard state == .idle, !isStarting else { return }
        isStarting = true
        defer { isStarting = false }
        guard await Self.requestPermission() else { throw RecorderError.permissionDenied }
        guard state == .idle else { return }

        SpeechPlayer.shared.stop()
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
        } catch {
            restorePlaybackSession()
            throw RecorderError.unavailable
        }

        let url = FileManager.default.temporaryDirectory.appendingPathComponent("flucent-speech-\(UUID().uuidString).m4a")
        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 44_100,
            AVNumberOfChannelsKey: 1,
            AVEncoderBitRateKey: 64_000,
            AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
        ]
        do {
            let recorder = try AVAudioRecorder(url: url, settings: settings)
            recorder.delegate = self
            recorder.isMeteringEnabled = true
            guard recorder.prepareToRecord(), recorder.record(forDuration: maxDuration) else {
                throw RecorderError.unavailable
            }
            self.recorder = recorder
            fileURL = url
        } catch {
            try? FileManager.default.removeItem(at: url)
            restorePlaybackSession()
            throw RecorderError.unavailable
        }

        state = .recording
        elapsed = 0
        level = 0
        observeInterruptions()
        startMetering()
    }

    /// Stops and returns the recording (nil when nothing usable was captured).
    @discardableResult
    func stop() -> Recording? {
        guard state == .recording, let recorder else { return nil }
        let duration = recorder.currentTime
        recorder.stop()
        return finish(duration: duration)
    }

    /// Stops and throws the recording away.
    func cancel() {
        guard state == .recording else { return }
        recorder?.stop()
        _ = finish(duration: 0, keep: false)
    }

    // MARK: - Private

    private func finish(duration: TimeInterval, keep: Bool = true) -> Recording? {
        meterTask?.cancel()
        meterTask = nil
        if let interruptionObserver {
            NotificationCenter.default.removeObserver(interruptionObserver)
            self.interruptionObserver = nil
        }
        recorder?.delegate = nil
        recorder = nil
        state = .idle
        level = 0
        restorePlaybackSession()

        guard let url = fileURL else { return nil }
        fileURL = nil
        defer { try? FileManager.default.removeItem(at: url) }
        // Under a third of a second is a mis-tap, not speech.
        guard keep, duration >= 0.3, let data = try? Data(contentsOf: url), !data.isEmpty else { return nil }
        return Recording(data: data, duration: duration)
    }

    private func restorePlaybackSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
    }

    private func startMetering() {
        meterTask?.cancel()
        meterTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self, let recorder = self.recorder else { return }
                recorder.updateMeters()
                let power = recorder.averagePower(forChannel: 0) // -160…0 dB
                let normalized = max(0, min(1, (power + 50) / 50))
                self.level = self.level * 0.4 + normalized * 0.6
                self.elapsed = recorder.currentTime
                try? await Task.sleep(for: .milliseconds(60))
            }
        }
    }

    private func observeInterruptions() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance(),
            queue: .main
        ) { [weak self] notification in
            let raw = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard raw.flatMap(AVAudioSession.InterruptionType.init) == .began else { return }
            MainActor.assumeIsolated {
                guard let self, self.state == .recording else { return }
                let clip = self.stop()
                self.onAutoStop?(clip)
            }
        }
    }

    /// The time limit was reached (record(forDuration:) stopped by itself).
    private func didFinishOnItsOwn(_ recorder: AVAudioRecorder) {
        guard state == .recording, recorder === self.recorder else { return }
        let clip = finish(duration: maxDuration)
        onAutoStop?(clip)
    }
}

extension Recorder: AVAudioRecorderDelegate {
    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        Task { @MainActor in self.didFinishOnItsOwn(recorder) }
    }

    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        Task { @MainActor in
            guard recorder === self.recorder else { return }
            self.cancel()
            self.onAutoStop?(nil)
        }
    }
}
