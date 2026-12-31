import AVFoundation
import SwiftUI
import UIKit

/// How the phone connects to a computer: where the computer shows its QR
/// code, the scanner for it, and the other ways, with `address` filled in
/// where the computer was paired before.
struct ConnectView: View {
    var address: String? = nil
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                VStack(spacing: 0) {
                    VStack(spacing: 0) {
                        Image("Owl")
                            .renderingMode(.template)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 60, height: 60)
                            .foregroundStyle(Theme.foreground)
                        Text(store.t("phone.whereToPair"))
                            .font(.system(size: 20, weight: .semibold))
                            .lineSpacing(8)
                            .multilineTextAlignment(.center)
                            .foregroundStyle(Theme.foreground)
                            .padding(.top, 24)
                            .padding(.bottom, 32)
                        if geo.size.height >= 600 {
                            PairingPictureView()
                        }
                    }
                    .padding(.vertical, 16)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)

                    PillButton(label: store.t("phone.scanQrCode"), icon: "scan-qr-code") {
                        scan()
                    }
                    OtherWayButton(label: store.t("phone.otherWays")) {
                        router.pairRequest = PairRequest(link: nil, address: address)
                    }
                }
                .frame(maxWidth: 420)
                .frame(minHeight: geo.size.height)
                .padding(.horizontal, 24)
                .padding(.bottom, 4)
                .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Theme.background)
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
    }

    private func openSettings() {
        if let url = URL(string: UIApplication.openSettingsURLString) {
            UIApplication.shared.open(url)
        }
    }

    private func scan() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            router.scanOpen = true
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { granted in
                DispatchQueue.main.async {
                    Task { @MainActor in
                        if granted {
                            router.scanOpen = true
                        } else {
                            openSettings()
                        }
                    }
                }
            }
        default:
            openSettings()
        }
    }
}
