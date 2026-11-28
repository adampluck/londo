import SwiftUI

/// About, privacy and contact, opened from the Saved tab. App Review wants
/// the privacy policy and a way to reach us inside the app, not only on the
/// store listing.
struct AboutView: View {
    @Environment(\.dismiss) private var dismiss

    static let contactEmail = "hello@psyconnect.london"
    private static let site = URL(string: "https://psyconnect.london/")!
    private static let privacy = URL(string: "https://psyconnect.london/privacy/")!
    private static let support = URL(string: "https://psyconnect.london/app/")!

    private var version: String {
        let info = Bundle.main.infoDictionary
        let v = info?["CFBundleShortVersionString"] as? String ?? "?"
        let b = info?["CFBundleVersion"] as? String ?? "?"
        return "\(v) (\(b))"
    }

    private func mail(_ subject: String) -> URL {
        var c = URLComponents()
        c.scheme = "mailto"
        c.path = Self.contactEmail
        c.queryItems = [.init(name: "subject", value: subject)]
        return c.url!
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("PsyConnect gathers in-person consciousness, ceremony, breathwork, dance and connection events across London in one place. It's free, with no accounts and no ads.")
                    Text("Listings come from organisers' own pages and ticketing platforms, checked several times a day. Tickets are bought from the organiser; nothing is sold here, and nothing is sponsored.")
                }
                .foregroundStyle(Color.ink)

                Section("Your data") {
                    Text("Saved events, follows and reminders stay on this iPhone. The app has no analytics and doesn't track you.")
                        .foregroundStyle(Color.ink)
                    Link(destination: Self.privacy) {
                        Label("Privacy policy", systemImage: "hand.raised")
                    }
                }

                Section("Get in touch") {
                    Link(destination: mail("PsyConnect app")) {
                        Label(Self.contactEmail, systemImage: "envelope")
                    }
                    Link(destination: mail("Problem with a listing")) {
                        Label("Report a problem with a listing", systemImage: "exclamationmark.bubble")
                    }
                    Link(destination: Self.support) {
                        Label("Help and support", systemImage: "questionmark.circle")
                    }
                    Link(destination: Self.site) {
                        Label("psyconnect.london", systemImage: "globe")
                    }
                }

                Section {
                    LabeledContent("Version", value: version)
                }
            }
            .tint(.brand)
            .scrollContentBackground(.hidden)
            .background(Color.background)
            .navigationTitle("About PsyConnect")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
    }
}
