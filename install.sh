#!/usr/bin/env bash
set -euo pipefail

UUID="deadline-countdown@getowa.xyz"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST_DIR="${HOME}/.local/share/gnome-shell/extensions/${UUID}"

echo "==> [1/4] Validating metadata.json and GSettings schema XML..."
python3 -m json.tool "${SRC_DIR}/metadata.json" > /dev/null
echo "    metadata.json is valid JSON."

echo "==> [2/4] Compiling GSettings schemas in workspace..."
glib-compile-schemas --strict "${SRC_DIR}/schemas/"
echo "    schemas/gschemas.compiled generated successfully."

echo "==> [3/4] Installing extension to ${DEST_DIR}..."
mkdir -p "${DEST_DIR}/schemas"
cp -f "${SRC_DIR}/metadata.json" "${DEST_DIR}/metadata.json"
cp -f "${SRC_DIR}/extension.js" "${DEST_DIR}/extension.js"
cp -f "${SRC_DIR}/prefs.js" "${DEST_DIR}/prefs.js"
cp -f "${SRC_DIR}/stylesheet.css" "${DEST_DIR}/stylesheet.css"
cp -f "${SRC_DIR}/schemas/org.gnome.shell.extensions.deadline-countdown.gschema.xml" "${DEST_DIR}/schemas/"
glib-compile-schemas --strict "${DEST_DIR}/schemas/"
echo "    Installed all files and compiled schemas in ${DEST_DIR}."

echo "==> [4/4] Verifying JavaScript ESModule syntax..."
if command -v node > /dev/null 2>&1; then
    node --check "${DEST_DIR}/extension.js"
    node --check "${DEST_DIR}/prefs.js"
    echo "    ESModule syntax check passed (node --check)."
fi

echo ""
echo "========================================================================"
echo "Deadline Countdown (${UUID}) installed successfully!"
echo ""
echo "To enable the extension:"
echo "  gnome-extensions enable ${UUID}"
echo ""
echo "To open preferences:"
echo "  gnome-extensions prefs ${UUID}"
echo ""
echo "(Note: On Wayland, if GNOME Shell has not yet detected a newly installed"
echo "extension, log out and log back in once, then run the enable command.)"
echo "========================================================================"
