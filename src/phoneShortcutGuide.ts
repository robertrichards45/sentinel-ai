/** One-time setup for iPhone settings by voice. Apps can't change system settings themselves; Apple's Shortcuts can,
 *  and Alice sends it one plain command like "appearance dark" or "wifi off". */
export const PHONE_SHORTCUT_STEPS = `Set up once (about 5 minutes) in the Shortcuts app:

1. Tap + to make a new shortcut. Name it exactly: Alice Phone
2. Add "Split Text". Set it to split "Shortcut Input" by Spaces.
3. Add "Get Item from List" → First Item (this is the setting). Add another → Last Item (this is the value).
4. For each setting you want, add an "If" block: If First Item is <setting>, then the action:
   • appearance → Set Appearance (Dark if Last Item is dark, Light if light)
   • wifi → Set Wi-Fi (On/Off from Last Item)
   • bluetooth → Set Bluetooth
   • low_power → Set Low Power Mode
   • airplane → Set Airplane Mode
   • cellular → Set Cellular Data
   • silent → Set Silent Mode
   • flashlight → Set Flashlight
   • night_shift → Set Night Shift
   • true_tone → Set True Tone
   • hotspot → Set Personal Hotspot
   • brightness → Set Brightness to Last Item %
   • volume → Set Volume to Last Item %
   • focus → Set Focus (Last Item; "off" turns Focus off)
   • wallpaper → Set Wallpaper (pick your rotation)
5. Turn off "Show When Run" in the shortcut's settings.

Then say things like "Alice, dark mode", "turn off Wi-Fi", "brightness 40", "work focus on".
iOS shows Shortcuts for a moment while it runs, then comes back.`;
