import AVFoundation
import SwiftUI
import UIKit

private let retrySameCodeSeconds: TimeInterval = 3
private let scanFrameShare: CGFloat = 0.62
private let scanFrameMax: CGFloat = 300
private let scanCornerRadius: CGFloat = 24
private let scanCornerLine: CGFloat = 28

/// The live camera preview.
final class CameraPreviewView: UIView {
    override class var layerClass: AnyClass {
        AVCaptureVideoPreviewLayer.self
    }

    var previewLayer: AVCaptureVideoPreviewLayer {
        layer as! AVCaptureVideoPreviewLayer
    }
}

/// Runs the camera session and reports QR codes it reads.
final class ScanController: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "dev.hootcode.mobile.scan")
    private var configured = false
    var onCode: ((String) -> Void)?

    func start() {
        queue.async { [weak self] in
            guard let self else { return }
            if !self.configured {
                guard
                    let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                        ?? AVCaptureDevice.default(for: .video),
                    let input = try? AVCaptureDeviceInput(device: device),
                    self.session.canAddInput(input)
                else { return }
                self.session.beginConfiguration()
                self.session.addInput(input)
                let output = AVCaptureMetadataOutput()
                if self.session.canAddOutput(output) {
                    self.session.addOutput(output)
                    output.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
                    if output.availableMetadataObjectTypes.contains(.qr) {
                        output.metadataObjectTypes = [.qr]
                    }
                }
                self.session.commitConfiguration()
                self.configured = true
            }
            if !self.session.isRunning {
                self.session.startRunning()
            }
        }
    }

    func stop() {
        queue.async { [weak self] in
            guard let self else { return }
            if self.session.isRunning {
                self.session.stopRunning()
            }
        }
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        for object in metadataObjects {
            if let readable = object as? AVMetadataMachineReadableCodeObject,
                readable.type == .qr,
                let code = readable.stringValue
            {
                onCode?(code)
                return
            }
        }
    }
}

private struct CameraPreview: UIViewRepresentable {
    let session: AVCaptureSession

    func makeUIView(context: Context) -> CameraPreviewView {
        let view = CameraPreviewView()
        view.previewLayer.session = session
        view.previewLayer.videoGravity = .resizeAspectFill
        return view
    }

    func updateUIView(_ view: CameraPreviewView, context: Context) {}
}

private func windowInsets() -> UIEdgeInsets {
    UIApplication.shared.connectedScenes
        .compactMap { $0 as? UIWindowScene }
        .flatMap(\.windows)
        .first(where: \.isKeyWindow)?
        .safeAreaInsets ?? .zero
}

/// The scanner: the camera all over the page, which pairs the phone with the
/// computer whose QR code it sees. Any other QR code is passed over.
struct ScanView: View {
    @Environment(HootStore.self) private var store
    @Environment(Router.self) private var router
    @State private var model = PairingModel()
    @State private var controller = ScanController()
    @State private var lastFailed: (data: String, at: Date)?

    private func scanned(_ data: String) {
        guard store.engine.pairingLinkAddress(link: data) != nil else { return }
        if model.pairing { return }
        if let last = lastFailed, last.data == data, Date().timeIntervalSince(last.at) < retrySameCodeSeconds {
            return
        }
        Task {
            let error = await model.run(router: router) {
                await store.engine.pairByLink(link: data)
            }
            if error != nil {
                lastFailed = (data, Date())
            }
        }
    }

