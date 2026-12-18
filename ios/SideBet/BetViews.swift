import SwiftUI

private func amountText(_ value: Double, places: Int = 2) -> String {
    value.formatted(.number.precision(.fractionLength(0...places)))
}

private func creditText(_ amount: Double) -> String {
    "\(amountText(amount)) cr"
}

private func plain(_ text: String) -> String {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
}

private extension View {
    func betPanel() -> some View {
        padding(16).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 20))
    }

    func betField() -> some View {
        textFieldStyle(.plain).padding(.horizontal, 14).padding(.vertical, 12)
            .frame(minHeight: 52)
            .background(Color.sbBlack, in: RoundedRectangle(cornerRadius: 12))
    }

    func betScreen(_ title: String) -> some View {
        background(Color.sbBlack.ignoresSafeArea())
            .navigationTitle(title)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .tint(.sbRed)
    }
}

private struct PickTile: View {
    let label: String
    var price: Double?
    let selected: Bool
    let choose: () -> Void

    var body: some View {
        Button(action: choose) {
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(label).font(.headline).multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: selected ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(selected ? Color.sbRed : .secondary)
                }
                if let price {
                    Text(price.formatted(.percent.precision(.fractionLength(0...1))))
                        .font(.title2.bold().monospacedDigit())
                }
            }
            .padding(14).frame(maxWidth: .infinity, minHeight: 58)
            .background(selected ? Color.sbRed.opacity(0.14) : Color.white.opacity(0.05),
                        in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(
                selected ? Color.sbRed : Color.white.opacity(0.14), lineWidth: selected ? 2 : 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct WagerField: View {
    let label: String
    @Binding var text: String
    var shortcuts = true

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(label).font(.headline)
            HStack {
                TextField("0", text: $text)
                    .accessibilityLabel(label)
                    .font(.title2.bold().monospacedDigit())
                    #if os(iOS)
                    .keyboardType(.decimalPad)
                    #endif
                Text("credits").foregroundStyle(.secondary)
            }.betField()
            if shortcuts {
                HStack(spacing: 10) {
                    ForEach([10, 25, 50], id: \.self) { value in
                        Button("\(value)") { text = String(value) }
                            .buttonStyle(SecondaryButtonStyle())
                    }
                }
            }
        }
    }
}

// The second step is the only place that can submit an opening wager.
struct CreateBetView: View {
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var rules = ""
    @State private var schedule = false
    @State private var deadline = Date().addingTimeInterval(3600)
    @State private var selected = Set<String>()
    @State private var review = false
    @State private var pick: String?
    @State private var wager = "10"
    @State private var backing = "50"
    @State private var accepted = false

