import SwiftUI

extension Color {
    static let sbRed = Color(red: 1, green: 0.23, blue: 0.27)
    static let sbPanel = Color(red: 0.095, green: 0.095, blue: 0.115)
    static let sbBlack = Color(red: 0.035, green: 0.035, blue: 0.045)
}

struct PrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(.white)
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(LinearGradient(colors: [Color(red: 0.96, green: 0.14, blue: 0.19),
                                                Color(red: 0.83, green: 0.07, blue: 0.14)],
                                       startPoint: .topLeading, endPoint: .bottomTrailing),
                        in: RoundedRectangle(cornerRadius: 17, style: .continuous))
            .contentShape(Rectangle())
            .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.72 : 1)
    }
}

struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.headline).foregroundStyle(.white)
            .padding(.horizontal, 10).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(.white.opacity(configuration.isPressed ? 0.19 : 0.085),
                        in: RoundedRectangle(cornerRadius: 15, style: .continuous))
            .contentShape(Rectangle())
            .opacity(enabled ? 1 : 0.45)
    }
}

struct Wordmark: View {
    var body: some View {
        HStack(spacing: 8) {
            SideMark().fill(Color.sbRed).frame(width: 31, height: 29)
            Text("SIDEBET").font(.system(size: 23, weight: .black).italic()).tracking(-1.3)
        }.accessibilityElement(children: .ignore).accessibilityLabel("SideBet")
    }
}

// The same silhouette as public/favicon.svg.
struct SideMark: Shape {
    func path(in rect: CGRect) -> Path {
        let points: [(CGFloat,CGFloat)] = [(12,2),(43,2),(37,11),(15,11),(12,16),(35,16),(40,22),
                                         (30,38),(0,38),(6,29),(27,29),(30,24),(7,24),(2,18)]
        var path = Path()
        path.addLines(points.map { CGPoint(x: rect.minX + $0.0 * rect.width / 44,
                                           y: rect.minY + $0.1 * rect.height / 40) })
        path.closeSubpath()
        return path
    }
}

struct SportCover: View {
    let sport: String
    var body: some View {
        Group {
            if let path = Bundle.main.path(forResource: sport + "-sm", ofType: "webp") {
                #if os(iOS)
                if let image = UIImage(contentsOfFile: path) {
                    Image(uiImage: image).resizable().scaledToFit()
                }
                #else
                if let image = NSImage(contentsOfFile: path) {
                    Image(nsImage: image).resizable().scaledToFit()
                }
                #endif
            }
        }.accessibilityHidden(true)
    }
}

extension View {
    func sbField() -> some View {
        textFieldStyle(.plain).padding(.horizontal, 16).frame(minHeight: 55)
            .background(Color.sbPanel, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(.white.opacity(0.12)))
    }
    func storeAlert() -> some View { modifier(StoreAlert()) }
}

private struct StoreAlert: ViewModifier {
    @EnvironmentObject var store: AppStore
    func body(content: Content) -> some View {
        content.alert("SideBet", isPresented: Binding(get: { store.message != nil }, set: {
            if !$0 { store.message = nil }
        })) { Button("OK", role: .cancel) {} } message: { Text(store.message ?? "") }
    }
}
