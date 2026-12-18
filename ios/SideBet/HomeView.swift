import SwiftUI

private enum Panel: Identifiable, Hashable {
    case create, friends, profile, bet(String)
    var id: Self { self }
}

struct HomeView: View {
    let snapshot: Snapshot
    @EnvironmentObject private var store: AppStore
    @State private var people = false
    @State private var past = false
    @State private var panel: Panel?

    var body: some View {
        NavigationStack {
            Group {
                if people {
                    PeopleView(snapshot: snapshot)
                } else {
                    TimelineView(.periodic(from: .now, by: 15)) { time in
                        board(now: time.date)
                    }
                }
            }
            .refreshable { await store.refresh() }
            .safeAreaInset(edge: .top, spacing: 0) {
                if store.outOfDate { UpdateWarning() }
            }
            .toolbar {
                ToolbarItem(placement: .principal) { Wordmark() }
                ToolbarItem(placement: .primaryAction) {
                    Button { panel = .profile } label: {
                        Image(systemName: "person.crop.circle.fill")
                            .font(.title).foregroundStyle(.white).frame(minWidth: 44, minHeight: 44)
                    }.accessibilityLabel("My account")
                }
            }
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(Color.sbBlack, for: .navigationBar)
            #endif
            .safeAreaInset(edge: .bottom, spacing: 0) { dock }
        }
        .sheet(item: $panel) { item in
            switch item {
            case .create: CreateBetView()
            case .friends: AddFriendView(profile: snapshot.profile)
            case .profile: ProfileView(profile: snapshot.profile)
            case .bet(let id): BetDetailView(betID: id)
            }
        }
        .storeAlert()
    }

    private var dock: some View {
        HStack(spacing: 8) {
            tab("Bets", icon: "ticket.fill", isFriends: false)
            if !snapshot.suspended {
                Button {
                    if snapshot.friends.isEmpty { panel = .friends }
                    else { past = false; people = false; panel = .create }
                } label: {
                    Label(snapshot.friends.isEmpty ? "Invite" : "New bet", systemImage: "plus")
                        .lineLimit(1).minimumScaleFactor(0.75)
                }.buttonStyle(PrimaryButtonStyle()).frame(maxWidth: 165)
            }
            tab("Friends", icon: "person.2.fill", isFriends: true)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(.ultraThinMaterial)
        .overlay(alignment: .top) { Divider() }
    }

    private func tab(_ label: String, icon: String, isFriends: Bool) -> some View {
        Button { people = isFriends } label: {
            VStack(spacing: 3) {
                Image(systemName: icon).font(.title2)
                    .overlay(alignment: .topTrailing) {
                        if isFriends && snapshot.requests > 0 {
                            Circle().fill(Color.sbRed).frame(width: 10, height: 10).offset(x: 6, y: -2)
                        }
                    }
                Text(label).font(.caption.bold())
            }
            .foregroundStyle(people == isFriends ? Color.white : Color.secondary)
            .frame(maxWidth: .infinity, minHeight: 56).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(people == isFriends ? .isSelected : [])
        .accessibilityValue(isFriends && snapshot.requests > 0 ? "\(snapshot.requests) requests" : "")
    }

    private func board(now: Date) -> some View {
        let bets = snapshot.board(past: past, now: now)
        return ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("MY BETS").font(.system(.largeTitle, weight: .black).italic()).tracking(-1.6)
                    Spacer()
                    if store.busy { ProgressView() }
                }
                HStack(spacing: 4) {
                    filter("Active", history: false)
                    filter("Past", history: true)
                }
                .padding(4).background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 18))
                if snapshot.suspended {
                    Text("Your account is paused. Open Friends to settle existing credits.")
                        .foregroundStyle(.secondary)
                }
                if bets.isEmpty {
                    empty
                } else {
                    ForEach(bets) { bet in
                        Button { panel = .bet(bet.id) } label: {
                            BetCard(snapshot: snapshot, bet: bet, now: now, past: past)
                        }.buttonStyle(.plain).accessibilityIdentifier("bet-" + bet.id)
                    }
                }
            }.padding(18)
        }.background(Color.sbBlack)
    }

    private func filter(_ label: String, history: Bool) -> some View {
        Button { past = history } label: {
            Text(label).font(.headline).frame(maxWidth: .infinity, minHeight: 48)
                .background(.white.opacity(past == history ? 0.13 : 0), in: RoundedRectangle(cornerRadius: 14))
                .foregroundStyle(past == history ? Color.white : Color.secondary)
                .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityAddTraits(past == history ? .isSelected : [])
    }

    private var empty: some View {
        VStack(alignment: .leading, spacing: 8) {
            SportCover(sport: past ? "skateboarding" : "motocross")
                .frame(maxWidth: .infinity, maxHeight: 218)
                .mask(LinearGradient(colors: [.white, .white, .clear], startPoint: .top, endPoint: .bottom))
            Text(past ? "NO HISTORY YET" : "WHO’S IN?")
                .font(.system(.title, weight: .black).italic())
            Text(past ? "Finished and declined bets will show up here." :
                    snapshot.friends.isEmpty ? "Invite a friend to get your first bet going." :
                    "Tap New bet, ask a question and pick your side.")
                .foregroundStyle(.secondary)
        }.padding(.vertical, 8)
    }
}