    private var friends: [Profile] { store.snapshot?.friends ?? [] }
    private var chosen: [Profile] { friends.filter { selected.contains($0.id) } }
    private var validDate: Bool {
        !schedule || (deadline > Date() && deadline.timeIntervalSinceNow <= 365 * 86400)
    }
    private var validDetails: Bool {
        (3...120).contains(plain(title).unicodeScalars.count) && plain(rules).unicodeScalars.count <= 1000
            && validDate && !chosen.isEmpty && chosen.count == selected.count && chosen.count <= 30
    }
    private var stake: Double? { LocalMarket.credits(wager) }
    private var limit: Double? { LocalMarket.credits(backing, minimum: 10) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    if review { terms } else { details }
                }.padding(18).disabled(store.busy)
            }
            .id(review)
            .scrollDismissesKeyboard(.interactively)
            .betScreen(review ? "Your pick" : "New bet")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }.disabled(store.busy)
                }
            }
        }
        .interactiveDismissDisabled(store.busy)
        .storeAlert()
    }

    @ViewBuilder private var details: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("What’s the bet?").font(.title2.bold())
            TextField("Will Mia win the rematch?", text: $title, axis: .vertical)
                .lineLimit(1...4).accessibilityLabel("Yes or no question").accessibilityIdentifier("question").betField()
            Text("Ground rules (optional)").font(.headline)
            TextField("Best of three games on Saturday", text: $rules, axis: .vertical)
                .lineLimit(2...5).accessibilityLabel("Ground rules").betField()
            if !(3...120).contains(plain(title).unicodeScalars.count) || plain(rules).unicodeScalars.count > 1000 {
                Text("Ask a yes or no question in 3–120 characters. Rules can be up to 1,000 characters.")
                    .font(.subheadline).foregroundStyle(.secondary)
            }
            Toggle("Set a lock time", isOn: $schedule).frame(minHeight: 48)
            if schedule {
                DatePicker("Lock picks", selection: $deadline, displayedComponents: [.date, .hourAndMinute])
                    .frame(minHeight: 48)
                if !validDate {
                    Text("Choose a future time within 365 days.").foregroundStyle(Color.sbRed)
                }
            } else {
                Text("Lock manually once a friend joins.").font(.subheadline).foregroundStyle(.secondary)
            }
        }.betPanel()

        VStack(alignment: .leading, spacing: 8) {
            Text("Who’s in?").font(.title2.bold())
            if friends.isEmpty {
                Text("Add a friend in Friends before making a bet.").foregroundStyle(.secondary)
            } else {
                Text("Choose up to 30 friends. Each sets their own wager.").foregroundStyle(.secondary)
            }
            ForEach(friends) { friend in
                let checked = selected.contains(friend.id)
                Button {
                    if checked { selected.remove(friend.id) } else { selected.insert(friend.id) }
                } label: {
                    HStack {
                        Text(friend.display_name).font(.headline)
                        Spacer()
                        Image(systemName: checked ? "checkmark.circle.fill" : "circle")
                            .font(.title2).foregroundStyle(checked ? Color.sbRed : .secondary)
                    }.frame(minHeight: 52).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityAddTraits(checked ? .isSelected : [])
                .accessibilityIdentifier("pick-" + friend.id)
                .disabled(!checked && selected.count >= 30)
            }
        }.betPanel()
        Button("Choose my side") { review = true }.buttonStyle(PrimaryButtonStyle())
            .disabled(!validDetails)
    }

    @ViewBuilder private var terms: some View {
        Text(plain(title)).font(.title.bold())
        Text(chosen.map(\.display_name).joined(separator: ", ")).foregroundStyle(.secondary)
        HStack(spacing: 12) {
            ForEach(["Yes", "No"], id: \.self) { option in
                PickTile(label: option, selected: option == pick) { pick = option }
                    .accessibilityIdentifier("open-" + option)
            }
        }
        WagerField(label: "Opening wager", text: $wager).betPanel()
        VStack(alignment: .leading, spacing: 12) {
            WagerField(label: "Host backing", text: $backing, shortcuts: false)
                .onChange(of: backing) { _, _ in accepted = false }
                .onChange(of: wager) { _, _ in accepted = false }
            Text("Backing lets friends cash out until lock. You cover any shortfall up to your limit and keep any surplus. Once a friend trades you can’t cancel.")
                .font(.subheadline).foregroundStyle(.secondary)
            if let limit, let stake {
                Toggle("I accept up to \(creditText(limit)) of host risk in addition to my \(creditText(stake)) wager.", isOn: $accepted)
                    .frame(minHeight: 52)
                    .accessibilityIdentifier("acceptBacking")
            } else {
                Text("Use up to two decimals. Wager at least 0.01 and back at least 10. Both are capped at 1,000,000.")
                    .foregroundStyle(Color.sbRed)
            }
        }.betPanel()
        if !validDetails {
            Text("Check your lock time and friends before continuing.").foregroundStyle(Color.sbRed)
        }
        Button("Create bet & invite friends") { Task { await submit() } }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(!validDetails || !accepted || pick == nil || stake == nil || limit == nil)
        Button("Edit details") {
            accepted = false
            review = false
        }.buttonStyle(SecondaryButtonStyle())
    }

    private func submit() async {
        guard validDetails, accepted, let pick, let stake, let limit, !store.busy else { return }
        var payload: [String: Any] = [
            "title": plain(title), "description": plain(rules), "category": "Everyday",
            "stake": stake, "market_kind": "lmsr", "liquidity": limit, "accept_backing": accepted,
            "options": ["Yes", "No"], "option": pick, "friend_ids": chosen.map(\.id)
        ]
        if schedule { payload["deadline"] = ISO8601DateFormatter().string(from: deadline) }
        if await store.perform("create_bet", payload) { dismiss() }
    }
}

