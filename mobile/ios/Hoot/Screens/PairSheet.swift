import SwiftUI

private func isCodeError(_ error: String?) -> Bool {
    error == "wrong-code" || error == "expired" || error == "locked"
}

/// The ways to pair without the scanner: by the link a computer shows, or by
/// its address and the code it shows.
struct PairSheet: View {
    let request: PairRequest
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router
    @State private var model = PairingModel()

    var body: some View {
        let liveLink = router.pairRequest?.link ?? request.link ?? ""
        let known = router.pairRequest?.address ?? request.address ?? ""
        NavigationStack {
            PairingForm(linked: liveLink, known: known, model: model)
                .id("\(liveLink)|\(router.pairRequest?.id.uuidString ?? request.id.uuidString)")
                .navigationTitle(store.t("computers.addComputerButton"))
                .navigationBarTitleDisplayMode(.inline)
        }
    }
}

private struct PairingForm: View {
    let model: PairingModel
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router
    @State private var byLink: Bool
    @State private var link: String
    @State private var address: String
    @State private var code: String = ""
    @FocusState private var linkFocused: Bool
    @FocusState private var addressFocused: Bool
    @FocusState private var codeFocused: Bool

    init(linked: String, known: String, model: PairingModel) {
        self.model = model
        _byLink = State(initialValue: known == "")
        _link = State(initialValue: linked)
        _address = State(initialValue: known)
    }

    private var ready: Bool {
        if byLink {
            return !link.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        return !address.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && store.engine.isPairingCode(text: code)
    }

    private func connect(typed: String? = nil) {
        let currentCode = typed ?? code
        if byLink {
            let trimmed = link.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.isEmpty { return }
            if store.engine.pairingLinkAddress(link: trimmed) == nil {
                model.setProblem(PairingProblem(error: "invalid-link", address: ""))
                return
            }
            Task {
                await model.run(router: router) {
                    await store.engine.pairByLink(link: trimmed)
                }
            }
            return
        }
        let tried = address.trimmingCharacters(in: .whitespacesAndNewlines)
        if tried.isEmpty || !store.engine.isPairingCode(text: currentCode) { return }
        if !store.engine.isValidAddress(text: tried) {
            model.setProblem(PairingProblem(error: "invalid-address", address: tried))
            return
        }
        Task {
            let error = await model.run(router: router) {
                await store.engine.pairByAddress(address: tried, code: currentCode)
            }
            if isCodeError(error) {
                code = ""
                codeFocused = true
            }
        }
    }

    private var fieldBackground: some View {
        RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Theme.field)
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                if byLink {
                    TextField(
                        "",
                        text: $link,
                        prompt: Text("hoot://pair?…").foregroundStyle(Theme.faint)
                    )
                    .font(.system(size: 17))
                    .foregroundStyle(Theme.foreground)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .submitLabel(.go)
                    .focused($linkFocused)
                    .onSubmit { connect() }
                    .padding(.horizontal, 16)
                    .frame(height: 52)
                    .background(fieldBackground)
                    .accessibilityLabel(store.t("computers.pairingLink"))
                } else {
                    TextField(
                        "",
                        text: $address,
                        prompt: Text("192.168.1.20").foregroundStyle(Theme.faint)
                    )
                    .font(.system(size: 17))
                    .foregroundStyle(Theme.foreground)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.numbersAndPunctuation)
                    .submitLabel(.next)
                    .focused($addressFocused)
                    .onSubmit { codeFocused = true }
                    .padding(.horizontal, 16)
                    .frame(height: 52)
                    .background(fieldBackground)
                    .accessibilityLabel(store.t("computers.address"))

                    TextField(
                        "",
                        text: Binding(
                            get: { code },
                            set: { next in
                                let digits = String(next.filter(\.isNumber).prefix(6))
                                if digits == code { return }
                                code = digits
                                if digits.count == 6 {
                                    connect(typed: digits)
                                }
                            }
                        ),
                        prompt: Text("000000").foregroundStyle(Theme.faint)
                    )
                    .font(.system(size: 17).monospacedDigit())
                    .tracking(8)
                    .foregroundStyle(Theme.foreground)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .focused($codeFocused)
                    .padding(.horizontal, 16)
                    .frame(height: 52)
                    .background(fieldBackground)
                    .accessibilityLabel(store.t("computers.pairingCode"))
                }

                if let problem = model.problem {
                    Text(store.engine.pairErrorText(error: problem.error, address: problem.address))
                        .font(.system(size: 14))
                        .foregroundStyle(Theme.destructive)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 4)
                }

                PillButton(
                    label: store.t("computers.connect"),
                    disabled: !ready,
                    busy: model.pairing
                ) {
                    connect()
                }
                OtherWayButton(
                    label: store.t(byLink ? "computers.usePairingCode" : "computers.usePairingLink"),
                    disabled: model.pairing
                ) {
                    byLink.toggle()
                    model.setProblem(nil)
                }
            }
            .padding(20)
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.background)
        .onAppear {
            if byLink {
                if link.isEmpty { linkFocused = true }
            } else if address.isEmpty {
                addressFocused = true
            } else {
                codeFocused = true
            }
        }
    }
}
