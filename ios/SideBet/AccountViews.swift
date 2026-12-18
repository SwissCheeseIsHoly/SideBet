import SwiftUI

struct WelcomeView: View {
    @EnvironmentObject private var store: AppStore
    @State private var sport = [
        "cliff-diving", "hurdles", "motocross", "mountain-biking",
        "pole-vault", "skateboarding", "surfing"
    ].randomElement() ?? "surfing"
    @State private var entry: AccountMode?

    var body: some View {
        // Keep the form mounted through errors. A parent alert can dismiss a presented sheet.
        if let entry {
            AccountForm(mode: entry) {
                store.message = nil
                self.entry = nil
            }
        } else {
            landing
        }
    }

    private func open(_ mode: AccountMode) {
        store.message = nil
        entry = mode
    }

    private var landing: some View {
        GeometryReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Wordmark()
                    Spacer(minLength: 0)
                    SportCover(sport: sport)
                        .frame(maxWidth: .infinity, maxHeight: min(310, proxy.size.height * 0.34))
                        .mask(LinearGradient(colors: [.clear, .white, .white, .clear],
                                             startPoint: .top, endPoint: .bottom))
                    VStack(alignment: .leading, spacing: -6) {
                        Text("YOUR CREW.")
                        Text("YOUR ODDS.").foregroundStyle(Color.sbRed)
                    }
                    .font(.system(size: 54, weight: .black, design: .default).italic())
                    .tracking(-2.6)
                    .lineLimit(1)
                    .minimumScaleFactor(0.55)
                    .accessibilityElement(children: .combine)
                    Text("Make a private bet. Pick a side. Keep score with friends.")
                        .font(.title3.weight(.medium)).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                    if let message = store.message {
                        Text(message).font(.callout).foregroundStyle(.white)
                    }
                    Button { open(.signup) } label: {
                        Label("Create account", systemImage: "arrow.right")
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    Button("Log in") { open(.login) }.buttonStyle(SecondaryButtonStyle())
                        .accessibilityIdentifier("welcomeLogin")
                    Label("Credits only. No real money.", systemImage: "lock.fill")
                        .font(.footnote).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
                .padding(22)
                .frame(maxWidth: 530, minHeight: proxy.size.height, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
        }
        .background(Color.sbBlack.ignoresSafeArea())
    }
}

private enum AccountMode: String {
    case signup = "Create account"
    case login = "Log in"
    case reset = "Reset password"
    case confirm = "Confirm email"
}

private struct AccountForm: View {
    @EnvironmentObject private var store: AppStore
    private let close: () -> Void
    private enum Field { case name, email, password }
    @FocusState private var focused: Field?
    @State private var mode: AccountMode
    @State private var email = ""
    @State private var password = ""
    @State private var name = ""
    @State private var notice = ""

    init(mode: AccountMode, close: @escaping () -> Void) {
        _mode = State(initialValue: mode)
        self.close = close
    }

    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var submitTitle: String {
        switch mode {
        case .reset: return "Send reset link"
        case .confirm: return "Resend confirmation link"
        default: return mode.rawValue
        }
    }

