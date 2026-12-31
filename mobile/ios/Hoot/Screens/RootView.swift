import SwiftUI

/// The root of the app: the paired computer's home, or how to connect before pairing.
struct RootView: View {
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router

    var body: some View {
        @Bindable var router = router
        @Bindable var store = store
        let _ = store.tick
        NavigationStack(path: $router.path) {
            Group {
                if let active = store.app.activeComputer {
                    HomeView(computerId: active.id)
                } else {
                    ConnectView(address: nil)
                }
            }
            .navigationDestination(for: Router.Route.self) { route in
                switch route {
                case .connect(let address):
                    ConnectView(address: address)
                case .session(let computerId, let sessionId):
                    SessionView(computerId: computerId, sessionId: sessionId)
                }
            }
        }
        .tint(Theme.foreground)
        .background(Theme.background)
        .sheet(item: $router.pairRequest, onDismiss: { router.pairRequest = nil }) { request in
            PairSheet(request: request)
        }
        .fullScreenCover(isPresented: $router.scanOpen) {
            ScanView()
        }
        .alert(item: $store.alertItem) { alert in
            Alert(
                title: Text(alert.title),
                message: alert.message.map { Text($0) },
                dismissButton: .default(Text("OK"))
            )
        }
        .confirmationDialog(
            "",
            isPresented: Binding(
                get: { store.choices != nil },
                set: { if !$0 { store.choices = nil } }
            ),
            titleVisibility: .hidden,
            presenting: store.choices
        ) { request in
            ForEach(Array(request.options.enumerated()), id: \.offset) { index, option in
                Button(option) {
                    let pick = request.pick
                    store.choices = nil
                    pick(index)
                }
            }
        }
    }
}
