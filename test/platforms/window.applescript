-- Real input for test/platforms.mjs window on macOS: focus | key <letter> | click | close
on run argv
	tell application "System Events" to tell process "threeblood-host"
		set theStep to item 1 of argv
		if theStep is "focus" then
			set frontmost to true
			delay 0.5
		else if theStep is "key" then
			-- The letters as key codes, so the keyboard layout does not matter: R is 15 and S is 1.
			if item 2 of argv is "R" then key code 15
			if item 2 of argv is "S" then key code 1
		else if theStep is "click" then
			set {x, y} to position of window 1
			set {w, h} to size of window 1
			do shell script "swift test/platforms/click.swift " & (x + w div 2) & " " & (y + h div 2)
		else if theStep is "close" then
			click (first button of window 1 whose subrole is "AXCloseButton")
		end if
	end tell
end run
