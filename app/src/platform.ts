// One flag for the few places the phone build behaves differently: no
// overlay windows, no tray, no hotkeys, no autostart, bottom navigation.
export const IS_MOBILE = /Android|iPhone|iPad/i.test(navigator.userAgent);
