import SwiftUI

@main
struct HootApp: App {
    @State private var store = HootStore()
    @State private var router = Router()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(router)
                .onOpenURL { url in
                    router.handle(url: url)
                }
                .task {
                    store.engine.setLocales(preferredLocales: store.platform.preferredLocales())
                }
        }
        .onChange(of: scenePhase) { _, phase in
            switch phase {
            case .active:
                store.engine.setActive(active: true)
                store.engine.focusedAll()
                store.engine.setLocales(preferredLocales: store.platform.preferredLocales())
            case .background:
                store.engine.setActive(active: false)
            default:
                break
            }
        }
    }
}
