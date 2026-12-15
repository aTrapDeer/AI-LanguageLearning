import Foundation

/// The languages Flucent teaches. Mirrors src/lib/language-config.ts on the web.
struct Language: Identifiable, Hashable {
    let code: String
    let name: String
    let nativeName: String
    let flag: String
    /// BCP-47 locale for on-device speech fallback.
    let speechLocale: String
    let rtl: Bool
    let needsRomanization: Bool
    let romanizationName: String?

    var id: String { code }

    static let all: [Language] = [
        Language(code: "de", name: "German", nativeName: "Deutsch", flag: "🇩🇪", speechLocale: "de-DE", rtl: false, needsRomanization: false, romanizationName: nil),
        Language(code: "pt-BR", name: "Portuguese (Brazilian)", nativeName: "Português (Brasil)", flag: "🇧🇷", speechLocale: "pt-BR", rtl: false, needsRomanization: false, romanizationName: nil),
        Language(code: "zh", name: "Chinese", nativeName: "中文", flag: "🇨🇳", speechLocale: "zh-CN", rtl: false, needsRomanization: true, romanizationName: "Pinyin"),
        Language(code: "no", name: "Norwegian", nativeName: "Norsk", flag: "🇳🇴", speechLocale: "nb-NO", rtl: false, needsRomanization: false, romanizationName: nil),
        Language(code: "ko", name: "Korean", nativeName: "한국어", flag: "🇰🇷", speechLocale: "ko-KR", rtl: false, needsRomanization: true, romanizationName: "Revised Romanization"),
        Language(code: "ar", name: "Arabic", nativeName: "العربية", flag: "🇸🇦", speechLocale: "ar-SA", rtl: true, needsRomanization: true, romanizationName: "Arabic transliteration"),
    ]

    static func find(_ code: String?) -> Language? {
        guard let code else { return nil }
        return all.first { $0.code == code }
    }
}

/// Onboarding self-assessment. Mirrors ONBOARDING_PROFICIENCY_OPTIONS in src/lib/levels.ts.
struct ProficiencyOption: Identifiable, Hashable {
    let choice: String
    let level: Int
    let label: String
    let description: String

    var id: String { choice }

    static let all: [ProficiencyOption] = [
        ProficiencyOption(choice: "1", level: 1, label: "Just starting", description: "Know little to nothing"),
        ProficiencyOption(choice: "2", level: 3, label: "Beginner", description: "Understand some basics"),
        ProficiencyOption(choice: "3", level: 5, label: "Intermediate", description: "Can hold basic conversations"),
        ProficiencyOption(choice: "4", level: 7, label: "Advanced", description: "Comfortable but not yet fluent"),
        ProficiencyOption(choice: "5", level: 9, label: "Fluent", description: "Can handle complex conversations"),
    ]
}
