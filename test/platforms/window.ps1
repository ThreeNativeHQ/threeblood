# Real input for test/platforms.mjs window on Windows: focus | key <letter> | click | close
param([string]$step, [string]$key)
Add-Type @'
using System; using System.Runtime.InteropServices;
public struct Box { public int left, top, right, bottom; }
public static class User {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr window, int how);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Box box);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint code, uint type);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr a, IntPtr b);
}
'@
$window = (Get-Process threeblood-host).MainWindowHandle
if ($window -eq [IntPtr]::Zero) { throw 'threeblood-host has no window' }
$none = [UIntPtr]::Zero
switch ($step) {
  'focus' { [void][User]::ShowWindow($window, 9); [void][User]::SetForegroundWindow($window); Start-Sleep -Milliseconds 500 }
  'key' {
    $code = [byte][char]$key; $scan = [byte][User]::MapVirtualKey($code, 0)
    [User]::keybd_event($code, $scan, 0, $none); Start-Sleep -Milliseconds 50; [User]::keybd_event($code, $scan, 2, $none)
  }
  'click' {
    $box = New-Object Box; [void][User]::GetWindowRect($window, [ref]$box)
    $x = [int](($box.left + $box.right) / 2); $y = [int](($box.top + $box.bottom) / 2)
    [void][User]::SetCursorPos($x, $y); [User]::mouse_event(1, 3, 3, 0, $none); Start-Sleep -Milliseconds 100
    [User]::mouse_event(2, 0, 0, 0, $none); Start-Sleep -Milliseconds 50; [User]::mouse_event(4, 0, 0, 0, $none)
  }
  'close' { [void][User]::PostMessage($window, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
}