    var body: some View {
        GeometryReader { geo in
            let width = geo.size.width
            let height = geo.size.height
            let size = min(min(width, height) * scanFrameShare, scanFrameMax)
            let insets = windowInsets()
            ZStack {
                Color.black
                CameraPreview(session: controller.session)
                FrameOverlay()
                    .allowsHitTesting(false)
                if model.pairing {
                    SpinnerView(size: 32, color: .white)
                        .frame(width: size, height: size)
                        .background(Color.black.opacity(0.6))
                        .clipShape(RoundedRectangle(cornerRadius: scanCornerRadius, style: .continuous))
                }
                if let problem = model.problem {
                    Text(store.engine.pairErrorText(error: problem.error, address: problem.address))
                        .font(.system(size: 15))
                        .lineSpacing(5)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.white)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .frame(maxWidth: width * 0.85)
                        .background(Color.black.opacity(0.7))
                        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                        .frame(maxHeight: .infinity, alignment: .top)
                        .padding(.top, (height + size) / 2 + 20)
                }
                Button {
                    router.scanOpen = false
                } label: {
                    IconView(name: "x", size: 22, color: .white)
                        .frame(width: 44, height: 44)
                        .background(Color(red: 60 / 255, green: 60 / 255, blue: 62 / 255).opacity(0.7))
                        .clipShape(Circle())
                }
                .buttonStyle(PressableStyle(opacity: 0.6))
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                .padding(.leading, insets.left + 16)
                .padding(.top, insets.top + 8)
            }
            .frame(width: width, height: height)
        }
        .ignoresSafeArea()
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .onAppear {
            controller.onCode = { data in
                scanned(data)
            }
            controller.start()
        }
        .onDisappear {
            controller.stop()
        }
    }
}

/// The frame a QR code is held in: darker outside, corners inside.
private struct FrameOverlay: View {
    var body: some View {
        Canvas { context, size in
            let side = min(min(size.width, size.height) * scanFrameShare, scanFrameMax)
            let left = (size.width - side) / 2
            let top = (size.height - side) / 2
            let right = left + side
            let bottom = top + side
            let r = scanCornerRadius
            let reach = r + scanCornerLine

            var mask = Path(CGRect(x: 0, y: 0, width: size.width, height: size.height))
            mask.addRoundedRect(
                in: CGRect(x: left, y: top, width: side, height: side),
                cornerSize: CGSize(width: r, height: r)
            )
            context.fill(mask, with: .color(Color.black.opacity(0.45)), style: FillStyle(eoFill: true))

            var corners = Path()
            func arc(_ center: CGPoint, from start: CGFloat, to end: CGFloat) {
                let steps = 12
                for step in 1...steps {
                    let angle = start + (end - start) * CGFloat(step) / CGFloat(steps)
                    corners.addLine(to: CGPoint(x: center.x + r * cos(angle), y: center.y + r * sin(angle)))
                }
            }
            // Top left.
            corners.move(to: CGPoint(x: left, y: top + reach))
            corners.addLine(to: CGPoint(x: left, y: top + r))
            arc(CGPoint(x: left + r, y: top + r), from: .pi, to: 1.5 * .pi)
            corners.addLine(to: CGPoint(x: left + reach, y: top))
            // Top right.
            corners.move(to: CGPoint(x: right - reach, y: top))
            corners.addLine(to: CGPoint(x: right - r, y: top))
            arc(CGPoint(x: right - r, y: top + r), from: 1.5 * .pi, to: 2 * .pi)
            corners.addLine(to: CGPoint(x: right, y: top + reach))
            // Bottom right.
            corners.move(to: CGPoint(x: right, y: bottom - reach))
            corners.addLine(to: CGPoint(x: right, y: bottom - r))
            arc(CGPoint(x: right - r, y: bottom - r), from: 0, to: 0.5 * .pi)
            corners.addLine(to: CGPoint(x: right - reach, y: bottom))
            // Bottom left.
            corners.move(to: CGPoint(x: left + reach, y: bottom))
            corners.addLine(to: CGPoint(x: left + r, y: bottom))
            arc(CGPoint(x: left + r, y: bottom - r), from: 0.5 * .pi, to: .pi)
            corners.addLine(to: CGPoint(x: left, y: bottom - reach))
            context.stroke(corners, with: .color(.white), style: StrokeStyle(lineWidth: 4, lineCap: .round))
        }
    }
}
