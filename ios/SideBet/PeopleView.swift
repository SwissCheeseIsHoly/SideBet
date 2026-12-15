import SwiftUI
import CoreImage.CIFilterBuiltins
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
#endif

// Both directions are independent. A pending note reserves credits for the
// sender but never changes either displayed balance until it is accepted.
private struct FriendBalance: Identifiable {
    let id: String
    var owe = 0
    var owed = 0
    var pending = 0

    var available: Int { min(100_000_000, max(0, owe - pending)) }

    static func rows(_ snapshot: Snapshot) -> [Self] {
        let me = snapshot.profile.id
        var rows: [String: Self] = [:]
        for friend in snapshot.friends {
            rows[friend.id] = Self(id: friend.id)
        }
        for debt in snapshot.obligations where debt.remaining > 0 {
            let cents = Int((debt.remaining * 100).rounded())
            if debt.debtor_id == me {
                rows[debt.creditor_id, default: Self(id: debt.creditor_id)].owe += cents
            } else if debt.creditor_id == me {
                rows[debt.debtor_id, default: Self(id: debt.debtor_id)].owed += cents
            }
        }
        for note in snapshot.settlements where note.status == "pending" && note.debtor_id == me {
            rows[note.creditor_id, default: Self(id: note.creditor_id)].pending += Int((note.amount * 100).rounded())
        }
        let names = Dictionary(snapshot.profiles.map { ($0.id, $0.display_name) }, uniquingKeysWith: { first, _ in first })
        return rows.values.sorted {
            let a = $0.owe + $0.owed, b = $1.owe + $1.owed
            if a != b { return a > b }
            return (names[$0.id] ?? $0.id).localizedCaseInsensitiveCompare(names[$1.id] ?? $1.id) == .orderedAscending
        }
    }
}

private func amountText(_ amount: Double) -> String {
    amount.formatted(.number.precision(.fractionLength(0...2)))
}

struct PeopleView: View {
    let snapshot: Snapshot
    @EnvironmentObject private var store: AppStore
    @State private var inviting = false
    @State private var paying: FriendBalance?

    private var incoming: [Settlement] {
        snapshot.settlements.filter { $0.status == "pending" && $0.creditor_id == snapshot.profile.id }
    }

    private var requests: [Friendship] {
        snapshot.friendships.filter { $0.status == "pending" }
    }

    var body: some View {
        let friends = FriendBalance.rows(snapshot)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 14) {
                if snapshot.suspended {
                    Text("Friend requests are paused. You can still settle existing credits.")
                        .foregroundStyle(.secondary)
                } else {
                    Button { inviting = true } label: {
                        Label("Add a friend", systemImage: "person.badge.plus")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                }
                if !incoming.isEmpty {
                    Text("Notes to review").font(.title3.bold()).padding(.top, 8)
                    ForEach(incoming) { note in
                        IncomingNote(note: note)
                    }
                }
                if !requests.isEmpty {
                    Text("Friend requests").font(.title3.bold()).padding(.top, 8)
                    ForEach(requests) { request in
                        requestRow(request)
                    }
                }
                if friends.isEmpty {
                    ContentUnavailableView("Your crew starts here", systemImage: "person.2.fill",
                                           description: Text("Share an invite or enter a friend’s code. Once connected, you can bet together."))
                } else {
                    Text("Your crew").font(.title3.bold()).padding(.top, 8)
                    ForEach(friends) { friend in
                        balanceRow(friend)
                    }
                }
                if !snapshot.settlements.isEmpty {
                    DisclosureGroup {
                        ForEach(snapshot.settlements) { note in
                            let sent = note.debtor_id == snapshot.profile.id
                            let name = store.name(sent ? note.creditor_id : note.debtor_id)
                            VStack(alignment: .leading, spacing: 5) {
                                Text("\(sent ? "To" : "From") \(name) · \(amountText(note.amount)) cr").bold()
                                Text("\(note.status.capitalized) · \(note.method) · \(note.created_at.prefix(10))")
                                    .font(.subheadline).foregroundStyle(.secondary)
                                if !note.note.isEmpty { Text(note.note).font(.subheadline) }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 8)
                        }
                    } label: {
                        Text("Note history").font(.headline).frame(minHeight: 48)
                    }
                    .peopleCard()
                }
            }
            .padding(18)
        }
        .background(Color.sbBlack)
        .navigationTitle("Friends")
        .sheet(isPresented: $inviting) {
            AddFriendView(profile: snapshot.profile)
        }
        .sheet(item: $paying) { balance in
            SettlementView(friend: balance)
        }
    }

    private func requestRow(_ request: Friendship) -> some View {
        let incoming = request.recipient_id == snapshot.profile.id
        let peer = incoming ? request.sender_id : request.recipient_id
        return VStack(alignment: .leading, spacing: 12) {
            identity(peer)
            if incoming {
                HStack(spacing: 12) {
                    Button("Decline") { respond(request, accept: false) }
                        .buttonStyle(SecondaryButtonStyle())
                    Button("Accept") { respond(request, accept: true) }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(snapshot.suspended)
                }
                .disabled(store.busy)
            } else {
                Label("Request sent", systemImage: "clock").foregroundStyle(.secondary)
            }
        }
        .peopleCard()
    }

    private func respond(_ request: Friendship, accept: Bool) {
        Task { _ = await store.perform("respond_friend", ["id": request.id, "accept": accept]) }
    }

    private func identity(_ id: String) -> some View {
        let name = store.name(id)
        return HStack(spacing: 12) {
            Text(String(name.prefix(1)).uppercased())
                .font(.title3.bold().italic())
                .frame(width: 44, height: 44)
                .background(Color.sbRed.opacity(0.22), in: Circle())
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(name).font(.headline)
                if let peer = snapshot.profiles.first(where: { $0.id == id }) {
                    Text("@\(peer.handle)").font(.subheadline).foregroundStyle(.secondary)
                }
            }
        }
    }

    private func balanceRow(_ friend: FriendBalance) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            identity(friend.id)
            if friend.owe > 0 || friend.owed > 0 {
                Divider()
                if friend.owed > 0 {
                    LabeledContent("Owes you", value: "\(amountText(Double(friend.owed) / 100)) cr")
                }
                if friend.owe > 0 {
                    LabeledContent("You owe", value: "\(amountText(Double(friend.owe) / 100)) cr")
                }
                if friend.pending > 0 {
                    Label("\(amountText(Double(friend.pending) / 100)) cr awaiting confirmation", systemImage: "clock")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                if friend.available > 0 {
                    Button("Settle up") { paying = friend }
                        .buttonStyle(SecondaryButtonStyle())
                }
            } else {
                Label("All square", systemImage: "checkmark.circle")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
        }
        .monospacedDigit()
        .peopleCard()
    }
}