    private var valid: Bool {
        guard !address.isEmpty else { return false }
        switch mode {
        case .signup: return !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !password.isEmpty
        case .login: return !password.isEmpty
        default: return true
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if mode == .reset {
                        Text("Open the latest email link to choose a new password on SideBet’s website. Then return here to log in.")
                            .foregroundStyle(.secondary)
                    }
                    if mode == .confirm {
                        Text("Open the newest confirmation link in your inbox, then return here to log in. Check your spam folder too.")
                            .foregroundStyle(.secondary)
                    }
                    if mode == .signup {
                        Text("Display name").font(.headline)
                        TextField("Choose a unique name", text: $name)
                            #if os(iOS)
                            .textContentType(.nickname)
                            #endif
                            .sbField()
                            .focused($focused, equals: .name)
                            .submitLabel(.next)
                            .onSubmit { focused = .email }
                            .onChange(of: name) { _, _ in store.message = nil }
                    }
                    Text("Email").font(.headline)
                    TextField("you@example.com", text: $email)
                        .autocorrectionDisabled()
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.emailAddress)
                        .textContentType(mode == .login ? .username : .emailAddress)
                        #endif
                        .sbField()
                        .accessibilityIdentifier("accountEmail")
                        .focused($focused, equals: .email)
                        .submitLabel(mode == .login || mode == .signup ? .next : .send)
                        .onSubmit {
                            if mode == .login || mode == .signup { focused = .password }
                            else { Task { await submit() } }
                        }
                        .onChange(of: email) { _, _ in
                            notice = ""
                            store.message = nil
                        }
                    if mode == .login || mode == .signup {
                        Text("Password").font(.headline)
                        SecureField("Password", text: $password)
                            #if os(iOS)
                            .textContentType(mode == .login ? .password : .newPassword)
                            #endif
                            .sbField()
                            .accessibilityIdentifier("accountPassword")
                            .focused($focused, equals: .password)
                            .submitLabel(.go)
                            .onSubmit { Task { await submit() } }
                            .onChange(of: password) { _, _ in store.message = nil }
                        if mode == .signup {
                            Text("At least 6 characters, including an uppercase letter and a number.")
                                .font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                    if let error = store.message {
                        HStack(alignment: .firstTextBaseline, spacing: 10) {
                            Image(systemName: "exclamationmark.circle.fill")
                                .foregroundStyle(Color.sbRed).accessibilityHidden(true)
                            Text(error).font(.callout.weight(.medium)).fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(14)
                        .background(Color.sbRed.opacity(0.14), in: RoundedRectangle(cornerRadius: 14))
                    } else if !notice.isEmpty {
                        Label(notice, systemImage: "envelope.fill")
                            .font(.subheadline).accessibilityElement(children: .combine)
                    }
                    Button(store.busy ? "Please wait…" : submitTitle) { Task { await submit() } }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityIdentifier("accountSubmit")
                        .disabled(!valid)
                    if mode == .login {
                        next("Forgot password?", .reset)
                        next("Resend confirmation email", .confirm)
                        next("Create account", .signup)
                    } else {
                        next("Back to log in", .login)
                    }
                }
                .padding(20)
                .disabled(store.busy)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.sbBlack.ignoresSafeArea())
            .navigationTitle(mode.rawValue)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", action: close).disabled(store.busy)
                }
            }
        }
    }

    private func next(_ title: String, _ newMode: AccountMode) -> some View {
        Button(title) {
            focused = nil
            store.message = nil
            password = ""
            notice = ""
            mode = newMode
        }.buttonStyle(SecondaryButtonStyle())
    }

    private func submit() async {
        guard valid, !store.busy else { return }
        focused = nil
        store.message = nil
        notice = ""
        switch mode {
        case .login:
            if await store.signIn(email: address, password: password) { password = "" }
        case .signup:
            guard let active = await store.signUp(name: name, email: address, password: password) else { return }
            password = ""
            if !active {
                mode = .confirm
                notice = "Check \(address) for a link. If you already confirmed, log in instead."
            }
        case .confirm:
            if await store.resendConfirmation(email: address) {
                notice = "If your account is awaiting confirmation, check \(address) for the newest link."
            }
        case .reset:
            if await store.resetPassword(email: address) {
                notice = "If there’s an account for \(address), check your email for a reset link."
            }
        }
    }
}

