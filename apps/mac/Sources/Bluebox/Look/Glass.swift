import SwiftUI

/// The only place that names a glass type. Glass is for what floats: the switch, the bar, the panel, the pill, the toast.
private struct Glassy<Form: InsettableShape>: ViewModifier {
    let form: Form
    let isLive: Bool
    let floatsOverApps: Bool
    @Environment(\.drawnGlass) private var isDrawn
    @Environment(\.accessibilityReduceTransparency) private var isSolid
    @Environment(\.colorScheme) private var scheme

    func body(content: Content) -> some View {
        if #available(macOS 26, *), !isDrawn, !isSolid {
            // Glass of a window that is not in front turns dull, so what floats over other apps brings its own tint.
            let glass: Glass = floatsOverApps ? .regular.tint(Ink.floatTint.of(scheme)) : .regular
            content.glassEffect(isLive ? glass.interactive() : glass, in: form)
        } else {
            content
                .background { form.fill(floatsOverApps ? Ink.floating : Ink.bar).shadow(color: Ink.shadow.of(scheme), radius: 20, y: 11) }
                .overlay { form.strokeBorder(LinearGradient(colors: [Ink.barRim.of(scheme).opacity(1), Ink.barRim.of(scheme).opacity(0.55)], startPoint: .top, endPoint: .bottom), lineWidth: 1).allowsHitTesting(false) }
        }
    }
}

/// Several bodies of glass that flow into each other.
struct GlassGroup<Content: View>: View {
    var spacing = 8.0
    @ViewBuilder let content: Content

    var body: some View {
        if #available(macOS 26, *) { GlassEffectContainer(spacing: spacing) { content } } else { content }
    }
}

private struct SameGlass: ViewModifier {
    let id: String
    let space: Namespace.ID

    func body(content: Content) -> some View {
        if #available(macOS 26, *) { content.glassEffectID(id, in: space).glassEffectTransition(.matchedGeometry) } else { content.matchedGeometryEffect(id: id, in: space, properties: .position) }
    }
}

private struct SoftEdges: ViewModifier {
    let top: Double
    let bottom: Double

    func body(content: Content) -> some View {
        content.mask {
            VStack(spacing: 0) {
                LinearGradient(colors: [.clear, .black], startPoint: .top, endPoint: .bottom).frame(height: 52).padding(.top, top)
                Rectangle()
                LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom).frame(height: 60).padding(.bottom, bottom)
            }
        }
    }
}

extension View {
    func glass(in form: some InsettableShape, isLive: Bool = false, floatsOverApps: Bool = false) -> some View { modifier(Glassy(form: form, isLive: isLive, floatsOverApps: floatsOverApps)) }
    func sameGlass(_ id: String, _ space: Namespace.ID) -> some View { modifier(SameGlass(id: id, space: space)) }
    /// Lists go out softly under the switch and under the bar.
    func softEdges(top: Double, bottom: Double) -> some View { modifier(SoftEdges(top: top, bottom: bottom)) }
}