struct UpdateWarning: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        Button { Task { await store.refresh() } } label: {
            Label("Unable to update. Tap to retry.", systemImage: "arrow.clockwise")
                .font(.subheadline.bold()).foregroundStyle(.white)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(Color.sbRed.opacity(0.22))
        }.buttonStyle(.plain).disabled(store.busy)
    }
}

private struct BetCard: View {
    let snapshot: Snapshot
    let bet: Bet
    let now: Date
    let past: Bool

    var body: some View {
        let status = snapshot.betStatus(bet, now: now)
        let count = snapshot.participants.filter { $0.bet_id == bet.id && $0.status == "joined" }.count
        let open = !past && bet.status == "open" && (bet.lockDate.map { $0 > now } ?? true)
        VStack(alignment: .leading, spacing: 13) {
            HStack {
                Text(status.text.uppercased()).font(.caption.bold()).tracking(0.9)
                    .foregroundStyle(status.attention ? Color.sbRed : Color.secondary)
                Spacer()
                Label("\(count)", systemImage: "person.2.fill").font(.subheadline.bold())
                    .foregroundStyle(.secondary).accessibilityLabel("\(count) playing")
                Image(systemName: "chevron.right").font(.caption.bold()).foregroundStyle(.secondary)
            }
            Text(bet.title).font(.title3.bold()).fixedSize(horizontal: false, vertical: true)
            if open, bet.market_kind == "lmsr", let q = bet.quantities, let cap = bet.liquidity,
               q.count == 2, bet.options.count == 2, let market = LocalMarket(quantities: q, backing: cap) {
                HStack(spacing: 8) {
                    ForEach(0..<2, id: \.self) { i in
                        HStack {
                            Text(bet.options[i]).lineLimit(1)
                            Spacer(minLength: 4)
                            Text(market.prices[i], format: .percent.precision(.fractionLength(0...1)))
                                .monospacedDigit().bold()
                        }
                        .font(.subheadline).padding(12)
                        .background(i == 0 ? Color.sbRed.opacity(0.18) : Color.white.opacity(0.075),
                                    in: RoundedRectangle(cornerRadius: 12))
                    }
                }
            }
            if open {
                Label(bet.lockDate.map { "Locks \($0.formatted(date: .abbreviated, time: .shortened))" }
                        ?? "Host locks manually", systemImage: "clock").font(.footnote).foregroundStyle(.secondary)
            }
        }
        .multilineTextAlignment(.leading).padding(18)
        .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 21))
        .overlay(RoundedRectangle(cornerRadius: 21)
            .stroke(status.attention ? Color.sbRed.opacity(0.6) : Color.white.opacity(0.08)))
        .contentShape(Rectangle())
    }
}
