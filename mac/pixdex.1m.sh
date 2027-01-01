#!/bin/sh
# <xbar.title>PixdeX</xbar.title>
# <swiftbar.type>streamable</swiftbar.type>
# Originals, indexer and iPhone install status. Symlink this file into the SwiftBar plugin folder.
here="$(dirname "$(readlink "$0" || echo "$0")")"
PATH="$HOME/.nvm/versions/node/v24.12.0/bin:/opt/homebrew/bin:$PATH"
exec node "$here/menu.mjs"
