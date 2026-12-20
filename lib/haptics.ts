// iOS Safari/WebView has never implemented the Vibration API, so this is a
// silent no-op there — Android is the only place it currently does anything.
export function tapHaptic(): void {
  if (typeof navigator !== "undefined" && navigator.vibrate) {
    navigator.vibrate(10);
  }
}