private extension View {
    func peopleCard() -> some View {
        frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 18))
    }

    func peopleField() -> some View {
        textFieldStyle(.plain)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .frame(minHeight: 54)
            .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 14))
    }
}

private struct IncomingNote: View {
    let note: Settlement
    @EnvironmentObject private var store: AppStore
    @State private var reviewing = false

    var body: some View {
        let name = store.name(note.debtor_id)
        let amount = amountText(note.amount)
        VStack(alignment: .leading, spacing: 10) {
            Text("\(name) marked \(amount) cr settled").font(.headline)
            Text("\(note.method) · \(note.created_at.prefix(10))").foregroundStyle(.secondary)
            if !note.note.isEmpty { Text(note.note) }
            Button("Review note") { reviewing = true }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(store.busy)
        }
        .peopleCard()
        .confirmationDialog("Did \(name) settle \(amount) credits?", isPresented: $reviewing, titleVisibility: .visible) {
            Button("Accept \(amount) cr") { respond(true) }
            Button("Decline note", role: .destructive) { respond(false) }
            Button("Go back", role: .cancel) {}
        } message: {
            Text("Accepting reduces what they owe you. Declining leaves the balance unchanged.")
        }
    }

    private func respond(_ accept: Bool) {
        Task { _ = await store.perform("respond_settlement", ["id": note.id, "accept": accept]) }
    }
}

struct AddFriendView: View {
    let profile: Profile
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var raw = ""
    @State private var copied = false

    private var code: String? { Self.parseInvite(raw) }

    static func parseInvite(_ raw: String) -> String? {
        var candidate = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if candidate.contains("#invite/") {
            guard let url = URLComponents(string: candidate),
                  url.scheme == "https", url.host?.lowercased() == "swisscheeseisholy.github.io",
                  url.path == "/SideBet/" || url.path == "/SideBet",
                  let fragment = url.fragment, fragment.hasPrefix("invite/") else { return nil }
            candidate = String(fragment.dropFirst("invite/".count))
        }
        return candidate.range(of: #"^@?[A-Za-z0-9_-]{3,32}$"#, options: .regularExpression) != nil ? candidate : nil
    }

    var body: some View {
        let mine = profile.invite_code ?? profile.handle
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 15) {
                    Text("Your friend code").foregroundStyle(.secondary)
                    HStack(spacing: 12) {
                        Text(mine).font(.title3.bold().monospaced()).textSelection(.enabled)
                        Spacer(minLength: 0)
                        Button {
                            #if os(iOS)
                            UIPasteboard.general.string = mine
                            #elseif os(macOS)
                            NSPasteboard.general.clearContents()
                            NSPasteboard.general.setString(mine, forType: .string)
                            #endif
                            copied = true
                        } label: {
                            Image(systemName: copied ? "checkmark" : "doc.on.doc")
                                .font(.title3.bold())
                                .frame(width: 52, height: 52)
                                .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 14))
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(copied ? "Copied" : "Copy code")
                    }
                    if let link = URL(string: "https://swisscheeseisholy.github.io/SideBet/#invite/\(mine)") {
                        ShareLink(item: link) {
                            Label("Share invite", systemImage: "square.and.arrow.up")
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        NavigationLink {
                            FriendInviteQR(link: link, name: profile.display_name)
                        } label: {
                            Label("Show QR code", systemImage: "qrcode")
                        }
                        .buttonStyle(SecondaryButtonStyle())
                    }
                    Divider().padding(.vertical, 6)
                    Text("Got an invite?").font(.title3.bold())
                    TextField("Code, @username or invite link", text: $raw)
                        .autocorrectionDisabled()
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .peopleField()
                    if !raw.isEmpty && code == nil {
                        Text("Check the code or paste the full SideBet link.").font(.subheadline)
                    }
                    Button("Send friend request") {
                        guard let code else { return }
                        Task {
                            if await store.perform("connect_friend", ["code": code]) { dismiss() }
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(code == nil || store.busy)
                    Text("You can invite each other to bets once they accept.").font(.subheadline).foregroundStyle(.secondary)
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.sbBlack)
            .navigationTitle("Add a friend")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(store.busy) }
            }
        }
        .interactiveDismissDisabled(store.busy)
        .storeAlert()
    }
}

