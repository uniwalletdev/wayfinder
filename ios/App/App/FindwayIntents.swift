import AppIntents
import Capacitor
import Foundation
import UIKit

// Siri and Shortcuts: "Hey Siri, Findway find a ward". The phrases Siri
// listens for, and the hospitals and places it knows by name, are generated
// into FindwaySiriPhrases.swift (scripts/siri-phrases.mjs). Info.plist's
// INAlternativeAppNames lets Siri take "Find Way" as Findway. Siri asks which
// place and which hospital, Findway's own server answers (the same one ChatGPT
// and Claude use, https://findway.ai/api/mcp), Siri says where it is, and the
// app opens step-by-step directions to it. Also offered in Spotlight and the
// Shortcuts app. iOS 16 and later; the app itself still runs on iOS 15.
// Written in the form of Apple's own App Intents samples (Swift 5 mode).

@available(iOS 16.0, *)
struct FindPlaceIntent: AppIntent {
    static var title: LocalizedStringResource = "Find a place in a hospital"
    static var description = IntentDescription(
        "Finds where a ward, clinic, department or facility is inside a hospital and opens step-by-step directions in Findway."
    )
    static var openAppWhenRun: Bool = true

    @Parameter(title: "Place", requestValueDialog: "Which ward, clinic or department?")
    var place: String

    @Parameter(title: "Hospital", requestValueDialog: "Which hospital?")
    var hospital: String

    static var parameterSummary: some ParameterSummary {
        Summary("Find \(\.$place) at \(\.$hospital)")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let answer = await FindwayServer.findPlace(hospital: hospital, place: place)
        if let link = answer.link {
            FindwayLinks.open(link)
        }
        return .result(dialog: IntentDialog(stringLiteral: answer.spoken))
    }
}

// "Findway, Great Ormond Street": the hospital is in the phrase (one of the
// mapped hospitals in FindwaySiriPhrases.swift), so Siri asks only for the place.
@available(iOS 16.0, *)
struct FindPlaceAtHospitalIntent: AppIntent {
    static var title: LocalizedStringResource = "Find a place at a hospital"
    static var description = IntentDescription("Finds a ward, clinic or department at a hospital Findway has mapped and opens directions to it.")
    static var openAppWhenRun: Bool = true

    @Parameter(title: "Hospital")
    var hospital: SiriHospital

    @Parameter(title: "Place", requestValueDialog: "Which ward, clinic or department?")
    var place: String

    static var parameterSummary: some ParameterSummary {
        Summary("Find \(\.$place) at \(\.$hospital)")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let answer = await FindwayServer.findPlace(hospital: hospital.query, place: place)
        if let link = answer.link {
            FindwayLinks.open(link)
        }
        return .result(dialog: IntentDialog(stringLiteral: answer.spoken))
    }
}

// "Findway, find the pharmacy": the place is in the phrase, Siri asks only for
// the hospital.
@available(iOS 16.0, *)
struct FindFacilityIntent: AppIntent {
    static var title: LocalizedStringResource = "Find a facility in a hospital"
    static var description = IntentDescription("Finds the pharmacy, emergency department, toilets, café or another facility in a hospital and opens directions to it.")
    static var openAppWhenRun: Bool = true

    @Parameter(title: "Place")
    var facility: SiriFacility

    @Parameter(title: "Hospital", requestValueDialog: "Which hospital?")
    var hospital: String

    static var parameterSummary: some ParameterSummary {
        Summary("Find the \(\.$facility) at \(\.$hospital)")
    }

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let answer = await FindwayServer.findPlace(hospital: hospital, place: facility.query)
        if let link = answer.link {
            FindwayLinks.open(link)
        }
        return .result(dialog: IntentDialog(stringLiteral: answer.spoken))
    }
}

// Opens a findway.ai/navigate link inside the app, the way a Universal Link
// would: Capacitor's App plugin passes it to the page (AppLinkListener), and
// holds it until the page is listening, so this works when Siri starts the app.
enum FindwayLinks {
    @MainActor
    static func open(_ url: URL) {
        _ = ApplicationDelegateProxy.shared.application(UIApplication.shared, open: url, options: [:])
    }
}

// One question to Findway's MCP server (JSON-RPC over HTTP, no sign-in).
enum FindwayServer {
    struct Answer {
        let spoken: String
        let link: URL?
    }

    static let endpoint = URL(string: "https://findway.ai/api/mcp")!

    static func findPlace(hospital: String, place: String) async -> Answer {
        let body: [String: Any] = [
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": ["name": "find_place", "arguments": ["hospital": hospital, "place": place]],
        ]
        var request = URLRequest(url: endpoint, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json, text/event-stream", forHTTPHeaderField: "Accept")
        request.setValue("Findway-iOS-Siri", forHTTPHeaderField: "User-Agent")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)

        guard
            let (data, _) = try? await URLSession.shared.data(for: request),
            let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let result = json["result"] as? [String: Any],
            let found = result["structuredContent"] as? [String: Any],
            let status = found["status"] as? String
        else {
            return Answer(spoken: NSLocalizedString("I couldn't reach Findway just now. Please follow the hospital's signs, or ask at reception.", comment: "Siri: no answer"), link: nil)
        }

        let hospitalInfo = found["hospital"] as? [String: Any]
        let hospitalName = hospitalInfo?["name"] as? String ?? hospital
        let hospitalLink = (hospitalInfo?["openInFindwayUrl"] as? String).flatMap(URL.init(string:))

        switch status {
        case "found":
            let first = (found["places"] as? [[String: Any]])?.first
            let name = first?["name"] as? String ?? place
            let link = (first?["directionsUrl"] as? String).flatMap(URL.init(string:))
            if let where_ = first?["where"] as? String, !where_.isEmpty {
                return Answer(spoken: String(format: NSLocalizedString("%1$@, %2$@: %3$@. Opening directions in Findway.", comment: "Siri: found"), name, hospitalName, where_), link: link)
            }
            return Answer(spoken: String(format: NSLocalizedString("Here are directions to %1$@ at %2$@.", comment: "Siri: found"), name, hospitalName), link: link)
        case "no_match":
            return Answer(
                spoken: String(format: NSLocalizedString("Findway's map of %1$@ has nothing called %2$@. I'll open the hospital so you can look.", comment: "Siri: no match"), hospitalName, place),
                link: hospitalLink
            )
        case "no_map":
            return Answer(
                spoken: String(format: NSLocalizedString("Findway doesn't have an inside map of %@ yet. I'll open directions to the hospital; once there, follow the signs or ask at reception.", comment: "Siri: no map"), hospitalName),
                link: hospitalLink
            )
        default:
            return Answer(spoken: String(format: NSLocalizedString("Findway couldn't find a hospital called %@.", comment: "Siri: no hospital"), hospital), link: nil)
        }
    }
}
