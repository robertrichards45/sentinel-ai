# What wakes Alice on iOS, and what can't

Alice is installed with Sideloadly as an ordinary iOS app. iOS decides when any app may run or listen, so these are the real limits. Alice should never promise more than this, in the app or out loud.

## Ways to start Alice

| Way | Works when | Notes |
| --- | --- | --- |
| Open the app | Always | The app itself, or a Home screen icon. |
| "Hey Alice" | Alice is open, or in the background with Hey Alice on | Uses Apple's on-device speech recognition with the phone's microphone. Nothing leaves the phone until Alice wakes. |
| `alice://talk` link | Always, including after Alice was closed | Use it from a Siri Shortcut ("Hey Siri, Alice"), the Action Button or Back Tap. iOS opens Alice, then she listens. |
| Glasses button | Glasses connected and Alice in the background | Bluetooth (`bluetooth-central` background mode) can wake Alice while she is suspended. |

## What iOS does not allow

- **No listening after Alice is closed.** If you swipe Alice away, or iOS ends her to free memory, "Hey Alice" stops until you open her again or use the `alice://talk` link. No App Store or sideloaded app can listen for a custom wake word while it is fully closed. Only Siri can.
- **Background listening needs running audio.** iOS suspends a background app unless its audio is active. Alice keeps Hey Alice alive by playing inaudible silence in the same audio session as the microphone (`src/keepAlive.ts`). A phone call, another app taking the audio session, or Low Power Mode can still end it. Alice turns it off for that session if it causes an interruption.
- **Recognition restarts about once a minute.** iOS ends each speech recognition session, and Alice restarts it (`src/wakeWord.ts`). A wake word said during the short gap can be missed.
- **The orange microphone dot stays on** while Hey Alice is listening. iOS shows it for every app that uses the microphone, and it can't be hidden.
- **Battery.** Continuous on-device recognition uses noticeably more battery than leaving Hey Alice off.
- **Widgets can't listen.** A Home screen or Lock Screen widget can only open Alice. It can't run her voice in place.
- **Free Apple ID installs expire after 7 days.** When the install expires iOS won't open Alice at all, by any of the ways above, until it is reinstalled or refreshed with Sideloadly.

## How Alice should describe this

When asked whether she is always listening, Alice says she listens for "Hey Alice" while she is open or running in the background, that iOS stops this if she is closed, and that a Siri Shortcut, the Action Button or Back Tap can start her from anywhere.