private struct FriendInviteQR: View {
    let link: URL
    let name: String
    @Environment(\.dismiss) private var dismiss

    // Build the quiet zone into the image so dark mode cannot tint the border.
    static func render(_ link: URL) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(link.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let code = filter.outputImage else { return nil }
        let bounds = code.extent.insetBy(dx: -4, dy: -4)
        let paper = CIImage(color: .white).cropped(to: bounds)
        let image = code.composited(over: paper).transformed(by: .init(scaleX: 12, y: 12))
        return CIContext().createCGImage(image, from: image.extent)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                Text(name).font(.title2.bold())
                if let qr = Self.render(link) {
                    Image(qr, scale: 1, label: Text("SideBet friend invite for \(name)"))
                        .resizable()
                        .interpolation(.none)
                        .scaledToFit()
                        .frame(maxWidth: 340)
                        .accessibilityIdentifier("friendCodeImage")
                    Text("Have a friend scan this code with their camera to open your invite.")
                        .foregroundStyle(.secondary)
                } else {
                    Text("Couldn’t display your code. Share the invite link instead.")
                }
                ShareLink(item: link) {
                    Label("Share invite", systemImage: "square.and.arrow.up")
                }
                .buttonStyle(PrimaryButtonStyle())
                Button("Done") { dismiss() }.buttonStyle(SecondaryButtonStyle())
            }
            .multilineTextAlignment(.center)
            .padding(20)
        }
        .background(Color.sbBlack)
        .navigationTitle("Friend invite")
    }
}

private struct SettlementView: View {
    let friend: FriendBalance
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var draft: String
    @State private var note = ""
    @State private var confirming = false

    init(friend: FriendBalance) {
        self.friend = friend
        _draft = State(initialValue: (Double(friend.available) / 100).formatted(
            .number.grouping(.never).precision(.fractionLength(0...2))))
    }

    private var available: Int {
        guard let current = store.snapshot else { return 0 }
        return FriendBalance.rows(current).first { $0.id == friend.id }?.available ?? 0
    }

    private var amount: Double? {
        guard let number = LocalMarket.credits(draft), Int((number * 100).rounded()) <= available else { return nil }
        return number
    }

    var body: some View {
        let name = store.name(friend.id)
        let memo = note.trimmingCharacters(in: .whitespacesAndNewlines)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Send a note to \(name)").font(.title2.bold())
                    Text("Only record credits you’ve already settled. Your balance changes when they accept. SideBet doesn’t send money.")
                        .foregroundStyle(.secondary)
                    Text("Credits settled").font(.headline)
                    TextField("Amount", text: $draft)
                        #if os(iOS)
                        .keyboardType(.decimalPad)
                        #endif
                        .peopleField()
                        .accessibilityLabel("Credits settled")
                    Text("Up to \(amountText(Double(available) / 100)) cr, excluding pending notes.")
                        .font(.subheadline).foregroundStyle(.secondary)
                    Text("How did you settle up?").font(.headline)
                    TextField("e.g. Took care of lunch", text: $note, axis: .vertical)
                        .lineLimit(2...5)
                        .peopleField()
                        .accessibilityLabel("Settlement note")
                    if !note.isEmpty && !(3...500).contains(memo.unicodeScalars.count) {
                        Text("Use 3 to 500 characters.").font(.subheadline)
                    }
                    Button("Review note") { confirming = true }
                        .buttonStyle(PrimaryButtonStyle())
                        .disabled(amount == nil || !(3...500).contains(memo.unicodeScalars.count) || store.busy)
                }
                .padding(20)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.sbBlack)
            .navigationTitle("Settle up")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(store.busy) }
            }
            .confirmationDialog("Send this note to \(name)?", isPresented: $confirming, titleVisibility: .visible) {
                if let amount {
                    Button("Send for \(amountText(amount)) cr") {
                        Task {
                            if await store.perform("send_settlement", [
                                "creditor_id": friend.id, "amount": amount, "method": "Other", "note": memo
                            ]) { dismiss() }
                        }
                    }
                }
                Button("Go back", role: .cancel) {}
            } message: {
                Text(memo)
            }
        }
        .interactiveDismissDisabled(store.busy)
        .storeAlert()
    }
}