struct BetDetailView: View {
    let betID: String
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                if let snapshot = store.snapshot, let bet = snapshot.bets.first(where: { $0.id == betID }) {
                    BetContent(bet: bet, data: snapshot)
                        .padding(18).disabled(store.busy)
                } else {
                    ContentUnavailableView("Bet unavailable", systemImage: "lock")
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .betScreen("Bet details")
            .safeAreaInset(edge: .top, spacing: 0) {
                if store.outOfDate { UpdateWarning() }
            }
            .refreshable { await store.refresh() }
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Close") { dismiss() }.disabled(store.busy) }
                ToolbarItem(placement: .primaryAction) {
                    Button("Refresh", systemImage: "arrow.clockwise") { Task { await store.refresh() } }
                        .disabled(store.busy)
                }
            }
        }
        .interactiveDismissDisabled(store.busy)
        .storeAlert()
    }
}

private struct BetContent: View {
    let bet: Bet
    let data: Snapshot
    @EnvironmentObject private var store: AppStore
    @State private var proposed = ""
    @State private var proof = ""
    @State private var dispute = false
    @State private var reason = ""
    @State private var confirmation: String?
    @State private var fixedPick: String?
    @State private var tick = Date()
    @Environment(\.scenePhase) private var phase

    private var me: String { data.profile.id }
    private var host: Bool { bet.creator_id == me }
    private var players: [Participant] { data.participants.filter { $0.bet_id == bet.id } }
    private var joined: [Participant] { players.filter { $0.status == "joined" } }
    private var mine: Participant? { players.first { $0.user_id == me } }
    private var votes: [Vote] { data.votes.filter { $0.bet_id == bet.id && $0.approved } }
    private var market: Bool { bet.market_kind == "lmsr" }
    private var deadline: Date? { bet.lockDate }
    private var open: Bool {
        bet.status == "open" && (bet.deadline == nil || (deadline.map { $0 > tick } ?? false))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("Hosted by \(host ? "you" : store.name(bet.creator_id)) · \(joined.count) playing")
                .font(.subheadline.bold()).foregroundStyle(Color.sbRed)
            Text(bet.title).font(.title.bold())
            if !bet.description.isEmpty { Text(bet.description).foregroundStyle(.secondary) }
            if open {
                Label(deadline.map { "Locks \($0.formatted(date: .abbreviated, time: .shortened))" }
                      ?? "Host locks manually", systemImage: "lock.open").font(.subheadline)
            } else {
                outcomePanel
            }
            if bet.status != "cancelled" {
                if market {
                    if let q = bet.quantities, let backing = bet.liquidity, q.count == bet.options.count,
                       let group = LocalMarket(quantities: q, backing: backing) {
                        MarketTicket(bet: bet, data: data, market: group, open: open && mine != nil)
                    } else {
                        Text("Refresh to load group prices.").foregroundStyle(.secondary)
                    }
                } else if open, let mine, !data.suspended {
                    fixedOptions(mine)
                }
            }
            hostActions
            if open && !host, let mine, mine.status == "invited" || (!market && mine.status == "joined") {
                Button(mine.status == "joined" ? "Leave bet" : "Decline invitation") {
                    confirmation = "decline_bet"
                }.buttonStyle(SecondaryButtonStyle())
            }
            DisclosureGroup("Players · \(players.count)") {
                ForEach(players, id: \.user_id) { player in
                    LabeledContent(player.user_id == me ? "You" : store.name(player.user_id),
                                   value: playerStatus(player)).padding(.vertical, 8)
                }
            }.betPanel()
        }
        .onChange(of: phase) { _, next in
            if next == .active { tick = Date() }
        }
        .task(id: bet.deadline) {
            tick = Date()
            guard let deadline, deadline > tick else { return }
            try? await Task.sleep(for: .seconds(deadline.timeIntervalSinceNow))
            if !Task.isCancelled { tick = Date() }
        }
        .confirmationDialog("Confirm this change", isPresented: Binding(
            get: { confirmation != nil }, set: { if !$0 { confirmation = nil } }
        ), titleVisibility: .visible, presenting: confirmation) { action in
            Button(confirmLabel(action), role: .destructive) {
                Task { _ = await store.perform(action, ["id": bet.id]) }
            }
            Button("Go back", role: .cancel) {}
        } message: { action in
            Text(confirmMessage(action))
        }
    }

    private func confirmLabel(_ action: String) -> String {
        switch action {
        case "cancel_bet": "Cancel for everyone"
        case "lock_bet": "Lock picks"
        default: "Sit this one out"
        }
    }

    private func confirmMessage(_ action: String) -> String {
        switch action {
        case "cancel_bet": "This closes the bet for everyone. No credits will be owed."
        case "lock_bet": "No one can join, change picks or cash out after this."
        default: "You can still come back before picks lock."
        }
    }

    private func playerStatus(_ player: Participant) -> String {
        guard player.status == "joined" else { return player.status.capitalized }
        guard market else { return player.option ?? "Joined" }
        let picks = data.market_positions.filter {
            $0.bet_id == bet.id && $0.user_id == player.user_id && $0.shares > 0
                && bet.options.indices.contains($0.option_index)
        }.map { bet.options[$0.option_index] }
        return picks.isEmpty ? "Cashed out" : picks.joined(separator: ", ")
    }

    @ViewBuilder private var hostActions: some View {
        if host && bet.status == "open" {
            if open && joined.count >= 2 {
                Button("Lock picks now") { confirmation = "lock_bet" }.buttonStyle(SecondaryButtonStyle())
            }
            if !market || !data.market_accounts.contains(where: { $0.bet_id == bet.id && $0.user_id != me }) {
                Button("Cancel bet", role: .destructive) { confirmation = "cancel_bet" }
                    .frame(maxWidth: .infinity, minHeight: 52)
            }
        }
    }

    private func fixedOptions(_ player: Participant) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Fixed wager · \(creditText(bet.stake)) each").font(.headline)
            ForEach(bet.options, id: \.self) { option in
                PickTile(label: option, selected: option == (fixedPick ?? player.option)) { fixedPick = option }
            }
            if let fixedPick, fixedPick != player.option || player.status != "joined" {
                Button("Pick \(fixedPick) · \(creditText(bet.stake))") {
                    Task { _ = await store.perform("join_bet", ["id": bet.id, "option": fixedPick]) }
                }.buttonStyle(PrimaryButtonStyle())
            }
        }.betPanel()
    }

    private var outcomePanel: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch bet.status {
            case "cancelled":
                Label("Cancelled", systemImage: "xmark.circle").font(.title3.bold())
                Text("No credits owed.")
            case "resolved":
                Label(bet.outcome ?? "Final result", systemImage: "checkmark.seal.fill").font(.title2.bold())
                Text(bet.resolution_note)
                Text("Confirmed by everyone. Check your balances to settle up.").foregroundStyle(.secondary)
            case "proposed":
                Text("Proposed result").foregroundStyle(.secondary)
                Text(bet.outcome ?? "Awaiting review").font(.title2.bold())
                Text(bet.resolution_note)
                Text("\(votes.count) of \(joined.count) confirmed").font(.subheadline)
                if mine?.status == "joined" && !votes.contains(where: { $0.user_id == me }) {
                    voteActions
                }
            default:
                Label("Picks locked", systemImage: "lock.fill").font(.headline)
                if joined.count < 2 {
                    Text("A friend needed to join before lock.")
                } else if mine?.status == "joined" {
                    proposeActions
                } else {
                    Text("Waiting for a result.")
                }
            }
        }.betPanel()
    }

    @ViewBuilder private var voteActions: some View {
        if dispute {
            TextField("Optional note for the owner", text: $reason, axis: .vertical)
                .lineLimit(2...4).betField()
            Button("Confirm dispute") {
                Task {
                    if await store.perform("vote_result", ["id": bet.id, "approve": false, "note": plain(reason)]) {
                        dispute = false
                        reason = ""
                        proof = ""
                        proposed = ""
                    }
                }
            }.buttonStyle(PrimaryButtonStyle()).disabled(reason.count > 500)
            if reason.count > 500 { Text("Keep your note under 501 characters.") }
            Button("Back") { dispute = false }.buttonStyle(SecondaryButtonStyle())
        } else {
            Button("Confirm result") {
                Task { _ = await store.perform("vote_result", ["id": bet.id, "approve": true]) }
            }.buttonStyle(PrimaryButtonStyle())
            Button("Dispute") { dispute = true }.buttonStyle(SecondaryButtonStyle())
        }
    }

    @ViewBuilder private var proposeActions: some View {
        Text("Which side won?").font(.title3.bold())
        ForEach(bet.options, id: \.self) { option in
            PickTile(label: option, selected: option == proposed) { proposed = option }
        }
        TextField("Final score or proof", text: $proof, axis: .vertical).lineLimit(2...5).betField()
        Text("Add an optional note up to 1,000 characters. Everyone who joined has to agree.")
            .font(.subheadline).foregroundStyle(.secondary)
        Button("Propose result") {
            Task {
                _ = await store.perform("propose_result", ["id": bet.id, "outcome": proposed, "note": plain(proof)])
            }
        }.buttonStyle(PrimaryButtonStyle()).disabled(proposed.isEmpty || plain(proof).unicodeScalars.count > 1000)
    }
}

