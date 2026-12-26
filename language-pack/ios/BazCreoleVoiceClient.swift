import AVFoundation
import Foundation

/// Cloud-first Haitian Creole (ht-HT) Voice Client for iOS / macOS.
///
/// - STT: Posts 16 kHz mono WAV to `/api/chat/audio` (Groq whisper-large-v3)
/// - TTS: Plays server-generated WAV when available, otherwise falls back
///        to AVSpeechSynthesizer (ht-HT -> fr-HT -> fr-CA -> fr-FR -> default).
public final class BazCreoleVoiceClient: NSObject {
    public let apiBaseURL: URL
    private let synthesizer = AVSpeechSynthesizer()
    private var audioPlayer: AVAudioPlayer?

    public init(apiBaseURL: URL = URL(string: "https://kreyol-hybrid-ai.fjtrealestate.workers.dev")!) {
        self.apiBaseURL = apiBaseURL
        super.init()
    }

    private func pickVoice() -> AVSpeechSynthesisVoice? {
        let preferred = ["ht-HT", "ht", "fr-HT", "fr-CA", "fr-FR"]
        for tag in preferred {
            if let voice = AVSpeechSynthesisVoice(language: tag) {
                return voice
            }
        }
        return AVSpeechSynthesisVoice.speechVoices().first
    }

    public func sendAudioTurn(wavURL: URL) async throws -> [String: Any] {
        let boundary = "----BazCreole\(UUID().uuidString)"
        var request = URLRequest(url: apiBaseURL.appendingPathComponent("api/chat/audio"))
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

        var body = Data()
        let audioData = try Data(contentsOf: wavURL)
        body.append("--\(boundary)\r\n".data(using: .utf8)!)
        body.append("Content-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\n".data(using: .utf8)!)
        body.append("Content-Type: audio/wav\r\n\r\n".data(using: .utf8)!)
        body.append(audioData)
        body.append("\r\n--\(boundary)\r\n".data(using: .utf8)!)
        body.append("Content-Disposition: form-data; name=\"mode\"\r\n\r\ncloud_first\r\n".data(using: .utf8)!)
        body.append("--\(boundary)--\r\n".data(using: .utf8)!)
        request.httpBody = body

        let (data, _) = try await URLSession.shared.data(for: request)
        return (try JSONSerialization.jsonObject(with: data) as? [String: Any]) ?? [:]
    }

    public func speak(_ text: String) async {
        let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleaned.isEmpty else { return }

        // Try cloud/server MMS-TTS WAV first
        var request = URLRequest(url: apiBaseURL.appendingPathComponent("api/tts"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try? JSONSerialization.data(withJSONObject: [
            "text": cleaned,
            "include_audio_base64": true,
        ])

        if let (data, resp) = try? await URLSession.shared.data(for: request),
           let http = resp as? HTTPURLResponse, http.statusCode == 200,
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let b64 = json["audio_base64"] as? String,
           let wavData = Data(base64Encoded: b64) {
            await MainActor.run {
                self.audioPlayer = try? AVAudioPlayer(data: wavData)
                self.audioPlayer?.volume = 1.0
                self.audioPlayer?.play()
            }
            return
        }

        // Native iOS fallback
        await MainActor.run {
            let utterance = AVSpeechUtterance(string: cleaned)
            utterance.voice = self.pickVoice()
            utterance.rate = 0.48
            utterance.volume = 1.0
            self.synthesizer.stopSpeaking(at: .immediate)
            self.synthesizer.speak(utterance)
        }
    }

    public func stop() {
        audioPlayer?.stop()
        synthesizer.stopSpeaking(at: .immediate)
    }
}