struct ProfileView: View {
    let profile: Profile
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var deleting = false
    @State private var password = ""
    @State private var confirmation = ""
    @State private var confirmingDelete = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Wordmark()
                    let current = store.snapshot?.profile ?? profile
                    Text(current.display_name).font(.largeTitle.bold())
                    Text("@\(current.handle)").foregroundStyle(.secondary)
                    if !current.bio.isEmpty { Text(current.bio) }
                    Divider()
                    if deleting {
                        deletion
                    } else {
                        NavigationLink {
                            EditProfileView(profile: current)
                        } label: {
                            Label("Edit profile", systemImage: "pencil")
                        }.buttonStyle(SecondaryButtonStyle())
                        Button("Log out") { Task { await store.signOut() } }
                            .buttonStyle(SecondaryButtonStyle())
                        Button(role: .destructive) {
                            deleting = true
                        } label: {
                            Text("Delete account").frame(maxWidth: .infinity, minHeight: 52)
                        }
                    }
                }
                .padding(20)
                .disabled(store.busy)
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Color.sbBlack.ignoresSafeArea())
            .navigationTitle("Profile")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }.disabled(store.busy)
                }
            }
        }
        .interactiveDismissDisabled(store.busy)
        .storeAlert()
    }

    private var deletion: some View {
        Group {
            Text("Delete your account?").font(.title2.bold())
            Text("This permanently removes your login, profile, friendships and comments. Other players keep shared bets and settlement history under a deleted player label.")
            Text("Finish active bets and settle outstanding credits first.").foregroundStyle(.secondary)
            SecureField("Current SideBet password", text: $password)
                #if os(iOS)
                .textContentType(.password)
                #endif
                .sbField()
            TextField("Type DELETE to confirm", text: $confirmation)
                .autocorrectionDisabled()
                #if os(iOS)
                .textInputAutocapitalization(.characters)
                #endif
                .sbField()
            Button("Keep my account") {
                password = ""
                confirmation = ""
                deleting = false
            }.buttonStyle(SecondaryButtonStyle())
            Button("Delete permanently") { confirmingDelete = true }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(confirmation != "DELETE" || password.isEmpty)
                .confirmationDialog("Permanently delete \(store.snapshot?.profile.display_name ?? profile.display_name)?", isPresented: $confirmingDelete, titleVisibility: .visible) {
                    Button("Delete account", role: .destructive) {
                        guard confirmation == "DELETE", !password.isEmpty, !store.busy else { return }
                        Task {
                            _ = await store.deleteAccount(password: password)
                            password = ""
                            confirmation = ""
                        }
                    }
                    Button("Cancel", role: .cancel) {}
                } message: {
                    Text("This cannot be undone.")
                }
        }
    }
}

private struct EditProfileView: View {
    let profile: Profile
    @EnvironmentObject private var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var handle: String
    @State private var bio: String

    init(profile: Profile) {
        self.profile = profile
        _name = State(initialValue: profile.display_name)
        _handle = State(initialValue: profile.handle)
        _bio = State(initialValue: profile.bio)
    }

    private var cleanName: String { name.split(whereSeparator: \.isWhitespace).joined(separator: " ") }
    private var username: String {
        let value = handle.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return value.hasPrefix("@") ? String(value.dropFirst()) : value
    }

    private var validName: Bool { (1...60).contains(cleanName.unicodeScalars.count) }
    private var validHandle: Bool { username.range(of: #"^[a-z0-9_]{3,32}$"#, options: .regularExpression) != nil }
    private var canSave: Bool {
        validName && validHandle && bio.unicodeScalars.count <= 240
        && (cleanName != profile.display_name || username != profile.handle || bio != profile.bio)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("Display name").font(.headline)
                TextField("Your name", text: $name)
                    .accessibilityLabel("Display name")
                    .sbField()
                if !validName { Text("Use 1–60 characters.").foregroundStyle(Color.sbRed) }
                Text("Username").font(.headline)
                TextField("Choose a username", text: $handle)
                    .autocorrectionDisabled()
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .accessibilityLabel("Username")
                    .sbField()
                Text("Friends can find you by your @username. Use 3–32 letters, numbers or underscores.")
                    .font(.subheadline).foregroundStyle(validHandle ? Color.secondary : Color.sbRed)
                Text("Bio (optional)").font(.headline)
                TextField("What’s your game?", text: $bio, axis: .vertical)
                    .lineLimit(2...5).accessibilityLabel("Bio").sbField()
                Text("\(bio.unicodeScalars.count)/240")
                    .font(.footnote).foregroundStyle(bio.unicodeScalars.count > 240 ? Color.sbRed : Color.secondary)
                Button("Save profile") {
                    guard canSave, !store.busy else { return }
                    let fields = ["display_name": cleanName, "handle": username,
                                  "bio": bio.trimmingCharacters(in: .whitespacesAndNewlines),
                                  "avatar_color": profile.avatar_color]
                    Task { if await store.perform("update_profile", fields) { dismiss() } }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!canSave)
            }
            .padding(20).disabled(store.busy)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color.sbBlack.ignoresSafeArea())
        .navigationTitle("Edit profile")
        .interactiveDismissDisabled(store.busy)
    }
}
