# Cadencia has its own visual identity

The first design was derived from an audit of Duolingo's website. It looked
generic, and a borrowed identity cannot be used to market the app. We replaced
it with one built from salsa: the clave rhythm as logo and artwork, and
record-sleeve colour worlds ("sleeves"). See [DESIGN.md](../../DESIGN.md).

**Considered options:** restyling the existing tokens (rejected: the look would
still belong to someone else); illustrated or photographed covers (rejected:
every generated lesson would need artwork, where rhythm shapes are derived from
the lesson number).

**Consequences:** shadcn/ui components stay, restyled through tokens. Fonts are
bundled with the app and preloaded, so the service worker keeps them offline.
The iOS app icon and splash change, which needs a new App Store build.
