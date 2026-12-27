# Family Tree

A private family tree that works well on a phone. It opens on a timeline of every life in the tree: drag to move, pinch or scroll to zoom, and tap anyone to read their story. A guided tour visits the best finds, and a tour can start from any person.

**Open it:** https://david-mills.github.io/family-tree/

The people and scans in `data/` are encrypted in this repository (AES-256-GCM, with a key made from the family passphrase). They are decrypted only in the browser of someone who has the passphrase.

## How it works

- `index.html`, `app.js`, `timeline.js` and `style.css` are the app. There is no build step and no server.
- The tour and the gold dots on the timeline come from the `highlights` list in the family file, so a new find added there shows up in both.
- D3, TopoJSON and the map outline load only when the map opens. Their licences are in `licenses.txt`.
- `sw.js` keeps the app and any records already viewed available offline.
- Edits made in the app stay on that device.
- `tools/publish.mjs` creates `data/` from the private family file, which is never committed.
