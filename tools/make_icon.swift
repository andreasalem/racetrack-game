// Draws the Racetrack icon (1024 x 1024 PNG).
// Run: swift tools/make_icon.swift <output.png>
import AppKit

let size: CGFloat = 1024
let out = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon-1024.png"
let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size), bitsPerSample: 8,
                           samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
let g = NSGraphicsContext.current!.cgContext
// flip so y grows downwards, like the game
g.translateBy(x: 0, y: size); g.scaleBy(x: 1, y: -1)

func rgb(_ hex: UInt32, _ a: CGFloat = 1) -> CGColor {
  CGColor(red: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255, blue: CGFloat(hex & 255) / 255, alpha: a)
}

// background
let bg = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: [rgb(0x2a2a62), rgb(0x12122a)] as CFArray, locations: [0, 1])!
g.drawLinearGradient(bg, start: CGPoint(x: 0, y: 0), end: CGPoint(x: size, y: size), options: [])

// graph paper
g.setStrokeColor(rgb(0xffffff, 0.07)); g.setLineWidth(3)
var v: CGFloat = 0
while v <= size { g.move(to: CGPoint(x: v, y: 0)); g.addLine(to: CGPoint(x: v, y: size)); g.move(to: CGPoint(x: 0, y: v)); g.addLine(to: CGPoint(x: size, y: v)); v += 64 }
g.strokePath()

// the road: a big bend
let road = CGMutablePath()
road.move(to: CGPoint(x: -220, y: 820))
road.addCurve(to: CGPoint(x: 1300, y: 160), control1: CGPoint(x: 240, y: 1060), control2: CGPoint(x: 800, y: 60))
g.setLineCap(.butt)
g.addPath(road); g.setStrokeColor(rgb(0xffffff)); g.setLineWidth(380); g.strokePath()
g.addPath(road); g.setStrokeColor(rgb(0xe8413c)); g.setLineWidth(380); g.setLineDash(phase: 0, lengths: [48, 48]); g.strokePath()
g.setLineDash(phase: 0, lengths: [])
g.addPath(road); g.setStrokeColor(rgb(0x4b4f5a)); g.setLineWidth(330); g.strokePath()

// chequered finish line across the road, near the top right
g.saveGState()
g.translateBy(x: 820, y: 300); g.rotate(by: -0.62)
let sq: CGFloat = 40
for i in -4..<4 { for j in 0..<2 {
  g.setFillColor((i + j) % 2 == 0 ? rgb(0xffffff) : rgb(0x111111))
  g.fill(CGRect(x: CGFloat(j) * sq - sq, y: CGFloat(i) * sq, width: sq, height: sq))
} }
g.restoreGState()

// two racing lines of grid points, getting faster
func trail(_ pts: [CGPoint], _ color: UInt32) {
  g.setStrokeColor(rgb(color, 0.85)); g.setLineWidth(18); g.setLineJoin(.round)
  g.move(to: pts[0]); for p in pts.dropFirst() { g.addLine(to: p) }; g.strokePath()
  g.setFillColor(rgb(color))
  for p in pts.dropLast() { g.fillEllipse(in: CGRect(x: p.x - 20, y: p.y - 20, width: 40, height: 40)) }
}
func car(_ p: CGPoint, _ angle: CGFloat, _ color: UInt32) {
  g.saveGState(); g.translateBy(x: p.x, y: p.y); g.rotate(by: angle)
  g.setFillColor(rgb(0x000000, 0.35)); g.addPath(CGPath(roundedRect: CGRect(x: -88, y: -46, width: 176, height: 104), cornerWidth: 36, cornerHeight: 36, transform: nil)); g.fillPath()
  g.setFillColor(rgb(0x15151c))
  for (x, y) in [(-62.0, -60.0), (34.0, -60.0), (-62.0, 40.0), (34.0, 40.0)] { g.fill(CGRect(x: x, y: y, width: 40, height: 20)) }
  g.setFillColor(rgb(color)); g.addPath(CGPath(roundedRect: CGRect(x: -90, y: -52, width: 180, height: 104), cornerWidth: 36, cornerHeight: 36, transform: nil)); g.fillPath()
  g.setStrokeColor(rgb(0xffffff)); g.setLineWidth(10); g.addPath(CGPath(roundedRect: CGRect(x: -90, y: -52, width: 180, height: 104), cornerWidth: 36, cornerHeight: 36, transform: nil)); g.strokePath()
  g.setFillColor(rgb(0x141828, 0.9)); g.addPath(CGPath(roundedRect: CGRect(x: 6, y: -34, width: 44, height: 68), cornerWidth: 12, cornerHeight: 12, transform: nil)); g.fillPath()
  g.restoreGState()
}
trail([CGPoint(x: 64, y: 832), CGPoint(x: 128, y: 832), CGPoint(x: 256, y: 768), CGPoint(x: 384, y: 640), CGPoint(x: 512, y: 512), CGPoint(x: 640, y: 384)], 0xff4d4d)
trail([CGPoint(x: 64, y: 960), CGPoint(x: 128, y: 960), CGPoint(x: 256, y: 896), CGPoint(x: 384, y: 768), CGPoint(x: 512, y: 640)], 0x4d8dff)
car(CGPoint(x: 512, y: 640), -0.785, 0x4d8dff)
car(CGPoint(x: 640, y: 384), -0.785, 0xff4d4d)

NSGraphicsContext.restoreGraphicsState()
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print("wrote \(out)")
