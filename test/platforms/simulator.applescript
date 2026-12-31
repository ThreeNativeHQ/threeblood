-- A touch in the middle of the iOS simulator, for test/platforms.mjs touch.
tell application "Simulator" to activate
delay 1
tell application "System Events" to tell process "Simulator"
	set {x, y} to position of window 1
	set {w, h} to size of window 1
end tell
do shell script "swift test/platforms/click.swift " & (x + w div 2) & " " & (y + h div 2)