private struct MarketTicket: View {
    let bet: Bet
    let data: Snapshot
    let market: LocalMarket
    let open: Bool
    @EnvironmentObject private var store: AppStore
    @State private var selected: Int?
    @State private var budget = "10"
    @State private var review: Review?

    private struct Review {
        let quote: LocalMarket.Quote
        let version: Int
        // Keep the same ID if the response is lost and the player retries.
        let request = UUID()
    }

    private var me: String { data.profile.id }
    private var host: Bool { bet.creator_id == me }
    private var holdings: [MarketHolding] { data.market_positions.filter { $0.bet_id == bet.id } }
    private var accounts: [MarketAccount] { data.market_accounts.filter { $0.bet_id == bet.id } }
    private var spent: Double { accounts.first(where: { $0.user_id == me })?.net_spent ?? 0 }
    private var index: Int {
        selected ?? holdings.first { $0.user_id == me && $0.shares > 0 }?.option_index ?? 0
    }
    private func position(_ side: Int) -> Double {
        holdings.first { $0.user_id == me && $0.option_index == side }?.shares ?? 0
    }

    private func net(_ winner: Int, after quote: LocalMarket.Quote? = nil) -> Double {
        // The host's own wager cancels against their role as backer.
        if host {
            let guestSpent = accounts.filter { $0.user_id != me }.reduce(0.0) { $0 + $1.net_spent }
            let guestPayout = holdings.filter { $0.user_id != me && $0.option_index == winner }
                .reduce(0.0) { $0 + LocalMarket.payout(shares: $1.shares) }
            return guestSpent - guestPayout
        }
        var shares = position(winner)
        var cost = spent
        if let quote {
            let direction = quote.budget == nil ? -1.0 : 1.0
            if quote.index == winner { shares += direction * quote.shares }
            cost += direction * quote.credits
        }
        return LocalMarket.payout(shares: shares) - cost
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if open {
                Text("Pick a side").font(.title2.bold())
                let prices = market.prices
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 126), spacing: 10)], spacing: 10) {
                    ForEach(bet.options.indices, id: \.self) { side in
                        PickTile(label: bet.options[side], price: prices[side], selected: index == side) {
                            selected = side
                        }
                    }
                }.disabled(review != nil)
                Text("Only your group changes these odds. A winning share returns one credit.")
                    .font(.subheadline).foregroundStyle(.secondary)
                if let review {
                    reviewPanel(review)
                } else if bet.options.indices.contains(index) {
                    editPanel
                }
            }
            if accounts.contains(where: { $0.user_id == me }) {
                holdingsPanel
            }
        }
    }

    @ViewBuilder private var editPanel: some View {
        let held = position(index)
        if !data.suspended {
            VStack(alignment: .leading, spacing: 12) {
                WagerField(label: held > 0 ? "Add to your pick" : "Your wager", text: $budget)
                if let value = LocalMarket.credits(budget), let quote = market.buy(index, budget: value) {
                    Button("Review wager · \(creditText(quote.credits))") {
                        review = Review(quote: quote, version: bet.market_version)
                    }.buttonStyle(PrimaryButtonStyle()).accessibilityIdentifier("reviewBuy")
                } else {
                    Text("Enter 0.01–1,000,000 credits with up to two decimals.").foregroundStyle(.secondary)
                }
            }.betPanel()
        }
        if held > 0 {
            VStack(alignment: .leading, spacing: 10) {
                Text("Cash out · \(bet.options[index])").font(.headline)
                Text("You have \(amountText(held, places: 6)) shares. You’ll still confirm the result.")
                    .font(.subheadline).foregroundStyle(.secondary)
                let half = floor((held * 1_000_000).rounded() / 2) / 1_000_000
                if half > 0 { sellButton("Half", shares: half, owned: held) }
                sellButton("All", shares: held, owned: held)
            }.betPanel()
        }
    }

    @ViewBuilder private func sellButton(_ label: String, shares: Double, owned: Double) -> some View {
        if let quote = market.sell(index, shares: shares, owned: owned) {
            Button("\(label) · \(creditText(quote.credits))") {
                review = Review(quote: quote, version: bet.market_version)
            }.buttonStyle(SecondaryButtonStyle()).disabled(quote.credits == 0)
        }
    }

    private func reviewPanel(_ ticket: Review) -> some View {
        let quote = ticket.quote
        let selling = quote.budget == nil
        let stale = bet.market_version != ticket.version || (!selling && data.suspended)
        return VStack(alignment: .leading, spacing: 12) {
            Text(selling ? "Review cash-out" : "Review wager").font(.title2.bold())
            if store.outOfDate {
                Text("Refresh the group price before confirming.").foregroundStyle(Color.sbRed)
            } else if stale {
                Text(data.suspended && !selling ? "Purchases are suspended." : "The group changed the price. Review a fresh quote.")
                    .foregroundStyle(Color.sbRed)
            } else {
                LabeledContent("Your pick", value: bet.options[quote.index])
                LabeledContent(selling ? "Shares sold" : "Shares bought", value: amountText(quote.shares, places: 6))
                LabeledContent(selling ? "You get" : "You spend", value: creditText(quote.credits)).font(.headline)
                Divider()
                if host {
                    Text("As host, your own wager changes group prices. Your net result comes from friends’ trades.")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                let others = bet.options.indices.filter { $0 != quote.index }.map { net($0, after: quote) }
                LabeledContent("Net if your pick wins", value: creditText(net(quote.index, after: quote)))
                LabeledContent("Worst other result", value: creditText(others.min() ?? 0))
                Button(selling ? "Confirm cash-out" : "Confirm wager") {
                    Task {
                        let body = quote.payload(id: bet.id, version: ticket.version, request: ticket.request)
                        if await store.perform("trade_market", body) {
                            review = nil
                        } else {
                            await store.refresh()
                        }
                    }
                }.buttonStyle(PrimaryButtonStyle())
            }
            Button(stale ? "Update quote" : "Go back") { review = nil }.buttonStyle(SecondaryButtonStyle())
        }.betPanel()
    }

    private var holdingsPanel: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Your position").font(.headline)
            LabeledContent(spent < 0 ? "Net out" : "Net in", value: creditText(abs(spent)))
            ForEach(bet.options.indices, id: \.self) { side in
                if position(side) > 0 {
                    LabeledContent(bet.options[side], value: "\(amountText(position(side), places: 6)) shares")
                }
            }
            if host, let backing = bet.liquidity {
                LabeledContent("Your backing limit", value: creditText(backing))
            }
            if bet.status == "resolved", let winner = bet.outcome, let side = bet.options.firstIndex(of: winner) {
                LabeledContent("Final net", value: creditText(net(side))).font(.headline)
            }
        }.betPanel()
    }
}
