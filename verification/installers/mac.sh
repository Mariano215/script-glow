#!/bin/bash
# mac.sh <dmg> <out folder> [release]: installs Script Glow from its disk image, as a person does.
# release: the file must also be signed and notarized. Run by .github/workflows/installers.yml.
set -euo pipefail
mkdir -p "$2"
app="/Applications/Script Glow.app"; disk=$(mktemp -d)
echo "system: macOS $(sw_vers -productVersion) $(uname -m)" | tee "$2/install.txt"
hdiutil attach -nobrowse -readonly -mountpoint "$disk" "$1" > /dev/null
[ -L "$disk/Applications" ] || { echo 'The disk image has no Applications folder to drag onto.' >&2; exit 1; }
rm -rf "$app"; cp -R "$disk/Script Glow.app" /Applications/
hdiutil detach "$disk" > /dev/null
echo "processor: $(lipo -archs "$app/Contents/MacOS/Script Glow")" | tee -a "$2/install.txt"
if [ "${3:-}" = release ]; then
  codesign --verify --deep --strict "$app"
  spctl --assess --type execute -vv "$app" 2>&1 | tee -a "$2/install.txt"
  xcrun stapler validate "$app" | tee -a "$2/install.txt"
fi
