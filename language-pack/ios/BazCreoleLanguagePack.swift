import AVFoundation
import Foundation

/// Shared App Group container helper + iOS 16+ / macOS 13+ system voice extension guidance.
///
/// To expose BAZ Kreyòl (`ht-HT`) inside Apple Settings → Accessibility → Spoken Content
/// (available to ALL apps on iOS/iPadOS/macOS), add an App Extension target conforming to
/// `AVSpeechSynthesisProviderAudioUnit` backed by `BazCreoleLanguagePack.shared`.
public final class BazCreoleLanguagePack {
    public static let shared = BazCreoleLanguagePack()
    public static let appGroupIdentifier = "group.com.baz.creole.ht"
    public static let localeIdentifier = "ht-HT"

    /// Default strategy for external system apps: local-first, then cloud.
    public let systemStrategy = "local_first_then_cloud"

    /// BAZ chatbot strategy: cloud-first using this language pack.
    public let bazChatbotStrategy = "cloud_first_then_local"

    public var sharedContainerURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroupIdentifier)
    }

    public func systemVoices() -> [AVSpeechSynthesisProviderVoice] {
        return [
            AVSpeechSynthesisProviderVoice(
                name: "BAZ Kreyòl",
                identifier: "com.baz.creole.voice.ht-HT",
                primaryLanguages: ["ht-HT", "ht"],
                supportedLanguages: ["ht-HT", "ht"]
            )
        ]
    }
}
