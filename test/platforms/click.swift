// A pointer move and a click at a place of the screen, for window.applescript.
import CoreGraphics
import Foundation
let place = CGPoint(x: Double(CommandLine.arguments[1])!, y: Double(CommandLine.arguments[2])!)
for kind: CGEventType in [.mouseMoved, .leftMouseDown, .leftMouseUp] {
    CGEvent(mouseEventSource: nil, mouseType: kind, mouseCursorPosition: place, mouseButton: .left)!.post(tap: .cghidEventTap)
    usleep(100000)
}
